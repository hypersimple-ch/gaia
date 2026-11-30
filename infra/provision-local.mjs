#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { createHash, randomInt } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { devAll } from './dev-all.mjs';
import { command, credentials, printConnection, readState, run, saveState, secret, template,
  tenantEnv, waitForTenant, waitForWeb, withTenantLock, writePrivate } from './provision-common.mjs';

const localServices = (backupRevision) => `services:
  gateway:
    ports:
      - "127.0.0.1:\${GAIA_HTTPS_PORT}:443"
      - "[::1]:\${GAIA_HTTPS_PORT}:443"
  backup:
    image: postgres:17-alpine
    restart: unless-stopped
    init: true
    entrypoint: [bash, /gaia/tenant-backup.sh, schedule]
    labels:
      ch.hypersimple.gaia.backup-revision: "${backupRevision}"
    environment:
      PGHOST: postgres
      PGUSER: gaia
      PGDATABASE: gaia
      PGPASSWORD: \${POSTGRES_PASSWORD:?}
      PROVISION_SECRET: \${PROVISION_SECRET:?}
      GAIA_BACKUP_DIR: /archives
    volumes:
      - ./tenant-backup.sh:/gaia/tenant-backup.sh:ro
      - backups:/archives
    depends_on:
      postgres:
        condition: service_healthy
    networks:
      - database

volumes:
  backups:
`;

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

function composeInvocation(path, project, args, { development = false, image } = {}) {
  const env = { ...process.env };
  for (const key of ['GAIA_TENANT_IMAGE', 'TENANT_HOST', 'PUBLIC_ORIGIN', 'POSTGRES_PASSWORD',
    'BETTER_AUTH_SECRET', 'PROVISION_SECRET', 'GAIA_HTTPS_PORT', 'COMPOSE_ENV_FILES',
    'COMPOSE_REMOVE_ORPHANS']) delete env[key];
  if (image) env.GAIA_TENANT_IMAGE = image;
  const files = ['-f', join(path, 'compose.yaml'), '-f', join(path, 'local.yaml')];
  if (development) files.push('-f', join(checkout, 'infra', 'web-dev.compose.yaml'));
  return { env, args: ['compose', '--project-name', project, '--project-directory', path,
    '--env-file', join(path, '.env'), ...files, ...args] };
}

function compose(path, project, args, { privateOutput = false, ...config } = {}) {
  const invocation = composeInvocation(path, project, args, config);
  return command('docker', invocation.args, { env: invocation.env, timeout: 240_000, privateOutput });
}

const stateFile = (root, slug) => join(root, slug, 'state.json');
const checkout = fileURLToPath(new URL('../', import.meta.url));
const localEnv = (state) => tenantEnv(state) + `GAIA_HTTPS_PORT=${state.port}\n`;

function readyWorkspace(root, slug, { allowMissing = false } = {}) {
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
  if (!Number.isInteger(state.port) || state.port < 1 || state.port > 65535
    || state.origin !== `https://${slug}.localhost:${state.port}`
    || typeof state.project !== 'string' || !new RegExp(`^gaia-local-[a-f0-9]{16}-${slug}$`).test(state.project)) {
    throw new Error('État de l’espace local incohérent.');
  }
  const path = join(root, slug);
  if (!existsSync(join(path, '.env')) || readFileSync(join(path, '.env'), 'utf8') !== localEnv(state)) {
    throw new Error('Le fichier .env de l’espace est absent ou ne correspond pas à son état.');
  }
  return state;
}

async function developWeb(root, slug, signal) {
  const path = join(root, slug);
  let developmentContainer;
  let restore;
  await withTenantLock(root, slug, async () => {
    if (signal.aborted) return;
    const state = readyWorkspace(root, slug, { allowMissing: true });
    if (!state) return;

    const webCompose = (args, options) => compose(path, state.project, args, { privateOutput: true, ...options });
    const runningGateway = () => webCompose(['ps', '--quiet', 'gateway']);
    const runningWeb = () => webCompose(['ps', '--quiet', 'web']);
    const currentWeb = () => webCompose(['ps', '--all', '--quiet', 'web']);
    if (!(await runningGateway())) return;
    const originalContainer = await runningWeb();
    if (!originalContainer) return;
    if (await currentWeb() !== originalContainer) throw new Error('Plusieurs conteneurs web existent pour cet espace local.');
    const image = await command('docker', ['inspect', '--type', 'container', '--format', '{{.Image}}', originalContainer],
      { privateOutput: true });
    if (!image) throw new Error('Impossible de déterminer l’image du conteneur web local.');
    if (signal.aborted) return;

    const up = ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', 'web'];
    const restoreImage = () => webCompose(up, { image });
    try {
      await webCompose(up, { development: true });
      developmentContainer = await currentWeb();
      if (!developmentContainer || developmentContainer === originalContainer) {
        throw new Error('Le conteneur web de développement n’a pas été créé.');
      }
    } catch (error) {
      // A failed Compose recreation may have stopped or removed the original container.
      try {
        if (await runningGateway() && await runningWeb() !== originalContainer) await restoreImage();
      } catch (restoreError) {
        throw new Error(`${error.message} Restauration du web impossible : ${restoreError.message}`);
      }
      throw error;
    }

    restore = async () => {
      // Do not undo a reset, a stopped project, or an update that replaced our web.
      if (readState(stateFile(root, slug))?.project !== state.project || !(await runningGateway())
        || await currentWeb() !== developmentContainer) return false;
      await restoreImage();
      return true;
    };
    console.log(`Rechargement à chaud : ${state.origin}`);
  });
  if (!restore) return;

  let failure;
  let logs;
  let restored = false;
  try {
    if (!signal.aborted) {
      logs = spawn('docker', ['logs', '--follow', developmentContainer], { stdio: ['ignore', 'inherit', 'inherit'] });
      logs.on('error', (error) => console.error(error.message));
      const status = await command('docker', ['wait', developmentContainer], { timeout: 0, signal, privateOutput: true });
      failure = `code ${status}`;
    }
  } catch (error) {
    failure = error.message;
  } finally {
    logs?.kill();
    await withTenantLock(root, slug, async () => { restored = await restore(); });
  }
  if (restored && !signal.aborted) throw new Error(`Le web de développement s’est arrêté (${failure}).`);
}

