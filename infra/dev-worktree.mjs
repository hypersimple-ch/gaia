import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { command, writePrivate } from './provision-common.mjs';

const firstPort = 3101;
const portCount = 9000;
const uid = process.getuid();
const runtimeDirectory = `/tmp/gaia-local-${uid}`;
const scrubKeys = new Set(['PORT', 'GAIA_LOCAL_STATE_DIR', 'GAIA_TENANT_ORIGIN_SUFFIX',
  'GAIA_PROVISION_COMMAND', 'NODE_EXTRA_CA_CERTS', 'BACKEND_URL']);

export function cleanWorktreeEnvironment(env) {
  return Object.fromEntries(Object.entries(env)
    .filter(([key]) => !key.startsWith('GAIA_PROVIDER_') && !scrubKeys.has(key)));
}

function statIfPresent(path) {
  try { return lstatSync(path); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export function localWorktreeProfile(checkout) {
  checkout = realpathSync(checkout);
  if (!statIfPresent(join(checkout, '.git'))) return null;
  const env = { ...process.env };
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_NAMESPACE']) delete env[key];
  const gitPath = (...args) => realpathSync(execFileSync('git', ['rev-parse', ...args], {
    cwd: checkout, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  }).replace(/\n$/, ''));
  const gitDir = gitPath('--absolute-git-dir');
  const commonDir = gitPath('--path-format=absolute', '--git-common-dir');
  if (gitDir === commonDir) return null;

  const hash = createHash('sha256').update(checkout).digest();
  const directory = join(checkout, '.gaia-local', 'worktree');
  return {
    checkout, checkoutName: basename(checkout), directory,
    root: join(directory, 'tenants'), envFile: join(directory, 'provider.env'),
    primaryEnvFile: basename(commonDir) === '.git' ? join(dirname(commonDir), '.env') : null,
    suffix: `wt-${hash.subarray(0, 6).toString('hex')}.localhost`,
    preferredPort: firstPort + hash.readUInt32BE() % portCount,
  };
}

export function checkLocalPath(path, { directory = false, forbidden = 0 } = {}) {
  const stat = statIfPresent(path);
  if (stat && (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== uid || (stat.mode & forbidden))) {
    throw new Error(`Chemin d’état local non sûr : ${path} (propriétaire, permissions ou lien symbolique).`);
  }
  return stat !== null;
}

function providerDirectory(profile) {
  return join(profile.directory, 'provider');
}

// Standalone operations do not initialize the profile, but must not follow a redirected root.
export function validateDevWorktree(profile) {
  checkLocalPath(join(profile.checkout, '.gaia-local'), { directory: true, forbidden: 0o022 });
  for (const path of [profile.directory, providerDirectory(profile), profile.root]) {
    checkLocalPath(path, { directory: true, forbidden: 0o077 });
  }
  checkLocalPath(profile.envFile, { forbidden: 0o177 });
  for (const name of ['provider.sqlite', 'provider.sqlite-journal', 'provider.sqlite-wal', 'provider.sqlite-shm']) {
    checkLocalPath(join(providerDirectory(profile), name));
  }
  for (const name of ['ca.crt', 'ca.key', '.lock']) checkLocalPath(join(profile.root, name));
}

function ensureDirectory(path, forbidden = 0o077) {
  const options = { directory: true, forbidden };
  if (checkLocalPath(path, options)) return;
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  checkLocalPath(path, options);
}

export function devOwnerPaths(checkout) {
  checkout = realpathSync(checkout);
  ensureDirectory(runtimeDirectory);
  const key = createHash('sha256').update(checkout).digest('hex');
  const prefix = join(runtimeDirectory, `dev-${key}`);
  return { checkout, socket: `${prefix}.sock`, owner: `${prefix}.lock`, launch: `${prefix}.launch.lock` };
}

export async function acquireLock(path, nonblocking = false) {
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  let held = false;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== uid || stat.nlink !== 1 || (stat.mode & 0o077)) {
      throw new Error(`Verrou d’état local non sûr : ${path}.`);
    }
    // flock locks the shared open file description until this fd is closed.
    const child = spawn('flock', [...(nonblocking ? ['-n'] : ['-w', '30']), '-E', '75', '3'],
      { stdio: ['ignore', 'ignore', 'inherit', fd] });
    const [status] = await once(child, 'exit');
    if (status === 75 && nonblocking) return null;
    if (status === 75) throw new Error(`Délai dépassé en attendant le verrou local : ${path}.`);
    if (status !== 0) throw new Error(`Impossible d’obtenir le verrou local : ${path}.`);
    held = true;
    return () => {
      if (!held) return;
      held = false;
      closeSync(fd);
    };
  } finally {
    if (!held) closeSync(fd);
  }
}

