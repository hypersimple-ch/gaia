#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, existsSync, lstatSync, rmSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { devAll } from './dev-all.mjs';
import { runDevDashboard, selectDevViewer } from './dev-dashboard.mjs';
import { acquireDevOwner } from './dev-owner.mjs';
import { discardResumeEntry, readResumeEntries, recordResumeEntry, servingTenantUrls }
  from './dev-tenants-lifecycle.mjs';
import {
  cleanWorktreeEnvironment, initializePrimaryDev, localWorktreeProfile, prepareDevWorktree, startDevWorktree,
  validateDevWorktree, withLocalPortLock,
} from './dev-worktree.mjs';
import {
  GOOGLE_OAUTH_SECRET_KEYS,
  isLocalGoogleBrokerOrigin,
  localGoogleBrokerContainerDir,
  localGoogleBrokerContainerSocket,
  localGoogleBrokerSocketDir,
} from '../packages/provisioning/src/broker-origin.js';
import { application, command, credentials, googleLoginBrokerOrigin, infrastructure, isLocalTenantState, localEnv, printConnection,
  readState, run, saveState, secret, servicesOfInterest, template, waitForTenant, waitForWeb,
  withTenantLock, writePrivate } from './provision-common.mjs';

const localPorts = `services:
  gateway:
    ports:
      - "127.0.0.1:\${GAIA_HTTPS_PORT}:443"
      - "[::1]:\${GAIA_HTTPS_PORT}:443"
`;

function ensureSafeDirectory(path, uid, mode, forbidden) {
  if (!lstatSync(path, { throwIfNoEntry: false })) {
    try { mkdirSync(path, { mode }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    chmodSync(path, mode);
  }
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & forbidden) !== 0) {
    throw new Error(`Chemin de socket Google local non sûr : ${path}.`);
  }
  if ((stat.mode & 0o777) !== mode) chmodSync(path, mode);
}

function ensureLocalBrokerSocketDir(brokerOrigin) {
  const uid = process.getuid();
  ensureSafeDirectory(`/tmp/gaia-local-${uid}`, uid, 0o700, 0o077);
  const socketDir = localGoogleBrokerSocketDir(brokerOrigin, uid);
  ensureSafeDirectory(socketDir, uid, 0o750, 0o027);
  return socketDir;
}

function localBrokerBackendBlock(brokerOrigin) {
  if (!brokerOrigin || !isLocalGoogleBrokerOrigin(brokerOrigin)) return '';
  if (process.platform === 'linux') {
    const socketDir = ensureLocalBrokerSocketDir(brokerOrigin);
    return `  backend:
    group_add:
      - "${process.getgid()}"
    environment:
      GAIA_GOOGLE_BROKER_TRANSPORT: unix:${localGoogleBrokerContainerSocket}
    volumes:
      - type: bind
        source: ${socketDir}
        target: ${localGoogleBrokerContainerDir}
        bind:
          create_host_path: false
`;
  }
  const port = new URL(brokerOrigin).port || '80';
  return `  backend:
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      GAIA_GOOGLE_BROKER_TRANSPORT: http://host.docker.internal:${port}
`;
}

function localOverride(state) {
  return `${localPorts}${localBrokerBackendBlock(state.googleLoginBrokerOrigin)}`;
}

function syncLocalOverride(path, state) {
  const file = join(path, 'local.yaml');
  const next = localOverride(state);
  if (existsSync(file) && readFileSync(file, 'utf8') === next) return false;
  writePrivate(file, next);
  return true;
}


async function ensureCa(root) {
  const ca = join(root, 'ca.crt');
  if (!existsSync(ca)) {
    await command('openssl', ['req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-sha256', '-days', '3650',
      '-subj', '/CN=Gaia local fixture CA', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0',
      '-addext', 'keyUsage=critical,keyCertSign,cRLSign', '-keyout', join(root, 'ca.key'), '-out', ca]);
  }
  return ca;
}

async function writeTls(root, path, host) {
  const ca = await ensureCa(root);
  const tls = join(path, 'tls');
  mkdirSync(tls, { recursive: true, mode: 0o700 });
  const key = join(tls, 'tenant.key');
  const cert = join(tls, 'tenant.crt');
  if (!existsSync(cert)) {
    const csr = join(path, 'tenant.csr');
    const extensions = join(path, 'tls.ext');
    writePrivate(extensions, `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:${host}\n`);
    await command('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${host}`,
      '-keyout', key, '-out', csr]);
    await command('openssl', ['x509', '-req', '-in', csr, '-CA', ca, '-CAkey', join(root, 'ca.key'),
      '-set_serial', `0x${secret(16)}`, '-days', '365', '-sha256', '-extfile', extensions, '-out', cert]);
    rmSync(csr);
    rmSync(extensions);
  }
  writePrivate(join(tls, 'site.caddy'), 'tls /etc/caddy/gaia-tls/tenant.crt /etc/caddy/gaia-tls/tenant.key\n');
  return readFileSync(ca);
}

