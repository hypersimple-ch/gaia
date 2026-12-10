// Key replacement controls and write-only secret guarantees for inference connections (ticket #204):
// verifies 401/403/422/502/200 API controls, zero secret leaks in API responses, registry/workspace
// reads, SQLite storage, logs, and compiled SSR HTML of /service-ia and workspace routes.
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
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { POST as rotateConnection } from '../app/api/ai-services/connections/rotate/route.ts';
import { initializeProvider } from '../lib/runtime.ts';
import { keyReplacementScopeText } from '../src/service-ia.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const prodInitialKey = 'orion-prod-initial-key-0123456789';
const prodRotatedKey = 'orion-prod-rotated-key-0123456789';
const essaisInitialKey = 'orion-essais-initial-key-0123456';
const essaisRotatedKey = 'orion-essais-rotated-key-0123456';
const allSecrets = [prodInitialKey, prodRotatedKey, essaisInitialKey, essaisRotatedKey];

function captureLogs(t) {
  const written = [];
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk, ...rest) => {
      written.push(String(chunk));
      return original(chunk, ...rest);
    });
  }
  return written;
}

function assertNoSecretLeaks(text, where) {
  for (const secret of allSecrets) {
    assert.equal(text.includes(secret), false, `Secret leaked in ${where}`);
  }
}

