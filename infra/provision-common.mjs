import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync,
  writeFileSync } from 'node:fs';
import { get } from 'node:https';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { once } from 'node:events';

const execute = promisify(execFile);
export const infra = fileURLToPath(new URL('.', import.meta.url));
export const secret = (bytes = 32) => randomBytes(bytes).toString('hex');
export const application = ['backend', 'web'];
export const infrastructure = ['postgres', 'gateway'];
export const servicesOfInterest = [...infrastructure, ...application];

class SubnetExhausted extends Error {
  constructor() { super('Docker : aucun sous-réseau disponible dans les pools d’adresses par défaut.'); }
}

export async function command(binary, args, options = {}) {
  try {
    return (await execute(binary, args, { timeout: 120_000, ...options })).stdout.trim();
  } catch (error) {
    if (binary === 'docker' && args[0] === 'compose' && args.includes('up') &&
        typeof error.code === 'number' && /all predefined address pools have been fully subnetted|could not find an available, non-overlapping IPv4 address pool among the defaults/i.test(error.stderr || '')) {
      throw new SubnetExhausted();
    }
    const detail = options.privateOutput ? '' : (error.stderr || '').trim().slice(-2000);
    throw new Error(`${binary} failed (${error.code ?? error.signal ?? 'unknown'})${detail ? `: ${detail}` : ''}`);
  }
}

export function readState(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function writePrivate(file, content) {
  const temporary = `${file}.${secret(8)}.tmp`;
  writeFileSync(temporary, content, { mode: 0o600, flag: 'wx' });
  renameSync(temporary, file);
}

export function saveState(file, state) {
  writePrivate(file, JSON.stringify(state) + '\n');
}

export function googleLoginBrokerOrigin() {
  const value = process.env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN;
  if (!value) return undefined;
  const broker = new URL(value);
  if (broker.origin !== value || (broker.protocol !== 'https:' && !(broker.protocol === 'http:' &&
    (broker.hostname === 'localhost' || broker.hostname === '127.0.0.1' || broker.hostname.endsWith('.localhost'))))) {
    throw new Error('GAIA_GOOGLE_LOGIN_BROKER_ORIGIN doit être une origine HTTPS exacte (HTTP local uniquement).');
  }
  return value;
}

export function tenantEnv(state) {
  const env = {
    GAIA_TENANT_IMAGE: state.image,
    TENANT_HOST: new URL(state.origin).hostname,
    PUBLIC_ORIGIN: state.origin,
    POSTGRES_PASSWORD: state.databasePassword,
    BETTER_AUTH_SECRET: state.authSecret,
    PROVISION_SECRET: state.provisionSecret,
    ...(state.googleLoginBrokerOrigin ? { GAIA_GOOGLE_LOGIN_BROKER_ORIGIN: state.googleLoginBrokerOrigin } : {}),
  };
  return Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join('');
}

export const localEnv = (state) => tenantEnv(state) + `GAIA_HTTPS_PORT=${state.port}\n`;

export function credentials() {
  return { databasePassword: secret(), authSecret: secret(), provisionSecret: secret() };
}

export function printConnection(state) {
  if (!state?.ready) throw new Error('Aucun espace prêt pour ce slug.');
  console.log(JSON.stringify({ origin: state.origin, provisionSecret: state.provisionSecret }));
}

const isSlug = (slug) => typeof slug === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug);

export function isLocalProject(slug, project) {
  return isSlug(slug) && typeof project === 'string' && /^gaia-local-[a-f0-9]{16}-(.+)$/.exec(project)?.[1] === slug;
}

export function isLocalTenantState(state, slug, suffix) {
  return Number.isInteger(state?.port) && state.port > 0 && state.port <= 65535
    && state.origin === `https://${slug}.${suffix}:${state.port}` && isLocalProject(slug, state.project);
}