function portAvailable(host, port) {
  return new Promise((resolve) => {
    const server = createServer().once('error', () => resolve(false));
    server.listen({ host, port, ipv6Only: host === '::1' }, () => server.close(() => resolve(true)));
  });
}

async function choosePort() {
  for (let i = 0; i < 50; i++) {
    const port = randomInt(14000, 25000);
    if ((await Promise.all(['127.0.0.1', '::1'].map((host) => portAvailable(host, port)))).every(Boolean)) return port;
  }
  throw new Error('Aucun port HTTPS disponible sur les loopbacks IPv4 et IPv6.');
}

function composeInvocation(path, project, args, { development, image } = {}) {
  const env = { ...process.env };
  for (const key of ['GAIA_TENANT_IMAGE', 'TENANT_HOST', 'PUBLIC_ORIGIN', 'POSTGRES_PASSWORD',
    'BETTER_AUTH_SECRET', 'PROVISION_SECRET', 'GAIA_HTTPS_PORT', 'COMPOSE_ENV_FILES',
    'COMPOSE_REMOVE_ORPHANS', 'GAIA_DEV_LOGS_OBSERVED',
    'GOOGLE_LOGIN_ENABLED', ...GOOGLE_OAUTH_SECRET_KEYS, 'GAIA_GOOGLE_LOGIN_BROKER_ORIGIN',
    'GAIA_GOOGLE_BROKER_TRANSPORT', 'GAIA_DEV_GOOGLE_BROKER_ORIGIN']) delete env[key];
  if (image) env.GAIA_TENANT_IMAGE = image;
  const files = ['-f', join(path, 'compose.yaml'), '-f', join(path, 'local.yaml')];
  if (development) {
    env.GAIA_DEV_TENANT_SESSION = development;
    const persistedBrokerOrigin = readState(join(path, 'state.json'))?.googleLoginBrokerOrigin ?? '';
    const devBrokerOrigin = process.env.GAIA_DEV_GOOGLE_BROKER_ORIGIN || persistedBrokerOrigin;
    env.GAIA_DEV_GOOGLE_BROKER_ORIGIN = devBrokerOrigin;
    files.push('-f', join(checkout, 'infra', 'tenant-dev.compose.yaml'));
    if (devBrokerOrigin && isLocalGoogleBrokerOrigin(devBrokerOrigin)) {
      const devBrokerFile = join(path, 'dev-broker.yaml');
      writePrivate(devBrokerFile, `services:\n${localBrokerBackendBlock(devBrokerOrigin)}`);
      files.push('-f', devBrokerFile);
    }
  }
  return { env, args: ['compose', '--project-name', project, '--project-directory', path,
    '--env-file', join(path, '.env'), ...files, ...args] };
}

function compose(path, project, args, { privateOutput = false, ...config } = {}) {
  const invocation = composeInvocation(path, project, args, config);
  return command('docker', invocation.args, { env: invocation.env, timeout: 240_000, privateOutput });
}

// Compose down silently ignores a same-named network with foreign labels.
// Check both canonical names and project labels before deleting local state,
// including the case where provisioning stopped after the first network.
async function projectNetworks(project) {
  const roles = ['application', 'database'];
  const names = new Map(roles.map((role) => [`${project}_${role}`, role]));
  const list = (filter) => command('docker', ['network', 'ls', '--quiet', '--no-trunc',
    '--filter', filter], { privateOutput: true });
  const ids = [...new Set((await Promise.all([
    list(`name=^${project}_(application|database)$`),
    list(`label=com.docker.compose.project=${project}`),
  ])).flatMap((output) => output.split('\n').filter(Boolean)))];
  if (!ids.length) return [];
  const details = '{"id":{{json .Id}},"name":{{json .Name}},"project":'
    + '{{json (index .Labels "com.docker.compose.project")}},'
    + '"role":{{json (index .Labels "com.docker.compose.network")}}}';
  const networks = (await command('docker', ['network', 'inspect', '--format', details, ...ids],
    { privateOutput: true })).split('\n').map((line) => JSON.parse(line));
  const seen = new Set();
  for (const network of networks) {
    const role = names.get(network.name);
    if (!role || network.project !== project || network.role !== role || seen.has(role)) {
      // The name may be foreign-controlled; report the canonical name only
      // when it matches, otherwise the Docker resource ID.
      throw new Error(`Propriété réseau ambiguë : ${role ? `${network.name} (${network.id})` : network.id}.`);
    }
    seen.add(role);
  }
  return networks;
}

const stateFile = (root, slug) => join(root, slug, 'state.json');
const checkout = fileURLToPath(new URL('../', import.meta.url));