async function freePort() {
  const probe = createNetServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

test('rotate API enforces auth/CSRF/422/502/200 controls and keeps keys write-only across registry and workspace reads', { timeout: 30_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gaia-key-rotation-api-'));
  const command = join(directory, 'inspect.mjs');
  const providerOrigin = 'http://127.0.0.1:3205';
  const provisionSecret = 'rotation-api-tenant-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  const writtenLogs = captureLogs(t);

  const envBackup = {
    NODE_ENV: process.env.NODE_ENV,
    GAIA_PROVIDER_ORIGIN: process.env.GAIA_PROVIDER_ORIGIN,
    GAIA_PROVIDER_EMAIL: process.env.GAIA_PROVIDER_EMAIL,
    GAIA_PROVIDER_PASSWORD: process.env.GAIA_PROVIDER_PASSWORD,
    GAIA_PROVIDER_STATE_DIR: process.env.GAIA_PROVIDER_STATE_DIR,
    GAIA_PROVIDER_STATE_KEY: process.env.GAIA_PROVIDER_STATE_KEY,
    GAIA_TENANT_ORIGIN_SUFFIX: process.env.GAIA_TENANT_ORIGIN_SUFFIX,
    GAIA_PROVISION_COMMAND: process.env.GAIA_PROVISION_COMMAND,
    GAIA_AI_SERVICE_TEST_ORIGINS: process.env.GAIA_AI_SERVICE_TEST_ORIGINS,
  };
  t.after(() => {
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(directory, { recursive: true, force: true });
  });

  const orionAuthHeaders = [];
  const orionServer = createHttpServer((request, response) => {
    orionAuthHeaders.push(request.headers.authorization);
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'atlas-v2', owned_by: 'orion' }] }));
    });
  });
  orionServer.listen(0, '127.0.0.1');
  await once(orionServer, 'listening');
  t.after(() => new Promise((resolve) => { orionServer.closeAllConnections(); orionServer.close(resolve); }));
  const serviceOrigin = `http://127.0.0.1:${orionServer.address().port}`;

  Object.assign(process.env, {
    NODE_ENV: 'test',
    GAIA_PROVIDER_ORIGIN: providerOrigin,
    GAIA_PROVIDER_EMAIL: credentials.email,
    GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '0c'.repeat(32),
    GAIA_TENANT_ORIGIN_SUFFIX: 'localhost',
    GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin,
  });
  writeFileSync(command, `#!/usr/bin/env node
const answer = (slug) => console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(provisionSecret)} }));
if (process.argv[2] === 'inspect') answer(process.argv[3]);
else { let input = ''; process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => answer(JSON.parse(input).slug)); }
`, { mode: 0o700 });

  const routes = { alpes: [], jura: [] };
  const tenantKeys = { alpes: '', jura: '' };
  let failJura = false;
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = ['alpes', 'jura'].find((slug) => String(url).startsWith(`https://${slug}.localhost`));
    if (!target) return realFetch(url, options);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    const origin = `https://${target}.localhost`;
    const path = String(url).slice(origin.length);
    if (path === '/api/provision') {
      return Response.json({ invitationUrl: `${origin}/invitation#token=fiction-token-0123456789`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    }
    if (target === 'jura' && failJura) return Response.json({ error: 'unavailable' }, { status: 503 });
    if (path === '/api/inference/routes') return Response.json({ routes: routes[target] });
    if (path === '/api/models/catalogue') return Response.json({ revision: 'rev-1', defaultName: 'Rapide', fallbackNames: [], routes: [], models: [] });
    const pushedRoute = /^\/api\/inference\/routes\/(.+)$/.exec(path);
    if (pushedRoute) {
      const applied = { id: pushedRoute[1], ...JSON.parse(options.body) };
      routes[target] = [...routes[target].filter((r) => r.id !== applied.id), applied];
      return Response.json(applied);
    }
    const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(path);
    if (connMatch) {
      const parsed = JSON.parse(options.body);
      tenantKeys[target] = parsed.key;
      return Response.json({ id: connMatch[1], label: parsed.label, endpoint: parsed.endpoint });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  for (const [slug, name] of [['alpes', 'Alpes'], ['jura', 'Jura']]) {
    runtime.workspaces.create(new URLSearchParams({ slug, name, logoUrl: '', color: '#263e6c', email: 'admin@example.test' }));
  }
  for (let n = 0; n < 200 && runtime.workspaces.list().filter((s) => s.status === 'ready').length < 2; n++) await delay(30);
  assert.equal(runtime.workspaces.list().filter((s) => s.status === 'ready').length, 2);

  const orion = runtime.aiServices.declareService(new URLSearchParams({ label: 'Orion', endpoint: `${serviceOrigin}/v1` }));
  const prod = runtime.aiServices.registerConnection(orion.id, new URLSearchParams({ label: 'Production', key: prodInitialKey }));
  const essais = runtime.aiServices.registerConnection(orion.id, new URLSearchParams({ label: 'Essais', key: essaisInitialKey }));
  await runtime.aiServices.discoverModels(prod.id);
  runtime.aiServices.registerModel(prod.id, new URLSearchParams({ model: 'atlas-v2' }));

  for (const [slug, name] of [['alpes', 'Rapide'], ['jura', 'Courant']]) {
    await runtime.workspaces.pushInferenceConnection(slug, runtime.aiServices.connectionPush(prod.id));
    await runtime.workspaces.pushInferenceRoute(slug, `route-${slug}-atlas`, {
      connectionId: prod.id, model: 'atlas-v2', usage: 'chat', name,
      inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500, approve: true, approvedBy: 'op@example.test',
    });
  }

  // Scope messaging before validation.
  assert.equal(
    keyReplacementScopeText('Orion / Production', runtime.workspaces.spacesUsing({ connectionId: prod.id })),
    'Portée inter-espaces — connexion Orion / Production : cette action remplace la clé pour les espaces Alpes, Jura.',
  );
  assert.equal(
    keyReplacementScopeText('Orion / Essais', runtime.workspaces.spacesUsing({ connectionId: essais.id })),
    'Connexion Orion / Essais : aucun espace n’utilise actuellement cette connexion.',
  );

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);

  const postRotate = (body, headers = { cookie, origin: providerOrigin }) =>
    rotateConnection(new Request(`${providerOrigin}/api/ai-services/connections/rotate`, {
      method: 'POST',
      headers,
      body: new URLSearchParams(body),
    }));

  // 1. 401 when unauthenticated, 403 on bad origin or CSRF.
  const unauth = await postRotate({ csrf, connectionId: prod.id, key: prodRotatedKey }, { origin: providerOrigin });
  assert.equal(unauth.status, 401);
  const badOrigin = await postRotate({ csrf, connectionId: prod.id, key: prodRotatedKey }, { cookie, origin: 'https://evil.example' });
  assert.equal(badOrigin.status, 403);
  const badCsrf = await postRotate({ csrf: 'wrong-csrf', connectionId: prod.id, key: prodRotatedKey });
  assert.equal(badCsrf.status, 403);

  // 2. 422 validation preserves existing key on registry and instances.
  const tooShort = await postRotate({ csrf, connectionId: prod.id, key: 'trop-court' });
  assert.equal(tooShort.status, 422);
  const shortBody = await tooShort.json();
  assert.equal(shortBody.field, 'key');
  assert.match(shortBody.error, /16/);
  assert.equal(tenantKeys.alpes, prodInitialKey);
  assert.equal(tenantKeys.jura, prodInitialKey);

  // 3. 502 partial push does not overwrite stored key and never leaks keys.
  failJura = true;
  const partial = await postRotate({ csrf, connectionId: prod.id, key: prodRotatedKey });
  assert.equal(partial.status, 502);
  const partialText = await partial.text();
  assertNoSecretLeaks(partialText, '502 rotate response');
  const partialJson = JSON.parse(partialText);
  assert.equal(partialJson.confirmed, false);
  assert.equal(partialJson.results.find((r) => r.slug === 'alpes')?.status, 'acknowledged');
  assert.equal(partialJson.results.find((r) => r.slug === 'jura')?.status, 'failed');
  assert.equal(runtime.aiServices.connectionPush(prod.id).key, prodInitialKey);

  // 4. 200 full ack on used connection updates stored key and never returns any key.
  failJura = false;
  const okUsed = await postRotate({ csrf, connectionId: prod.id, key: prodRotatedKey });
  assert.equal(okUsed.status, 200);
  const okUsedText = await okUsed.text();
  assertNoSecretLeaks(okUsedText, '200 rotate response (used)');
  assert.equal(tenantKeys.alpes, prodRotatedKey);
  assert.equal(tenantKeys.jura, prodRotatedKey);

  // Subsequent discovery sends the new key.
  orionAuthHeaders.length = 0;
  await runtime.aiServices.discoverModels(prod.id);
  assert.deepEqual(orionAuthHeaders, [`Bearer ${prodRotatedKey}`]);

  // 5. 200 rotation on unused connection (0 spaces).
  const okUnused = await postRotate({ csrf, connectionId: essais.id, key: essaisRotatedKey });
  assert.equal(okUnused.status, 200);
  const okUnusedText = await okUnused.text();
  assertNoSecretLeaks(okUnusedText, '200 rotate response (unused)');
  assert.deepEqual(JSON.parse(okUnusedText).results, []);
  orionAuthHeaders.length = 0;
  await runtime.aiServices.discoverModels(essais.id);
  assert.deepEqual(orionAuthHeaders, [`Bearer ${essaisRotatedKey}`]);

  // 6. Write-only check across registry reads, workspace reads, SQLite file, and logs.
  const registryReads = JSON.stringify({
    services: runtime.aiServices.services(),
    connections: runtime.aiServices.connections(orion.id),
    models: runtime.aiServices.models(),
    discovery: [runtime.aiServices.discovery(prod.id), runtime.aiServices.discovery(essais.id)],
    spaces: runtime.workspaces.spacesUsing({ connectionId: prod.id }),
    assignments: runtime.workspaces.inferenceAssignments(),
    alpesRoutes: await runtime.workspaces.readInferenceRoutes('alpes'),
    alpesCatalogue: await runtime.workspaces.readCatalogue('alpes'),
  });
  assertNoSecretLeaks(registryReads, 'registry and workspace reads');

  const sqliteBytes = readFileSync(join(directory, 'ai-services.sqlite'));
  for (const secret of allSecrets) {
    assert.equal(sqliteBytes.includes(Buffer.from(secret, 'utf8')), false, 'SQLite must encrypt keys at rest');
  }
  assertNoSecretLeaks(writtenLogs.join('\n'), 'stdout/stderr logs');
});