// A damaged tenant should not hide its siblings. Callers decide whether an
// incomplete inventory can be used; never include state or .env content in diagnostics.
export function scanReadyTenants(root, suffix, { verifyEnv = false } = {}) {
  const tenants = new Map();
  const failures = [];
  let entries;
  try { entries = readdirSync(root, { withFileTypes: true }); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { tenants, failures };
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const { name: slug } = entry;
    const stateFile = join(root, slug, 'state.json');
    let state;
    try {
      if (!lstatSync(stateFile, { throwIfNoEntry: false })?.isFile()) continue;
      state = readState(stateFile);
    } catch {
      failures.push(new Error(`Impossible de lire l’état local : ${stateFile}`));
      continue;
    }
    if (state?.ready !== true || !isLocalTenantState(state, slug, suffix)) continue;
    if (verifyEnv) {
      const envFile = join(root, slug, '.env');
      try {
        if (readFileSync(envFile, 'utf8') !== localEnv(state)) continue;
      } catch (error) {
        if (error.code !== 'ENOENT') failures.push(new Error(`Impossible de lire la configuration locale : ${envFile}`));
        continue;
      }
    }
    tenants.set(slug, state);
  }
  return { tenants, failures };
}

function checkSlug(slug) {
  if (!isSlug(slug)) {
    throw new Error('Slug DNS invalide (1 à 63 lettres minuscules ASCII, chiffres ou tirets intérieurs).');
  }
  return slug;
}

async function inputSlug() {
  let initial = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    initial += chunk;
    if (initial.length > 1024) throw new Error('JSON d’entrée trop long.');
  }
  return checkSlug(JSON.parse(initial)?.slug);
}

const tenantLock = (root, slug) => join(root, `.${slug}.lock`);
const lockTimeout = ['-w', '30', '-E', '75'];
const busyLock = 'Un provisionnement est déjà en cours pour cet état.';

async function withLock(lock, action, session = false) {
  const descriptor = openSync(lock, 'a', 0o600);
  try {
    // flock locks the shared open file description; closing this fd releases it.
    const child = spawn('flock', [...(session ? ['-n', '-E', '75'] : lockTimeout), '3'],
      { stdio: ['ignore', 'ignore', 'inherit', descriptor] });
    const [status] = await once(child, 'exit');
    if (status === 75 && session) return false;
    if (status === 75) throw new Error(busyLock);
    if (status !== 0) throw new Error('Impossible de verrouiller cet espace local.');
    await action();
    return true;
  } finally {
    closeSync(descriptor);
  }
}

export function withTenantLock(root, slug, action, { session = false } = {}) {
  return withLock(session ? join(root, `.${slug}.dev-web.lock`) : tenantLock(root, slug), action, session);
}

export function withLocalRootLock(root, action) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  return withLock(join(root, '.lock'), action);
}