async function withLock(path, action) {
  const release = await acquireLock(path);
  try { return await action(); }
  finally { release(); }
}

export async function withLocalPortLock(action) {
  ensureDirectory(runtimeDirectory);
  return withLock(join(runtimeDirectory, 'tenant-ports.lock'), action);
}

function envContents(settings) {
  return Object.entries(settings).map(([key, value]) => {
    const quote = ['"', "'", '`'].find((delimiter) => !value.includes(delimiter));
    if (!quote) throw new Error(`Impossible d’écrire le paramètre local ${key} dans un fichier d’environnement.`);
    return `${key}=${quote}${value}${quote}\n`;
  }).join('');
}

function providerSettings({ checkout, provider, tenants, suffix, port }) {
  const host = suffix === 'localhost' ? suffix : `console.${suffix}`;
  return {
    GAIA_PROVIDER_HOST: '127.0.0.1', PORT: String(port), GAIA_PROVIDER_ORIGIN: `http://${host}:${port}`,
    GAIA_PROVIDER_EMAIL: 'admin@example.invalid', GAIA_PROVIDER_PASSWORD: '', GAIA_PROVIDER_STATE_KEY: '',
    GAIA_PROVIDER_STATE_DIR: provider, GAIA_LOCAL_STATE_DIR: tenants,
    GAIA_PROVISION_COMMAND: join(checkout, 'infra', 'provision-local.mjs'),
    GAIA_TENANT_ORIGIN_SUFFIX: suffix, NODE_EXTRA_CA_CERTS: join(tenants, 'ca.crt'),
  };
}