test('SSR /service-ia and workspace routes expose Remplacer la clé controls without leaking secrets', { timeout: 30_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gaia-key-rotation-ssr-'));
  let provider;
  let orionServer;
  let tenantServer;
  t.after(async () => {
    if (provider && provider.exitCode === null && provider.signalCode === null) {
      provider.kill();
      await once(provider, 'exit');
    }
    if (orionServer) await new Promise((resolve) => { orionServer.closeAllConnections(); orionServer.close(resolve); });
    if (tenantServer) await new Promise((resolve) => { tenantServer.closeAllConnections(); tenantServer.close(resolve); });
    rmSync(directory, { recursive: true, force: true });
  });

  orionServer = createHttpServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'atlas-v2', owned_by: 'orion' }] }));
    });
  });
  orionServer.listen(0, '127.0.0.1');
  await once(orionServer, 'listening');
  const orionOrigin = `http://127.0.0.1:${orionServer.address().port}`;

  const keyFile = join(directory, 'tenants.key');
  const certFile = join(directory, 'tenants.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=tenants.localhost', '-addext', 'subjectAltName=DNS:alpes.localhost',
    '-keyout', keyFile, '-out', certFile,
  ]);
  const provisionSecret = 'ssr-test-tenant-secret';
  tenantServer = createHttpsServer({ key: readFileSync(keyFile), cert: readFileSync(certFile) }, (request, response) => {
    request.resume();
    request.on('end', () => {
      const { pathname } = new URL(request.url, 'https://tenant.invalid');
      const send = (status, payload) => {
        response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        response.end(JSON.stringify(payload));
      };
      if (pathname === '/api/inference/routes') return send(200, { routes: [] });
      if (pathname === '/api/inference/chat-catalogue') return send(200, { descriptions: {}, fallbackOrder: [] });
      if (pathname === '/api/models/catalogue') return send(200, { revision: 'r1', defaultName: '', fallbackNames: [], routes: [], models: [] });
      if (/^\/api\/inference\/connections\/[^/]+$/.test(pathname)) {
        return send(200, { id: pathname.split('/').pop(), label: 'Orion/Production', endpoint: `${orionOrigin}/v1` });
      }
      return send(404, { error: 'not_found' });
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
  const email = 'ssr-rotation@example.invalid';
  const password = randomBytes(18).toString('hex');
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
    import { openAiServices } from './apps/provider/src/ai-services.ts';
    openWorkspaces();
    const ai = openAiServices();
    const srv = ai.declareService(new URLSearchParams({ label: 'Orion', endpoint: ${JSON.stringify(`${orionOrigin}/v1`)} }));
    ai.registerConnection(srv.id, new URLSearchParams({ label: 'Production', key: ${JSON.stringify(prodInitialKey)} }));
  `], { cwd: root, env });
  const db = new DatabaseSync(join(directory, 'provider.sqlite'));
  db.prepare("INSERT INTO workspace (slug, name, origin, status) VALUES ('alpes', 'Alpes', ?, 'ready')").run(`https://alpes.localhost:${tenantPort}`);
  db.close();

  provider = fork(join(root, 'apps/provider/server.mjs'), [], {
    cwd: root,
    env,
    execArgv: ['--import', localhostHook],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  await Promise.race([
    once(provider, 'message').then(([msg]) => assert.equal(msg.type, 'gaia-provider-ready')),
    once(provider, 'exit').then(([code]) => { throw Error(`Provider exited early (${code})`); }),
  ]);

  const loginRes = await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { Origin: origin },
    body: new URLSearchParams({ email, password }),
  });
  assert.equal(loginRes.status, 204);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  const serviceIaHtml = await (await fetch(`${origin}/service-ia`, { headers: { Cookie: cookie } })).text();
  assert.ok(serviceIaHtml.includes('Remplacer la clé'), 'SSR /service-ia must render Remplacer la clé action');
  assert.equal(serviceIaHtml.includes('Roter la clé'), false, 'SSR /service-ia must not keep old Roter la clé label');
  assertNoSecretLeaks(serviceIaHtml, 'SSR /service-ia');

  for (const path of ['/workspaces/alpes/catalogue', '/workspaces/alpes/assignments']) {
    const html = await (await fetch(`${origin}${path}`, { headers: { Cookie: cookie } })).text();
    assertNoSecretLeaks(html, `SSR ${path}`);
  }
});