// flock holds the lock for the actual provisioner process and releases it on exit.
// Local provisioners also share a root lock when creating the CA, allocating ports or rebuilding a tag.
export async function run(script, stateDirectory, handlers, {
  perSlug = false, rootLockedOperations = [], selfLockedOperations = [], waitForLocalImage = false,
  localFailureProtocol = false,
} = {}) {
  try {
    process.umask(0o077);
    const root = resolve(stateDirectory);
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const directory = statSync(root);
    if (directory.uid !== process.getuid() || (directory.mode & 0o077)) {
      throw new Error('L’état doit appartenir à ce compte et être accessible à lui seul (chmod 700).');
    }
    const args = process.argv.slice(2);
    if (args[0] === '--locked') {
      const operation = args[1];
      const slug = operation === 'ca' ? undefined : checkSlug(args[2]);
      await handlers[operation](root, slug);
      return;
    }
    const operation = args[0] || 'provision';
    const operations = Object.keys(handlers).filter((name) => name !== 'provision');
    if ((args.length && !operations.includes(operation)) || !Object.hasOwn(handlers, operation)
      || (args.length && args.length !== (operation === 'ca' ? 1 : 2))) {
      const usage = operations.map((name) => name === 'ca' ? name : `${name} <slug>`).join(' | ');
      throw new Error(`Utilisation : JSON {"slug":"..."} sur stdin, ou ${usage}.`);
    }
    const slug = args.length ? (operation === 'ca' ? undefined : checkSlug(args[1])) : await inputSlug();
    if (selfLockedOperations.includes(operation)) {
      await handlers[operation](root, slug);
      return;
    }
    const rootLock = join(root, '.lock');
    // The managed console can bind before a cold base-image build completes.
    // Wait for that startup's root lock before taking the ordinary short-lived
    // tenant and root locks, so no tenant/session lock is held during the build.
    if (waitForLocalImage && operation === 'provision') {
      await command('flock', ['-w', '660', rootLock, 'true'], { timeout: 665_000 });
    }
    const locks = perSlug && slug ? [tenantLock(root, slug)] : [];
    if (!locks.length || rootLockedOperations.includes(operation)) locks.push(rootLock);
    const child = spawn('flock', [
      ...locks.flatMap((lock, i) => [...(i ? ['flock'] : []), '-F', ...lockTimeout, lock]),
      process.execPath, fileURLToPath(script), '--locked', operation, ...(slug ? [slug] : []),
    ], { stdio: 'inherit', detached: true });
    const stop = (signal) => {
      if (!child.pid) return;
      try { process.kill(-child.pid, signal); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    try {
      const [status] = await once(child, 'exit');
      if (status === 75) throw new Error(busyLock);
      process.exitCode = status ?? 1;
    } finally {
      process.off('SIGTERM', stop);
      process.off('SIGINT', stop);
    }
  } catch (error) {
    if (localFailureProtocol && (process.argv.length === 2 || (process.argv[2] === '--locked' && process.argv[3] === 'provision'))) {
      console.log(JSON.stringify({ error: error instanceof SubnetExhausted ? 'subnet_exhausted' : 'provision_failed' }));
    }
    console.error(error.message);
    process.exitCode = 1;
  }
}

function probe(url, ca) {
  return new Promise((resolve) => {
    // Local preview hostnames are generated dynamically; preserve hostname/SNI
    // for TLS verification but do not depend on the resolver for *.localhost.
    const local = ca && new URL(url).hostname.endsWith('.localhost');
    const request = get(url, { ca, rejectUnauthorized: true, signal: AbortSignal.timeout(5_000),
      ...(local && { family: 4, lookup: (_host, _options, callback) => callback(null, '127.0.0.1', 4) }),
    }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on('error', () => resolve(0));
  });
}

export async function tenantResponds(origin, ca) {
  const [api, web] = await Promise.all([probe(`${origin}/api/branding`, ca), probe(`${origin}/connexion`, ca)]);
  return api === 200 && web === 200;
}

export async function waitForTenant(origin, timeout, ca) {
  const deadline = Date.now() + timeout;
  do {
    // Production provisioning retains its existing root redirect readiness contract.
    const ready = ca ? await tenantResponds(origin, ca) : await Promise.all([
      probe(`${origin}/api/branding`, ca), probe(`${origin}/`, ca),
    ]).then(([api, web]) => api === 200 && web >= 200 && web < 400);
    if (ready) return;
    await sleep(2000);
  } while (Date.now() < deadline);
  throw new Error(`L’espace ne répond pas sur ${origin} (HTTPS, web et /api/branding attendus).`);
}

export async function waitForWeb(origin, timeout, ca) {
  const deadline = Date.now() + timeout;
  do {
    if (await probe(`${origin}/connexion`, ca) === 200) return;
    await sleep(2000);
  } while (Date.now() < deadline);
  throw new Error(`La page web ${origin}/connexion ne répond pas en HTTPS.`);
}

export function template(name) {
  return readFileSync(join(infra, name), 'utf8');
}