function validateTenantPaths(root, slug) {
  if (!useLinkedRoot) return;
  const path = join(root, slug);
  for (const [name, directory] of [['', true], ['tls', true], ['state.json'], ['.env'], ['compose.yaml'],
    ['local.yaml'], ['Caddyfile'], ['tls/tenant.key'], ['tls/tenant.crt'], ['tls/site.caddy'],
    ['tls.ext'], ['tenant.csr']]) {
    const entry = join(path, name);
    try {
      const stat = lstatSync(entry);
      if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
        throw new Error(`Chemin d’espace local non sûr : ${entry}.`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function validateTenantIdentity(state, slug) {
  if (!isLocalTenantState(state, slug, localTenantSuffix)) {
    throw new Error('État de l’espace local incohérent.');
  }
}

function readyWorkspace(root, slug, { allowMissing = false } = {}) {
  validateTenantPaths(root, slug);
  let state;
  try {
    state = readState(stateFile(root, slug));
  } catch {
    throw new Error('Impossible de lire l’état de cet espace local.');
  }
  if (state?.ready !== true) {
    if (allowMissing) return null;
    throw new Error('Aucun espace local prêt pour ce slug.');
  }
  validateTenantIdentity(state, slug);
  const path = join(root, slug);
  if (!existsSync(join(path, '.env')) || readFileSync(join(path, '.env'), 'utf8') !== localEnv(state)) {
    throw new Error('Le fichier .env de l’espace est absent ou ne correspond pas à son état.');
  }
  return state;
}

// Restart order for a paused tenant: database first, gateway last.
const startOrder = ['postgres', 'backend', 'web', 'gateway'];
const productionTag = (project) => `${project}:runtime`;
const immutableImage = /^sha256:[a-f0-9]{64}$/;
const sessionLabel = 'ch.hypersimple.gaia.dev-session';

// One inspect for every container of interest: identity, image, dev session and the
// Compose labels, as JSON so project directories containing spaces stay intact.
const containerDetails = '{"id":{{json .Id}},"image":{{json .Image}},"session":'
  + `{{json (index .Config.Labels "${sessionLabel}")}},"project":`
  + '{{json (index .Config.Labels "com.docker.compose.project")}},'
  + '"directory":{{json (index .Config.Labels "com.docker.compose.project.working_dir")}}}';

async function validatedContainers(tenantCompose, state, path) {
  const output = await tenantCompose(['ps', '--all', '--no-trunc', '--format', 'json']);
  const rows = output ? output.split('\n').flatMap((line) => JSON.parse(line)) : [];
  const services = new Map();
  for (const { Service, ID, State } of rows) {
    if (!servicesOfInterest.includes(Service)) continue;
    if (services.has(Service)) throw new Error(`Plusieurs conteneurs ${Service} existent pour cet espace local.`);
    services.set(Service, { id: ID, running: State === 'running' });
  }
  const byId = new Map([...services.values()].map((container) => [container.id, container]));
  if (byId.size) {
    const output = await command('docker', ['inspect', '--type', 'container', '--format',
      containerDetails, ...byId.keys()], { privateOutput: true });
    for (const line of output.split('\n')) {
      const details = JSON.parse(line);
      const container = byId.get(details.id);
      if (!container) throw new Error('Impossible d’identifier un conteneur de cet espace local.');
      Object.assign(container, details);
    }
  }
  const directory = resolve(path);
  for (const container of services.values()) {
    if (container.project !== state.project || container.directory !== directory) {
      throw new Error('Les conteneurs de cet espace n’appartiennent pas à sa composition locale attendue.');
    }
  }
  return services;
}

async function developTenant(root, slug, signal) {
  const path = join(root, slug);
  const session = secret(16);
  let owned;
  let restore;
  await withTenantLock(root, slug, async () => {
    if (signal.aborted) return;
    const state = readyWorkspace(root, slug, { allowMissing: true });
    if (!state) return;

    const tenantCompose = (args, options) => compose(path, state.project, args, { privateOutput: true, ...options });
    // A copied ready state/.env must never drive this project’s composition against
    // containers that actually belong to another tenant directory.
    const snapshot = () => validatedContainers(tenantCompose, state, path);
    const running = (services, names) => names.every((name) => services.get(name)?.running);
    const previous = await snapshot();
    if (!running(previous, servicesOfInterest)) return;
    if (application.some((name) => previous.get(name).session)) {
      throw new Error('Des conteneurs de développement sont encore présents : relancer d’abord la composition sans le fichier de développement.');
    }

    const base = process.env.GAIA_DEV_BASE_IMAGE;
    const development = process.env.GAIA_DEV_TENANT_IMAGE;
    if (!immutableImage.test(base) || !immutableImage.test(development) || base === development
      || !process.env.GAIA_DEV_TENANT_SOURCE) {
      throw new Error('Le développement exige GAIA_DEV_BASE_IMAGE et GAIA_DEV_TENANT_IMAGE (ID Docker), ainsi que GAIA_DEV_TENANT_SOURCE.');
    }
    await command('docker', ['image', 'inspect', '--format', '{{.Id}}', base, development], { privateOutput: true });
    const ca = readFileSync(join(root, 'ca.crt'));
    const image = productionTag(state.project);
    if (signal.aborted) return;

    // Publish the production release before its first startup can migrate the DB.
    // Store a project-specific tag rather than moving the shared provisioner tag.
    await command('docker', ['image', 'tag', base, image], { privateOutput: true });
    if (state.image !== image) {
      const record = stateFile(root, slug);
      const upgraded = { ...state, image };
      saveState(record, upgraded);
      try {
        writePrivate(join(path, '.env'), localEnv(upgraded));
      } catch (error) {
        saveState(record, state);
        throw error;
      }
    }

    const up = (names, options) => tenantCompose(
      ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', ...names], options);
    const ready = () => waitForTenant(state.origin, 90_000, ca);
    const overrideChanged = syncLocalOverride(path, state);
    if (overrideChanged || application.some((name) => previous.get(name).image !== base)) {
      console.log(`Mise à niveau du backend et du web : ${state.origin}`);
      await up(application);
    }
    await ready();
    if (signal.aborted) return;
    const production = await snapshot();
    if (!running(production, servicesOfInterest)) return;
    if (application.some((name) => production.get(name).image !== base || production.get(name).session)) {
      throw new Error('Les conteneurs de production ne correspondent pas à la version locale attendue.');
    }

    restore = async (partial = false) => {
      const currentState = readState(stateFile(root, slug));
      const envFile = join(path, '.env');
      if (currentState?.project !== state.project || currentState.image !== image
        || !existsSync(envFile) || readFileSync(envFile, 'utf8') !== localEnv(currentState)) return false;
      const current = await snapshot();
      if (!running(current, infrastructure)
        || infrastructure.some((name) => current.get(name).id !== production.get(name).id)) return false;
      // A separate update may have replaced one of the services. Restore only
      // our own containers, or a slot vacated by our interrupted recreation.
      const targets = application.filter((name, index) => {
        const container = current.get(name);
        if (!partial) return container?.session === session && container.id === owned[index].id;
        return container?.session === session || !container
          || (!container.running && container.id === production.get(name).id);
      });
      if (!targets.length) return false;
      if (await command('docker', ['image', 'inspect', '--format', '{{.Id}}', image], { privateOutput: true }) !== base) {
        throw new Error('L’image de production locale a changé pendant la session.');
      }
      // A manual stop during dev must not be undone by docker wait. Recreate
      // stopped slots with the production image, but leave them stopped.
      const stopped = partial ? [] : targets.filter((name) => !current.get(name)?.running);
      const active = targets.filter((name) => !stopped.includes(name));
      if (active.length) await up(active);
      if (stopped.length) await tenantCompose(['up', '--no-start', '--no-deps', '--no-build',
        '--pull', 'never', '--force-recreate', ...stopped]);
      const restoredPair = targets.length === application.length && stopped.length === 0;
      if (restoredPair) await ready();
      return restoredPair;
    };

    try {
      await up(application, { development: session });
      const current = await snapshot();
      owned = application.map((name) => current.get(name));
      if (owned.some((container) => !container?.running || container.session !== session || container.image !== development)) {
        throw new Error('Les conteneurs de développement attendus n’ont pas été démarrés.');
      }
    } catch (error) {
      try {
        await restore(true);
      } catch (restoreError) {
        throw new Error(`${error.message} Restauration du backend et du web impossible : ${restoreError.message}`);
      }
      throw error;
    }
    console.log(`Rechargement à chaud (backend et web) : ${state.origin}`);
  });
  if (!owned) return;

  const waiting = new AbortController();
  const waitSignal = AbortSignal.any([signal, waiting.signal]);
  const logs = [];
  let failure;
  let restored = false;
  try {
    if (!signal.aborted) {
      const waits = owned.map(({ id }, index) => {
        if (process.env.GAIA_DEV_LOGS_OBSERVED !== '1') {
          const child = spawn('docker', ['logs', '--follow', id], { stdio: ['ignore', 'inherit', 'inherit'] });
          child.on('error', (error) => console.error(error.message));
          logs.push(child);
        }
        return command('docker', ['wait', id], { timeout: 0, signal: waitSignal, privateOutput: true })
          .then((status) => `${application[index]} : code ${status}`);
      });
      failure = await Promise.race(waits);
    }
  } catch (error) {
    failure = error.message;
  } finally {
    waiting.abort();
    for (const child of logs) child.kill();
    await withTenantLock(root, slug, async () => { restored = await restore(); });
  }
  if (restored && !signal.aborted) throw new Error(`Arrêt d’un conteneur de développement (${failure}).`);
}


const devRequested = process.argv[2] === 'dev-tenant';
const dashboardRuntime = devRequested && process.argv[3] === '--dashboard-runtime'
  && process.argv.length === 4 && process.env.GAIA_DEV_DASHBOARD_DIR;
const restart = devRequested && process.argv.length === 4 && process.argv[3] === '--restart';
const devAllRequested = devRequested && (process.argv.length === 3 || restart || dashboardRuntime);
const linkedProfile = localWorktreeProfile(checkout);
const settingsFile = join(checkout, '.env');
const explicitRoot = process.env.GAIA_LOCAL_STATE_DIR;
const useLinkedRoot = linkedProfile && (devAllRequested || process.env.npm_lifecycle_event === 'local:update-web'
  || !explicitRoot || explicitRoot === linkedProfile.root);
const settings = !linkedProfile && (!explicitRoot || devAllRequested) && existsSync(settingsFile)
  ? parseEnv(readFileSync(settingsFile, 'utf8')) : {};
let localRoot = useLinkedRoot ? linkedProfile.root : explicitRoot || settings.GAIA_LOCAL_STATE_DIR
  || join(homedir(), '.local', 'state', 'gaia-local');
let localTenantSuffix = useLinkedRoot ? linkedProfile.suffix : process.env.GAIA_TENANT_ORIGIN_SUFFIX || settings.GAIA_TENANT_ORIGIN_SUFFIX || 'localhost';
if (useLinkedRoot) validateDevWorktree(linkedProfile);

async function launchManagedDev() {
  let session, owner;
  let phase = 'starting';
  const controller = new AbortController();
  const stop = () => { phase = 'stopping'; controller.abort(); };
  const lifecycle = {
    signal: controller.signal,
    onReady: () => { if (!controller.signal.aborted) phase = 'running'; },
    onStopping: () => { phase = 'stopping'; },
  };
  const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'];
  const context = { checkout: basename(checkout) };
  try {
    owner = await acquireDevOwner(checkout, {
      restart, stop,
      status: async () => ({
        phase, consoleUrl: context.origin,
        tenantUrls: phase === 'running' ? await servingTenantUrls(localRoot, localTenantSuffix).catch(() => null) : null,
      }),
    });
    for (const name of signals) process.on(name, stop);
    if (controller.signal.aborted) return;
    if (linkedProfile) {
      const profile = await prepareDevWorktree(checkout);
      if (controller.signal.aborted) return;
      session = await startDevWorktree(profile);
      const clean = cleanWorktreeEnvironment(process.env);
      for (const key of Object.keys(process.env)) if (!Object.hasOwn(clean, key)) delete process.env[key];
      Object.assign(context, { origin: session.origin, credentials: profile.envFile, ca: join(profile.root, 'ca.crt') });
    } else {
      const settings = await initializePrimaryDev(checkout);
      localRoot = settings.GAIA_LOCAL_STATE_DIR;
      localTenantSuffix = settings.GAIA_TENANT_ORIGIN_SUFFIX;
      context.credentials = settingsFile;
      context.origin = settings.GAIA_PROVIDER_ORIGIN;
      context.ca = settings.NODE_EXTRA_CA_CERTS;
      if (process.env.PORT || process.env.GAIA_TENANT_ORIGIN_SUFFIX) process.env.GAIA_PROVIDER_ORIGIN = context.origin;
      if (process.env.GAIA_LOCAL_STATE_DIR) process.env.NODE_EXTRA_CA_CERTS = context.ca;
    }
    if (context.origin) console.log(`${context.checkout} · Console fournisseur : ${context.origin}`);
    if (context.credentials) console.log(`Identifiants : ${context.credentials}`);
    if (context.ca) console.log(`CA locale : ${context.ca}`);
    if (controller.signal.aborted) return;
    const viewer = await selectDevViewer();
    if (controller.signal.aborted) return;
    if (!viewer || !(await runDevDashboard(localRoot, { viewer, context, ...lifecycle }))) {
      if (!controller.signal.aborted) {
        await devAll(localRoot, { tenantSuffix: localTenantSuffix, providerOrigin: context.origin, ...lifecycle });
      }
    }
  } catch (error) {
    if (error.message) console.error(`${context.checkout} · ${error.message}`);
    process.exitCode = error.exitCode ?? 1;
  } finally {
    phase = 'stopping';
    try { session?.release(); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
    try { await owner?.close(!process.exitCode); }
    finally { for (const name of signals) process.off(name, stop); }
  }
}
if (dashboardRuntime) {
  delete process.env.GAIA_DEV_DASHBOARD_DIR;
  const dashboardContext = readState(join(dashboardRuntime, 'context.json'));
  await devAll(localRoot, {
    dashboardDir: dashboardRuntime,
    tenantSuffix: localTenantSuffix,
    providerOrigin: dashboardContext?.origin,
  });
} else if (devAllRequested) {
  await launchManagedDev();
} else await run(import.meta.url, localRoot, {
  async ca(root) {
    console.log(await ensureCa(root));
  },
  async provision(root, slug) {
    const brokerOrigin = googleLoginBrokerOrigin();
    validateTenantPaths(root, slug);
    const path = join(root, slug);
    // Do not leave an empty tenant directory after a failed image inspection.
    const record = stateFile(root, slug);
    let state = readState(record);
    if (useLinkedRoot && state) validateTenantIdentity(state, slug);
    if (!state) {
      const image = process.env.GAIA_LOCAL_IMAGE || 'gaia-tenant:local';
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/.test(image)) throw new Error('GAIA_LOCAL_IMAGE invalide.');
      try {
        await command('docker', ['image', 'inspect', image]);
      } catch (error) {
        throw new Error(`Image locale ${image} indisponible. Construire avec docker build -f infra/Dockerfile -t ${image} .`, { cause: error });
      }
    }
    async function start() {
      if (!state) {
        // Choose the port before creating the tenant directory.
        state = { image: process.env.GAIA_LOCAL_IMAGE || 'gaia-tenant:local',
          project: `gaia-local-${secret(8)}-${slug}`, directory: resolve(path), port: await choosePort(), ...credentials() };
        state.origin = `https://${slug}.${localTenantSuffix}:${state.port}`;
        mkdirSync(path, { recursive: true, mode: 0o700 });
        saveState(record, state);
      }
      if (brokerOrigin && state.googleLoginBrokerOrigin !== brokerOrigin) {
        state.googleLoginBrokerOrigin = brokerOrigin;
        saveState(record, state);
      }
      const ca = await writeTls(root, path, new URL(state.origin).hostname);
      writePrivate(join(path, 'compose.yaml'), template('tenant.compose.yaml'));
      writePrivate(join(path, 'Caddyfile'), template('Caddyfile'));
      writePrivate(join(path, 'local.yaml'), localOverride(state));
      writePrivate(join(path, '.env'), localEnv(state));
      await compose(path, state.project, ['up', '-d'], { privateOutput: true });
      return ca;
    }
    const ca = state?.ready ? await start() : await withLocalPortLock(start);
    await waitForTenant(state.origin, 90_000, ca);
    state.ready = true;
    saveState(record, state);
    printConnection(state);
  },
  async 'update-web'(root, slug) {
    const state = readyWorkspace(root, slug);
    // Explicit web-only updates must not move the production pair's pin.
    const image = state.image === productionTag(state.project) ? `${state.project}:web-update` : state.image;
    // Only rebuild an explicitly tagged local repository, never a registry reference, digest or ID.
    if (typeof image !== 'string' || !/^(?!sha256:)[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*:[\w][\w.-]{0,127}$/.test(image)) {
      throw new Error('Image non prise en charge : utiliser une image locale sous la forme dépôt:tag.');
    }
    const path = join(root, slug);
    const ca = readFileSync(join(root, 'ca.crt'));
    const webCompose = (...args) => compose(path, state.project, args, { privateOutput: true, image });
    try {
      if (!(await webCompose('ps', '--all', '--quiet', 'web'))) {
        throw new Error('Aucun conteneur web existant pour cet espace local.');
      }
    } catch (error) {
      throw new Error(`Impossible de retrouver le web de cet espace local : ${error.message}`);
    }
    try {
      await command('docker', ['build', '--quiet', '--pull=false', '-f', join(checkout, 'infra', 'Dockerfile'),
        '-t', image, checkout], { timeout: 600_000, privateOutput: true });
    } catch (error) {
      throw new Error(`Échec de la construction de l’image locale ${image} : ${error.message}`);
    }
    try {
      await webCompose('up', '-d', '--no-deps', '--pull', 'never', '--no-build', '--force-recreate', 'web');
    } catch (error) {
      throw new Error(`Impossible de recréer le web de cet espace local : ${error.message}`);
    }
    await waitForWeb(state.origin, 90_000, ca);
    console.log(`Web mis à jour : ${state.origin}/connexion`);
  },
  async 'dev-tenant'(root, slug) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
      if (!(await withTenantLock(root, slug, () => developTenant(root, slug, controller.signal), { session: true }))) {
        process.exitCode = 75;
      }
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  },
  // Internal lifecycle operations driven by dev-tenants-lifecycle.mjs. Each prints one
  // JSON outcome line; a busy dev session is skipped, never interrupted.
  async 'dev-pause'(root, slug) {
    validateTenantPaths(root, slug);
    const path = join(root, slug);
    const state = readyWorkspace(root, slug, { allowMissing: true });
    if (!state) {
      console.log(JSON.stringify({ slug, status: 'discarded', reason: 'state' }));
      return;
    }
    if (!(await withTenantLock(root, slug, async () => {
      const tenantCompose = (args) => compose(path, state.project, args, { privateOutput: true });
      const snapshot = await validatedContainers(tenantCompose, state, path);
      if (application.some((service) => snapshot.get(service)?.session)) {
        console.log(JSON.stringify({ slug, status: 'skipped', reason: 'dev-containers' }));
        return;
      }
      // A manually stopped tenant stays as it is, even if its database still runs.
      if (!snapshot.get('gateway')?.running) {
        console.log(JSON.stringify({ slug, status: 'offline' }));
        return;
      }
      const running = servicesOfInterest.filter((service) => snapshot.get(service)?.running);
      // Record before stopping so an interrupted stop stays resumable.
      await recordResumeEntry({ root, slug, project: state.project, origin: state.origin, services: running });
      await tenantCompose(['stop', ...running]);
      const stopped = await validatedContainers(tenantCompose, state, path);
      const survivors = running.filter((service) => stopped.get(service)?.running);
      if (survivors.length) throw new Error(`Espace ${slug} : ${survivors.join(', ')} tournent encore après l’arrêt.`);
      console.log(JSON.stringify({ slug, status: 'paused', origin: state.origin, services: running }));
    }, { session: true }))) {
      console.log(JSON.stringify({ slug, status: 'skipped', reason: 'dev' }));
    }
  },
  async 'dev-resume'(root, slug) {
    validateTenantPaths(root, slug);
    const entry = readResumeEntries().find((record) => record.root === root && record.slug === slug);
    if (!entry) {
      console.log(JSON.stringify({ slug, status: 'absent' }));
      return;
    }
    const path = join(root, slug);
    const state = readyWorkspace(root, slug, { allowMissing: true });
    if (!state || state.project !== entry.project || state.origin !== entry.origin) {
      await discardResumeEntry(root, slug);
      console.log(JSON.stringify({ slug, status: 'discarded', reason: state ? 'replaced' : 'deleted' }));
      return;
    }
    if (!(await withTenantLock(root, slug, async () => {
      const tenantCompose = (args) => compose(path, state.project, args, { privateOutput: true });
      const before = await validatedContainers(tenantCompose, state, path);
      if (entry.services.some((service) => before.get(service)?.session)) {
        console.log(JSON.stringify({ slug, status: 'skipped', reason: 'dev-containers' }));
        return;
      }
      // An unchanged state with missing containers is a failed resume to retain,
      // not a deleted identity.
      const missing = entry.services.filter((service) => !before.get(service));
      if (missing.length) throw new Error(`Espace ${slug} : conteneurs absents (${missing.join(', ')}).`);
      const requested = startOrder.filter((service) => entry.services.includes(service));
      // A partial start that leaves the gateway offline would run unattended
      // containers: stop only what this resume started, under the original locks,
      // and keep the original record.
      const rollback = async () => {
        const after = await validatedContainers(tenantCompose, state, path);
        if (after.get('gateway')?.running) return after;
        const started = servicesOfInterest.filter((service) => entry.services.includes(service)
          && !before.get(service)?.running && after.get(service)?.running);
        if (!started.length) return after;
        await tenantCompose(['stop', ...started]);
        const rolled = await validatedContainers(tenantCompose, state, path);
        if (started.some((service) => rolled.get(service)?.running)) {
          throw new Error(`Espace ${slug} : ${started.join(', ')} tournent encore après l’échec.`);
        }
        return rolled;
      };
      try {
        if (process.platform === 'linux' && state.googleLoginBrokerOrigin && isLocalGoogleBrokerOrigin(state.googleLoginBrokerOrigin)) {
          ensureLocalBrokerSocketDir(state.googleLoginBrokerOrigin);
        }
        if (entry.services.includes('postgres')) {
          // With its database in the record, `compose start` makes the backend wait
          // for a healthy postgres.
          await tenantCompose(['start', ...requested]);
        } else {
          // Without postgres in the record, `compose start backend` would also start
          // the stopped depends_on database: start the recorded IDs directly instead.
          await command('docker', ['start', ...requested.map((service) => before.get(service).id)],
            { privateOutput: true });
        }
      } catch (error) {
        await rollback();
        throw error;
      }
      const after = await validatedContainers(tenantCompose, state, path);
      // Only the recorded subset may come back: an unrecorded service running now was
      // not stopped by us, so fail instead of claiming success.
      const sideEffects = servicesOfInterest.filter((service) => !entry.services.includes(service)
        && !before.get(service)?.running && after.get(service)?.running);
      if (sideEffects.length) {
        throw new Error(`Espace ${slug} : ${sideEffects.join(', ')} tournent hors enregistrement.`);
      }
      const failures = entry.services.filter((service) => !after.get(service)?.running);
      if (failures.length) {
        await rollback();
        throw new Error(`Espace ${slug} : ${failures.join(', ')} n’a pas redémarré.`);
      }
      await discardResumeEntry(root, slug);
      console.log(JSON.stringify({ slug, status: 'resumed', origin: state.origin, services: entry.services }));
    }, { session: true }))) {
      console.log(JSON.stringify({ slug, status: 'skipped', reason: 'dev' }));
    }
  },
  async 'dev-recover'(root, slug) {
    const path = join(root, slug);
    if (!(await withTenantLock(root, slug, async () => {
      const state = readyWorkspace(root, slug, { allowMissing: true });
      if (!state) {
        console.log(JSON.stringify({ slug, status: 'skipped', reason: 'state' }));
        return;
      }
      const tenantCompose = (args) => compose(path, state.project, args, { privateOutput: true });
      const before = await validatedContainers(tenantCompose, state, path);
      const abandoned = application.filter((service) => before.get(service)?.session);
      if (abandoned.length && (state.image !== productionTag(state.project)
        || abandoned.some((service) => !/^[a-f0-9]{32}$/.test(before.get(service).session)))) {
        throw new Error('Conteneurs de développement non reconnus dans cette composition locale.');
      }
      const missing = startOrder.filter((service) => !before.has(service));
      if (missing.length) throw new Error(`Conteneurs absents (${missing.join(', ')}).`);
      const ca = readFileSync(join(root, 'ca.crt'));
      if (process.platform === 'linux' && state.googleLoginBrokerOrigin && isLocalGoogleBrokerOrigin(state.googleLoginBrokerOrigin)) {
        ensureLocalBrokerSocketDir(state.googleLoginBrokerOrigin);
      }
      // The session lock is held and every container belongs to this directory.
      // Restore only abandoned hot slots to the recorded runtime image; never
      // restart their obsolete source mounts or recreate healthy neighbors.
      if (abandoned.length) await tenantCompose(['up', '--no-start', '--no-deps', '--no-build',
        '--pull', 'never', '--force-recreate', ...abandoned]);
      const stopped = startOrder.filter((service) => !before.get(service).running || abandoned.includes(service));
      if (stopped.length) await tenantCompose(['start', ...stopped]);
      const after = await validatedContainers(tenantCompose, state, path);
      const offline = startOrder.filter((service) => !after.get(service)?.running);
      if (application.some((service) => after.get(service)?.session)) {
        throw new Error('Des conteneurs de développement sont encore présents après récupération.');
      }
      if (offline.length) throw new Error(`Services arrêtés (${offline.join(', ')}).`);
      await waitForTenant(state.origin, 90_000, ca);
      if (abandoned.length) await discardResumeEntry(root, slug);
      console.log(JSON.stringify({ slug, status: 'ready', origin: state.origin }));
    }, { session: true }))) {
      console.log(JSON.stringify({ slug, status: 'skipped', reason: 'dev' }));
    }
  },
  inspect(root, slug) {
    validateTenantPaths(root, slug);
    const state = readState(stateFile(root, slug));
    if (useLinkedRoot && state) validateTenantIdentity(state, slug);
    printConnection(state);
  },
  async reset(root, slug) {
    validateTenantPaths(root, slug);
    const path = join(root, slug);
    const directory = lstatSync(path, { throwIfNoEntry: false });
    if (!directory) return;
    if (!directory.isDirectory()) throw new Error(`Répertoire local ambigu : ${slug}.`);
    const state = readState(stateFile(root, slug));
    if (!state) throw new Error(`Inventaire local incomplet : ${slug} (état absent).`);
    validateTenantIdentity(state, slug);
    const identity = `${slug} (${state.project})`;
    if (state.directory !== undefined && state.directory !== resolve(path)) {
      throw new Error(`Répertoire propriétaire différent : ${identity}.`);
    }
    // Include stopped containers and orphans, as down removes both.
    const ids = (await command('docker', ['ps', '--all', '--quiet', '--no-trunc',
      '--filter', `label=com.docker.compose.project=${state.project}`], { privateOutput: true })).split('\n').filter(Boolean);
    if (ids.length) {
      const details = (await command('docker', ['inspect', '--type', 'container', '--format',
        containerDetails, ...ids], { privateOutput: true })).split('\n').map(JSON.parse);
      if (details.length !== ids.length || details.some((container) =>
        !ids.includes(container.id) || container.project !== state.project || container.directory !== resolve(path))) {
        throw new Error(`Propriété des conteneurs ambiguë : ${identity}.`);
      }
    } else if (state.directory !== resolve(path)) {
      throw new Error(`Répertoire propriétaire non confirmé : ${identity}.`);
    }
    const before = await projectNetworks(state.project);
    const envFile = join(path, '.env');
    const complete = existsSync(envFile) && readFileSync(envFile, 'utf8') === localEnv(state)
      && ['compose.yaml', 'local.yaml'].every((name) => existsSync(join(path, name)));
    if (!complete) {
      const volumes = await command('docker', ['volume', 'ls', '--quiet',
        '--filter', `label=com.docker.compose.project=${state.project}`], { privateOutput: true });
      // A newly recorded, not-yet-deployed tenant can be removed without Compose
      // only when its directory and empty resource inventory establish safety.
      if (state.ready || ids.length || before.length || volumes) {
        throw new Error(`Inventaire local incomplet : ${identity}.`);
      }
    } else {
      // An older state can establish ownership through its actual containers.
      // Retain that evidence for a retry if down only removes some resources.
      if (state.directory === undefined) saveState(stateFile(root, slug), { ...state, directory: resolve(path) });
      try {
        await compose(path, state.project, ['down', '--volumes', '--remove-orphans'], { privateOutput: true });
      } catch {
        const resources = before.map((network) => `${network.name} (${network.id})`).join(', ');
        throw new Error(`Nettoyage impossible pour ${identity}${resources ? ` : ${resources}` : ''}.`);
      }
      const remaining = await projectNetworks(state.project);
      if (remaining.length) {
        throw new Error(`Réseaux non libérés pour ${identity} : ${remaining.map((network) => `${network.name} (${network.id})`).join(', ')}.`);
      }
    }
    rmSync(path, { recursive: true, force: true });
  },
}, { perSlug: true, rootLockedOperations: ['provision', 'update-web'], selfLockedOperations: ['dev-tenant'],
  waitForLocalImage: process.env.GAIA_DEV_WAIT_LOCAL_IMAGE === '1', localFailureProtocol: true });