function readCredentials(envFile) {
  try { return parseEnv(readFileSync(envFile, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return undefined; }
}

const sharedGoogleOAuthKeys = [
  'GOOGLE_LOGIN_CLIENT_ID',
  'GOOGLE_LOGIN_CLIENT_SECRET',
  'GOOGLE_TOOLS_CLIENT_ID',
  'GOOGLE_TOOLS_CLIENT_SECRET',
];

/**
 * Inherits only shared external Google OAuth client keys from the primary checkout's .env
 * for linked worktrees when not already set in the environment.
 */
export function readSharedGoogleOAuthEnv(profile, baseEnv = process.env) {
  const primaryEnvFile = profile?.primaryEnvFile;
  if (!primaryEnvFile) return {};
  try {
    if (!checkLocalPath(primaryEnvFile, { forbidden: 0o022 })) return {};
  } catch {
    return {};
  }
  const parsed = readCredentials(primaryEnvFile);
  if (!parsed) return {};
  const inherited = {};
  for (const key of sharedGoogleOAuthKeys) {
    if (baseEnv[key] === undefined && parsed[key]) inherited[key] = parsed[key];
  }
  return inherited;
}

function checkInventoryKey(envFile, directory, key) {
  if (!/^[0-9a-f]{64}$/i.test(key ?? '') && statIfPresent(join(directory, 'provider.sqlite'))) {
    throw new Error(`Inventaire existant : restaurer ${envFile} avec sa clé d’origine au lieu de générer une nouvelle clé.`);
  }
}

function loadCredentials(envFile, provider) {
  const env = readCredentials(envFile);
  checkInventoryKey(envFile, provider, env?.GAIA_PROVIDER_STATE_KEY);
  return env;
}

function completeCredentials(settings, existing) {
  settings.GAIA_PROVIDER_EMAIL = existing?.GAIA_PROVIDER_EMAIL || settings.GAIA_PROVIDER_EMAIL;
  settings.GAIA_PROVIDER_PASSWORD = existing?.GAIA_PROVIDER_PASSWORD || randomBytes(32).toString('base64url');
  settings.GAIA_PROVIDER_STATE_KEY = existing?.GAIA_PROVIDER_STATE_KEY || randomBytes(32).toString('hex');
  return settings;
}

async function initializeCa(settings, env) {
  await command(process.execPath, [settings.GAIA_PROVISION_COMMAND, 'ca'], {
    env: { ...env, GAIA_LOCAL_STATE_DIR: settings.GAIA_LOCAL_STATE_DIR,
      GAIA_TENANT_ORIGIN_SUFFIX: settings.GAIA_TENANT_ORIGIN_SUFFIX },
  });
}

export async function initializePrimaryDev(checkout) {
  const envFile = join(checkout, '.env');
  const provider = join(checkout, '.gaia-local', 'provider');
  const paths = devOwnerPaths(checkout);
  return withLock(`${paths.owner}.init`, async () => {
    const existing = readCredentials(envFile);
    const freshRoot = join(checkout, '.gaia-local', 'tenants');
    const legacyRoot = join(homedir(), '.local', 'state', 'gaia-local');
    const exampleSettings = providerSettings({ checkout, provider, tenants: freshRoot,
      suffix: 'localhost', port: 3100 });
    const example = join(checkout, '.env.example');
    if (!statIfPresent(example)) writeFileSync(example, envContents(exampleSettings), { flag: 'wx', mode: 0o600 });

    const persistedRoot = existing?.GAIA_LOCAL_STATE_DIR || (existing ? legacyRoot : freshRoot);
    const persistedProvider = resolve(checkout, existing?.GAIA_PROVIDER_STATE_DIR || provider);
    checkInventoryKey(envFile, persistedProvider, existing?.GAIA_PROVIDER_STATE_KEY);
    if (persistedProvider !== provider) checkInventoryKey(envFile, provider, existing?.GAIA_PROVIDER_STATE_KEY);
    const defaults = completeCredentials(providerSettings({ checkout, provider, tenants: persistedRoot,
      suffix: existing?.GAIA_TENANT_ORIGIN_SUFFIX || 'localhost', port: existing?.PORT || 3100 }), existing);
    const persisted = Object.fromEntries(Object.entries(defaults).map(([name, value]) => [name, existing?.[name] || value]));
    const overrides = Object.fromEntries(Object.keys(defaults).filter(name => process.env[name])
      .map(name => [name, process.env[name]]));
    const resolved = { ...persisted, ...overrides };
    const runtimeDefaults = providerSettings({ checkout, provider, tenants: resolved.GAIA_LOCAL_STATE_DIR,
      suffix: resolved.GAIA_TENANT_ORIGIN_SUFFIX, port: resolved.PORT });
    if (!overrides.GAIA_PROVIDER_ORIGIN && (overrides.PORT || overrides.GAIA_TENANT_ORIGIN_SUFFIX)) {
      resolved.GAIA_PROVIDER_ORIGIN = runtimeDefaults.GAIA_PROVIDER_ORIGIN;
    }
    if (!overrides.NODE_EXTRA_CA_CERTS && overrides.GAIA_LOCAL_STATE_DIR) {
      resolved.NODE_EXTRA_CA_CERTS = runtimeDefaults.NODE_EXTRA_CA_CERTS;
    }
    const runtimeProvider = resolve(checkout, resolved.GAIA_PROVIDER_STATE_DIR);
    checkInventoryKey(envFile, runtimeProvider, overrides.GAIA_PROVIDER_STATE_KEY || existing?.GAIA_PROVIDER_STATE_KEY);

    for (const settings of [persisted, resolved]) {
      if (settings.NODE_EXTRA_CA_CERTS !== join(settings.GAIA_LOCAL_STATE_DIR, 'ca.crt')) continue;
      const hasCert = !!statIfPresent(settings.NODE_EXTRA_CA_CERTS);
      const hasKey = !!statIfPresent(join(settings.GAIA_LOCAL_STATE_DIR, 'ca.key'));
      if (hasCert !== hasKey) throw new Error(`Autorité de certification locale incomplète : ${settings.GAIA_LOCAL_STATE_DIR}.`);
      if (!hasCert) await initializeCa({ ...settings, GAIA_PROVISION_COMMAND: defaults.GAIA_PROVISION_COMMAND }, process.env);
    }
    const missing = Object.fromEntries(Object.entries(persisted).filter(([name]) => !existing?.[name]));
    if (Object.keys(missing).length || !existing) {
      const contents = existing ? readFileSync(envFile, 'utf8') + '\n' : '';
      writePrivate(envFile, contents + envContents(missing));
    }
    return resolved;
  });
}

function selectedPort(profile, existing) {
  const saved = Number(existing?.PORT);
  return Number.isInteger(saved) && saved >= firstPort && saved < firstPort + portCount
    ? saved : profile.preferredPort;
}
function linkedSettings(profile, port) {
  return providerSettings({ checkout: profile.checkout, provider: providerDirectory(profile), tenants: profile.root,
    suffix: profile.suffix, port });
}

function initLock(profile, action) {
  return withLock(join(profile.directory, '.init.lock'), action);
}

export async function prepareDevWorktree(checkout) {
  const profile = localWorktreeProfile(checkout);
  if (!profile) return null;
  ensureDirectory(join(profile.checkout, '.gaia-local'), 0o022);
  ensureDirectory(profile.directory);
  await initLock(profile, async () => {
    validateDevWorktree(profile);
    ensureDirectory(providerDirectory(profile));
    ensureDirectory(profile.root);
    const existing = loadCredentials(profile.envFile, providerDirectory(profile));
    const settings = completeCredentials(linkedSettings(profile, selectedPort(profile, existing)), existing);
    const hasCert = checkLocalPath(settings.NODE_EXTRA_CA_CERTS);
    const hasKey = checkLocalPath(join(profile.root, 'ca.key'));
    if (hasCert !== hasKey) throw new Error(`Autorité de certification locale incomplète : ${profile.root}.`);
    if (!hasCert) await initializeCa(settings, cleanWorktreeEnvironment(process.env));
    if (!existing || Object.keys(settings).length !== Object.keys(existing).length ||
        Object.entries(settings).some(([key, value]) => existing[key] !== value)) {
      writePrivate(profile.envFile, envContents(settings));
    }
  });
  return profile;
}

function availableOnLoopback(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error) => error.code === 'EADDRINUSE' ? resolve(false) : reject(error));
    probe.listen({ host: '127.0.0.1', port, exclusive: true }, () => probe.close(() => resolve(true)));
  });
}

