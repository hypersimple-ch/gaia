// Assigning an exact pre-registered model to a chat usage of an espace (ticket #212), through the route the
// console serves: only the authenticated fournisseur, with a valid form, pushes the connection (write-only
// key) and the AI route to the concerned instance, and the applied state is confirmed. A service and a key
// alone are never a valid choice; the key is never returned nor logged.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as assign } from '../app/api/workspaces/[slug]/assignments/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

test('only an authenticated supplier assigns an exact pre-registered model and pushes connection and route', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-assignment-command-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'alpes';
  const tenantOrigin = 'https://alpes.localhost';
  const providerOrigin = 'http://127.0.0.1:3201';
  const provisionSecret = 'alpes-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  // A synthetic service: it answers beta-v3 for the key, so it can be pre-registered.
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'beta-v3', owned_by: 'synthetique' }] }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;

  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '07'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret }))});\n`, { mode: 0o700 });

  // The instance answers the pushes with the applied state, without the key. The provider's own discovery
  // call to the synthetic service passes through to the real server.
  const realFetch = globalThis.fetch;
  const pushed = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith(tenantOrigin)) return realFetch(url, options);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    if (url === `${tenantOrigin}/api/provision`) return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const body = JSON.parse(options.body);
    pushed.push({ url, method: options.method, body });
    if (url.startsWith(`${tenantOrigin}/api/inference/connections/`)) {
      const id = url.split('/').pop();
      return Response.json({ id, label: body.label, endpoint: body.endpoint, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' });
    }
    if (url.startsWith(`${tenantOrigin}/api/inference/routes/`)) {
      const id = url.split('/').pop();
      return Response.json({ id, ...body, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');

  const service = runtime.aiServices.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const connection = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 1', key }));
  await runtime.aiServices.discoverModels(connection.id);
  const model = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'beta-v3' }));

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (body, headers = { cookie, origin: providerOrigin }) => assign(new Request(`${providerOrigin}/api/workspaces/${slug}/assignments`, { method: 'POST', headers, body }), { params: Promise.resolve({ slug }) });
  const fields = { csrf, model: model.id, usage: 'chat', name: 'Good', inputCreditsPerMillion: '500', outputCreditsPerMillion: '1500' };

  // Nobody but the supplier, with a valid form, assigns a model.
  assert.equal((await submit(new URLSearchParams(fields), { origin: providerOrigin })).status, 401);
  assert.equal((await submit(new URLSearchParams(fields), { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal((await submit(new URLSearchParams({ ...fields, csrf: 'wrong' }))).status, 403);
  assert.equal(pushed.filter(({ url }) => url.includes('/api/inference/')).length, 0, 'nothing is pushed without the supplier');

  // A service and a key alone are never a valid choice: an unknown registry model is refused.
  const refused = await submit(new URLSearchParams({ ...fields, model: 'inconnue' }));
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /modèle préenregistré/);
  // A tariff must be a whole number of credits per million tokens.
  assert.equal((await submit(new URLSearchParams({ ...fields, inputCreditsPerMillion: '1.5' }))).status, 400);
  assert.equal(pushed.filter(({ url }) => url.includes('/api/inference/')).length, 0);

  const assigned = await submit(new URLSearchParams(fields));
  assert.equal(assigned.status, 201);
  const view = await assigned.json();
  assert.equal(view.name, 'Good');
  assert.equal(view.usage, 'chat');
  assert.equal(view.inputCreditsPerMillion, 500);
  assert.equal(view.outputCreditsPerMillion, 1500);
  assert.equal(view.modelId, 'beta-v3');
  assert.equal(view.connectionLabel, 'A/clé 1');
  assert.equal(view.serviceLabel, 'A');
  assert.ok(!JSON.stringify(view).includes(key), 'the key is never returned');

  // The connection then the route were pushed to the concerned instance, with the write-only key.
  const inference = pushed.filter(({ url }) => url.includes('/api/inference/'));
  assert.equal(inference.length, 2);
  assert.equal(inference[0].url, `${tenantOrigin}/api/inference/connections/${connection.id}`);
  assert.equal(inference[0].method, 'PUT');
  assert.equal(inference[0].body.key, key);
  assert.equal(inference[0].body.label, 'A/clé 1');
  assert.equal(inference[0].body.endpoint, `${serviceOrigin}/v1`);
  assert.equal(inference[1].url, `${tenantOrigin}/api/inference/routes/route-${model.id}`);
  assert.equal(inference[1].method, 'PUT');
  assert.deepEqual(inference[1].body, { connectionId: connection.id, model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  assert.equal(Object.hasOwn(inference[1].body, 'key'), false, 'the route carries no key');
});