const devAllRequested = process.argv.length === 3 && process.argv[2] === 'dev-web';
const settingsFile = join(checkout, '.env');
const localRoot = process.env.GAIA_LOCAL_STATE_DIR || (devAllRequested && existsSync(settingsFile)
  ? parseEnv(readFileSync(settingsFile, 'utf8')).GAIA_LOCAL_STATE_DIR
  : null) || join(homedir(), '.local', 'state', 'gaia-local');

if (devAllRequested) await devAll(localRoot);
else await run(import.meta.url, localRoot, {
  async ca(root) {
    console.log(await ensureCa(root));
  },
  async provision(root, slug) {
    const path = join(root, slug);
    mkdirSync(path, { recursive: true, mode: 0o700 });
    const record = stateFile(root, slug);
    let state = readState(record);
    if (!state) {
      const image = process.env.GAIA_LOCAL_IMAGE || 'gaia-tenant:local';
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/.test(image)) throw new Error('GAIA_LOCAL_IMAGE invalide.');
      try {
        await command('docker', ['image', 'inspect', image]);
      } catch (error) {
        throw new Error(`Image locale ${image} indisponible. Construire avec docker build -f infra/Dockerfile -t ${image} .`, { cause: error });
      }
      state = { image, project: `gaia-local-${secret(8)}-${slug}`, port: await choosePort(), ...credentials() };
      state.origin = `https://${slug}.localhost:${state.port}`;
      saveState(record, state);
    }
    const ca = await writeTls(root, path, new URL(state.origin).hostname);
    writePrivate(join(path, 'compose.yaml'), template('tenant.compose.yaml'));
    writePrivate(join(path, 'Caddyfile'), template('Caddyfile'));
    const backupRunner = template('tenant-backup.sh');
    writePrivate(join(path, 'tenant-backup.sh'), backupRunner);
    // Atomic replacement changes the source inode; recreate the bind mount when its content changes.
    writePrivate(join(path, 'local.yaml'), localServices(createHash('sha256').update(backupRunner).digest('hex')));
    writePrivate(join(path, '.env'), localEnv(state));
    await compose(path, state.project, ['up', '-d']);
    await waitForTenant(state.origin, 90_000, ca);
    state.ready = true;
    saveState(record, state);
    printConnection(state);
  },
  async 'update-web'(root, slug) {
    const state = readyWorkspace(root, slug);
    // Only rebuild an explicitly tagged local repository, never a registry reference, digest or ID.
    if (typeof state.image !== 'string' || !/^(?!sha256:)[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*:[\w][\w.-]{0,127}$/.test(state.image)) {
      throw new Error('Image non prise en charge : utiliser une image locale sous la forme dépôt:tag.');
    }
    const path = join(root, slug);
    const ca = readFileSync(join(root, 'ca.crt'));
    const webCompose = (...args) => compose(path, state.project, args, { privateOutput: true });
    try {
      if (!(await webCompose('ps', '--all', '--quiet', 'web'))) {
        throw new Error('Aucun conteneur web existant pour cet espace local.');
      }
    } catch (error) {
      throw new Error(`Impossible de retrouver le web de cet espace local : ${error.message}`);
    }
    try {
      await command('docker', ['build', '--quiet', '--pull=false', '-f', join(checkout, 'infra', 'Dockerfile'),
        '-t', state.image, checkout], { timeout: 600_000, privateOutput: true });
    } catch (error) {
      throw new Error(`Échec de la construction de l’image locale ${state.image} : ${error.message}`);
    }
    try {
      await webCompose('up', '-d', '--no-deps', '--pull', 'never', '--no-build', '--force-recreate', 'web');
    } catch (error) {
      throw new Error(`Impossible de recréer le web de cet espace local : ${error.message}`);
    }
    await waitForWeb(state.origin, 90_000, ca);
    console.log(`Web mis à jour : ${state.origin}/connexion`);
  },
  async 'dev-web'(root, slug) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
      if (!(await withTenantLock(root, slug, () => developWeb(root, slug, controller.signal), { session: true }))) {
        process.exitCode = 75;
      }
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  },
  inspect(root, slug) {
    printConnection(readState(stateFile(root, slug)));
  },
  async reset(root, slug) {
    const path = join(root, slug);
    const state = readState(stateFile(root, slug));
    if (state && existsSync(join(path, '.env'))) {
      await compose(path, state.project, ['down', '--volumes', '--remove-orphans']);
    }
    rmSync(path, { recursive: true, force: true });
  },
}, { perSlug: true, rootLockedOperations: ['provision', 'update-web'], selfLockedOperations: ['dev-web'] });
