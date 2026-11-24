#!/usr/bin/env node
import { mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { command, credentials, printConnection, readState, run, saveState, secret, template,
  tenantEnv, waitForTenant, waitForWeb, writePrivate } from './provision-common.mjs';

const localPorts = `services:
  gateway:
    ports:
      - "127.0.0.1:\${GAIA_HTTPS_PORT}:443"
      - "[::1]:\${GAIA_HTTPS_PORT}:443"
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

function compose(path, project, args, { privateOutput = false } = {}) {
  const env = { ...process.env };
  for (const key of ['GAIA_TENANT_IMAGE', 'TENANT_HOST', 'PUBLIC_ORIGIN', 'POSTGRES_PASSWORD',
    'BETTER_AUTH_SECRET', 'PROVISION_SECRET', 'GAIA_HTTPS_PORT', 'COMPOSE_ENV_FILES',
    'COMPOSE_REMOVE_ORPHANS']) delete env[key];
  return command('docker', ['compose', '--project-name', project, '--project-directory', path,
    '--env-file', join(path, '.env'), '-f', join(path, 'compose.yaml'), '-f', join(path, 'local.yaml'), ...args],
  { env, timeout: 240_000, privateOutput });
}

const stateFile = (root, slug) => join(root, slug, 'state.json');
const checkout = fileURLToPath(new URL('../', import.meta.url));
const localEnv = (state) => tenantEnv(state) + `GAIA_HTTPS_PORT=${state.port}\n`;

function readyWorkspace(root, slug) {
  let state;
  try {
    state = readState(stateFile(root, slug));
  } catch {
    throw new Error('Impossible de lire l’état de cet espace local.');
  }
  if (state?.ready !== true) throw new Error('Aucun espace local prêt pour ce slug.');
  if (!Number.isInteger(state.port) || state.port < 1 || state.port > 65535
    || state.origin !== `https://${slug}.localhost:${state.port}`
    || typeof state.project !== 'string' || !new RegExp(`^gaia-local-[a-f0-9]{16}-${slug}$`).test(state.project)) {
    throw new Error('État de l’espace local incohérent.');
  }
  // Only rebuild an explicitly tagged local repository, never a registry reference, digest or ID.
  if (typeof state.image !== 'string' || !/^(?!sha256:)[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*:[\w][\w.-]{0,127}$/.test(state.image)) {
    throw new Error('Image non prise en charge : utiliser une image locale sous la forme dépôt:tag.');
  }
  const path = join(root, slug);
  if (!existsSync(join(path, '.env')) || readFileSync(join(path, '.env'), 'utf8') !== localEnv(state)) {
    throw new Error('Le fichier .env de l’espace est absent ou ne correspond pas à son état.');
  }
  return state;
}

await run(import.meta.url, process.env.GAIA_LOCAL_STATE_DIR || join(homedir(), '.local', 'state', 'gaia-local'), {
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
    writePrivate(join(path, 'local.yaml'), localPorts);
    writePrivate(join(path, '.env'), localEnv(state));
    await compose(path, state.project, ['up', '-d']);
    await waitForTenant(state.origin, 90_000, ca);
    state.ready = true;
    saveState(record, state);
    printConnection(state);
  },
  async 'update-web'(root, slug) {
    const state = readyWorkspace(root, slug);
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
}, { perSlug: true, rootLockedOperations: ['provision', 'update-web'] });