export async function startDevWorktree(profile) {
  validateDevWorktree(profile);
  const unlockDev = await acquireLock(join(profile.directory, '.dev.lock'), true);
  if (!unlockDev) throw new Error(`Le développement est déjà en cours dans ${profile.checkoutName}.`);
  let unlockPort;
  try {
    const origin = await initLock(profile, async () => {
      const existing = loadCredentials(profile.envFile, providerDirectory(profile));
      if (!existing) throw new Error(`Profil de développement absent : ${profile.envFile}.`);
      const start = selectedPort(profile, existing);
      ensureDirectory(runtimeDirectory);
      for (let i = 0; i < portCount; i++) {
        const port = firstPort + (start - firstPort + i) % portCount;
        unlockPort = await acquireLock(join(runtimeDirectory, `provider-${port}.lock`), true);
        if (!unlockPort) continue;
        if (await availableOnLoopback(port)) {
          const settings = completeCredentials(linkedSettings(profile, port), existing);
          if (Object.keys(settings).length !== Object.keys(existing).length ||
              Object.entries(settings).some(([key, value]) => existing[key] !== value)) {
            writePrivate(profile.envFile, envContents(settings));
          }
          return settings.GAIA_PROVIDER_ORIGIN;
        }
        unlockPort();
        unlockPort = null;
      }
      throw new Error(`Aucun port disponible pour la console locale sur 127.0.0.1 (${firstPort}–${firstPort + portCount - 1}).`);
    });
    return { origin, release() { unlockPort(); unlockDev(); } };
  } catch (error) {
    unlockPort?.();
    unlockDev();
    throw error;
  }
}
