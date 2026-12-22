import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));

async function freePort() {
  const probe = createNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/**
 * Starts an isolated provider console against a synthetic HTTP AI service and synthetic HTTPS tenant instances,
 * signs in via Playwright, and returns a `close()` helper to clean up all processes, sockets, and temp files.
 * With `restoresPages`, the browser keeps a page left and restores it from its history, as people's browsers do: the
 * whole Chromium, since the headless one Playwright launches by default never does.
 */
export async function startProviderRecetteHarness({
  prefix,
  email,
  provisionSecret,
  spaces,
  createStore,
  handleOrion,
  handleTenant,
  restoresPages = false,
}) {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  const password = randomBytes(24).toString('hex');
  const activeSpaces = spaces.filter((space) => (space.status ?? 'ready') === 'ready');
  let orionServer;
  let tenantServer;
  let provider;
  let browser;

  async function close() {
    await browser?.close();
    if (provider && provider.exitCode === null && provider.signalCode === null) {
      provider.kill();
      await once(provider, 'exit');
    }
    if (orionServer) await new Promise((resolve) => { orionServer.closeAllConnections(); orionServer.close(resolve); });
    if (tenantServer) await new Promise((resolve) => { tenantServer.closeAllConnections(); tenantServer.close(resolve); });
    rmSync(directory, { recursive: true, force: true });
  }

  try {
    orionServer = createHttpServer(handleOrion);
    orionServer.listen(0, '127.0.0.1');
    await once(orionServer, 'listening');
    const orionOrigin = `http://127.0.0.1:${orionServer.address().port}`;

    const keyFile = join(directory, 'tenants.key');
    const certFile = join(directory, 'tenants.crt');
    const subjectAltName = activeSpaces.map(({ slug }) => `DNS:${slug}.localhost`).join(',');
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=tenants.localhost',
      '-addext', `subjectAltName=${subjectAltName}`,
      '-keyout', keyFile, '-out', certFile,
    ]);

    const tenantState = Object.fromEntries(activeSpaces.map(({ slug }) => [slug, createStore(slug)]));
    tenantServer = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (request, response) => {
      const slug = (request.headers.host ?? '').split('.')[0];
      const store = tenantState[slug];
      if (!store || request.headers.authorization !== `Bearer ${provisionSecret}`) {
        response.writeHead(store ? 401 : 404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => {
        const { pathname } = new URL(request.url, 'https://tenant.invalid');
        const send = (status, payload) => {
          response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          response.end(JSON.stringify(payload));
        };
        handleTenant({ slug, store, method: request.method, pathname, body, send, orionOrigin });
      });
    });
    tenantServer.listen(0, '127.0.0.1');
    await once(tenantServer, 'listening');
    const tenantPort = tenantServer.address().port;

    const localhostHook = join(directory, 'localhost.mjs');
    writeFileSync(localhostHook, `import dns from 'node:dns';
const lookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (typeof options === 'function') [callback, options] = [options, {}];
  if (typeof hostname !== 'string' || !hostname.endsWith('.localhost')) return lookup.call(this, hostname, options, callback);
  const address = { address: '127.0.0.1', family: 4 };
  const all = typeof options === 'object' && options?.all;
  process.nextTick(() => (all ? callback(null, [address]) : callback(null, address.address, address.family)));
};
`);

    const inspectCommand = join(directory, 'inspect.mjs');
    writeFileSync(inspectCommand, `#!/usr/bin/env node
const slug = process.argv[3];
console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost:${tenantPort}', provisionSecret: ${JSON.stringify(provisionSecret)} }));
`, { mode: 0o700 });

    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      NEXT_TELEMETRY_DISABLED: '1',
      PORT: String(port),
      GAIA_PROVIDER_HOST: '127.0.0.1',
      GAIA_PROVIDER_ORIGIN: origin,
      GAIA_PROVIDER_STATE_DIR: directory,
      GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex'),
      GAIA_PROVIDER_EMAIL: email,
      GAIA_PROVIDER_PASSWORD: password,
      GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
      GAIA_PROVISION_COMMAND: inspectCommand,
      GAIA_AI_SERVICE_TEST_ORIGINS: orionOrigin,
      NODE_EXTRA_CA_CERTS: certFile,
    };

    execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { openWorkspaces } from './apps/provider/src/workspaces.ts';
      openWorkspaces();
    `], { cwd: root, env });
    const db = new DatabaseSync(join(directory, 'provider.sqlite'));
    try {
      const insert = db.prepare('INSERT INTO workspace (slug, name, origin, status) VALUES (?, ?, ?, ?)');
      for (const { slug, name, status = 'ready' } of spaces) {
        insert.run(slug, name, status === 'ready' ? `https://${slug}.localhost:${tenantPort}` : null, status);
      }
    } finally {
      db.close();
    }

    provider = fork(join(root, 'apps/provider/server.mjs'), [], {
      cwd: root,
      env,
      execArgv: ['--import', localhostHook],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    await Promise.race([
      once(provider, 'message').then(([message]) => assert.equal(message.type, 'gaia-provider-ready')),
      once(provider, 'exit').then(([code]) => { throw Error(`Console arrêtée avant la recette (${code})`); }),
    ]);

    browser = await chromium.launch(restoresPages ? { channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] } : {});
    // A context of its own, so that a recipe can open a second tab of the same session (`page.context().newPage()`).
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();

    // Signs the fournisseur in, from the connexion: at the start, and again for a recipe that signed out.
    const signIn = async () => {
      await page.goto(origin);
      await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
      await page.getByRole('button', { name: 'Continuer', exact: true }).click();
      await page.getByLabel('Mot de passe', { exact: true }).fill(password);
      await page.getByLabel('Mot de passe', { exact: true }).press('Enter');
      await page.waitForURL(`${origin}/`);
    };
    await signIn();

    return { directory, origin, orionOrigin, tenantPort, tenantState, page, signIn, close };
  } catch (error) {
    await close();
    throw error;
  }
}
