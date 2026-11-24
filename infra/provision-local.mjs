#!/usr/bin/env node
import { mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { command, credentials, printConnection, readState, run, saveState, secret, template,
  tenantEnv, waitForTenant, writePrivate } from './provision-common.mjs';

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

function compose(path, project, ...args) {
  const env = { ...process.env };
  for (const key of ['GAIA_TENANT_IMAGE', 'TENANT_HOST', 'PUBLIC_ORIGIN', 'POSTGRES_PASSWORD',
    'BETTER_AUTH_SECRET', 'PROVISION_SECRET', 'GAIA_HTTPS_PORT', 'COMPOSE_ENV_FILES']) delete env[key];
  return command('docker', ['compose', '--project-name', project, '--project-directory', path,
    '--env-file', join(path, '.env'), '-f', join(path, 'compose.yaml'), '-f', join(path, 'local.yaml'), ...args],
  { env, timeout: 240_000 });
}

const stateFile = (root, slug) => join(root, slug, 'state.json');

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
    writePrivate(join(path, '.env'), tenantEnv(state) + `GAIA_HTTPS_PORT=${state.port}\n`);
    await compose(path, state.project, 'up', '-d');
    await waitForTenant(state.origin, 90_000, ca);
    state.ready = true;
    saveState(record, state);
    printConnection(state);
  },
  inspect(root, slug) {
    printConnection(readState(stateFile(root, slug)));
  },
  async reset(root, slug) {
    const path = join(root, slug);
    const state = readState(stateFile(root, slug));
    if (state && existsSync(join(path, '.env'))) {
      await compose(path, state.project, 'down', '--volumes', '--remove-orphans');
    }
    rmSync(path, { recursive: true, force: true });
  },
});
