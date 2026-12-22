// The interfaces of the discovery and of the pre-registration of models (ticket #210), through the routes the
// console serves: only the authenticated fournisseur, with a valid form, asks a connection for its models and
// pre-registers one of them. No read ever answers a key, and a model that was not discovered is refused.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { POST as register } from '../app/api/ai-models/route.ts';
import { POST as discover } from '../app/api/ai-models/discovery/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

test('only an authenticated supplier discovers the models of a connection and pre-registers one of them', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-ai-model-command-'));
  const command = join(directory, 'fixture.mjs');
  const providerOrigin = 'http://127.0.0.1:3199';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  // A synthetic service on this machine: it answers alpha-v2 and beta-v3 for the key, until it is broken.
  const received = [];
  let broken = false;
  const server = createServer((request, response) => {
    received.push({ url: request.url, authorization: request.headers.authorization });
    request.resume();
    request.on('end', () => {
      if (broken) {
        response.writeHead(503, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'maintenance' } }));
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'alpha-v2', owned_by: 'synthetique' }, { id: 'beta-v3', owned_by: 'synthetique' }] }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;

  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '05'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin });
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: 'https://fiction.localhost', provisionSecret: 'fiction-provision-secret' }))});\n`, { mode: 0o700 });
  const runtime = initializeProvider();
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const call = (handler, body, headers = { cookie, origin: providerOrigin }) => handler(new Request(`${providerOrigin}/api/ai-models`, { method: 'POST', headers, body }), {});
  const discovery = (body, headers) => call(discover, body, headers);
  const registration = (body, headers) => call(register, body, headers);

  const service = runtime.aiServices.declareService(new URLSearchParams({ label: 'Service A', endpoint: `${serviceOrigin}/v1` }));
  const connection = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 1', key }));

  // Nobody but the supplier, with a valid form, asks a connection for its models.
  const asked = new URLSearchParams({ csrf, connectionId: connection.id });
  assert.equal((await discovery(asked, { origin: providerOrigin })).status, 401);
  assert.equal((await discovery(asked, { cookie, origin: 'https://untrusted.example.test' })).status, 403);
  assert.equal((await discovery(new URLSearchParams({ ...Object.fromEntries(asked), csrf: 'wrong' }))).status, 403);
  assert.equal(received.length, 0, 'no service is asked without the supplier');
  assert.equal(runtime.aiServices.discovery(connection.id).refreshedAt, null);

  const unknown = await discovery(new URLSearchParams({ csrf, connectionId: 'inconnue' }));
  assert.equal(unknown.status, 422);
  assert.match((await unknown.json()).error, /introuvable|inconnue/);

  const discovered = await discovery(asked);
  assert.equal(discovered.status, 200);
  // A discovery answers what the connection now knows: the models its key gives access to, and those the
  // operator pre-registered, as they now stand.
  const found = await discovered.json();
  assert.deepEqual(Object.keys(found).sort(), ['discovery', 'models']);
  assert.deepEqual(Object.keys(found.discovery).sort(), ['connectionId', 'failedAt', 'failure', 'models', 'refreshedAt']);
  assert.deepEqual(found.discovery.models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.deepEqual(found.models, []);
  assert.deepEqual(received, [{ url: '/v1/models', authorization: `Bearer ${key}` }]);

  // A model is pre-registered only among those the connection discovered; nothing of the key comes back.
  const refused = await registration(new URLSearchParams({ csrf, connectionId: connection.id, model: 'gamma-v9' }));
  assert.equal(refused.status, 422);
  assert.deepEqual(await refused.json(), {
    error: 'Ce modèle n’a pas été découvert pour cette connexion\u00a0: choisissez un modèle que sa clé donne accès.', field: 'model',
  });
  assert.equal((await registration(new URLSearchParams({ csrf, connectionId: 'inconnue', model: 'alpha-v2' }))).status, 422);
  assert.deepEqual(runtime.aiServices.models(), []);

  const registered = await registration(new URLSearchParams({ csrf, connectionId: connection.id, model: 'alpha-v2' }));
  assert.equal(registered.status, 201);
  const model = await registered.json();
  assert.equal((await registration(new URLSearchParams({ csrf, connectionId: connection.id, model: 'beta-v3' }))).status, 201);
  assert.deepEqual(Object.keys(model).sort(), ['available', 'capabilities', 'connectionId', 'contextWindow', 'createdAt', 'id',
    'maxOutputTokens', 'missingSince', 'modelId', 'ownedBy', 'priceLabel', 'prices', 'serviceId']);
  assert.deepEqual({ modelId: model.modelId, connectionId: model.connectionId, available: model.available, prices: model.prices, priceLabel: model.priceLabel },
    { modelId: 'alpha-v2', connectionId: connection.id, available: true, prices: [], priceLabel: 'non communiqué' });
  assert.ok(!JSON.stringify(model).includes(key));
  assert.equal((await registration(new URLSearchParams({ csrf, connectionId: connection.id, model: 'alpha-v2' }))).status, 422, 'a model is pre-registered once per connection');
  assert.deepEqual(runtime.aiServices.models().map(({ modelId }) => modelId), ['alpha-v2', 'beta-v3']);

  // A service that is down is a failed discovery, which erases nothing.
  broken = true;
  const failed = await discovery(asked);
  assert.equal(failed.status, 200);
  const outage = await failed.json();
  assert.match(outage.discovery.failure, /503/);
  assert.deepEqual(outage.discovery.models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.deepEqual(outage.models.map(({ modelId, available }) => ({ modelId, available })),
    [{ modelId: 'alpha-v2', available: true }, { modelId: 'beta-v3', available: true }]);

  // After a successful refresh that no longer lists a model, it is flagged as disappeared, and kept.
  broken = false;
  const served = [{ id: 'alpha-v2', owned_by: 'synthetique' }];
  server.removeAllListeners('request');
  server.on('request', (request, response) => {
    received.push({ url: request.url, authorization: request.headers.authorization });
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: served }));
    });
  });
  const refreshed = await discovery(asked);
  assert.equal(refreshed.status, 200);
  const after = await refreshed.json();
  assert.deepEqual(after.discovery.models.map(({ id }) => id), ['alpha-v2']);
  // The model that disappeared is flagged in the answer, and kept.
  assert.deepEqual(after.models.map(({ modelId, available }) => ({ modelId, available })),
    [{ modelId: 'alpha-v2', available: true }, { modelId: 'beta-v3', available: false }]);
  const disappeared = after.models.find(({ modelId }) => modelId === 'beta-v3');
  assert.ok(Date.parse(disappeared.missingSince) > 0);
  assert.deepEqual(runtime.aiServices.models().map(({ modelId, available }) => ({ modelId, available })),
    [{ modelId: 'alpha-v2', available: true }, { modelId: 'beta-v3', available: false }]);

  // The models the key gives access to are the only ones offered: nothing else is pre-registered.
  const gone = await registration(new URLSearchParams({ csrf, connectionId: connection.id, model: 'beta-v3' }));
  assert.equal(gone.status, 422, 'a model the last discovery no longer listed is not offered');
  assert.deepEqual(runtime.aiServices.models().map(({ id }) => id), after.models.map(({ id }) => id));
});
