// Deleting a pre-registered model or an inference connection of the common registry (ticket #215), through
// the routes the console serves: a model or connection still assigned in at least one espace is refused
// (HTTP 409, the espaces concerned named); once no space uses it, the deletion succeeds. Recette without a
// real key nor paid inference: synthetic service, fictitious instances.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as deleteModel } from '../app/api/ai-models/delete/route.ts';
import { POST as deleteConnection } from '../app/api/ai-services/connections/delete/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

test('a still-assigned model or connection refuses deletion, naming the espaces; an unused one is deleted', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-registry-delete-'));
  const command = join(directory, 'inspect.mjs');
  const providerOrigin = 'http://127.0.0.1:3202';
  const provisionSecret = 'espace-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  // A synthetic service: alpha-v2 and beta-v3 for the key.
  let served = [{ id: 'alpha-v2', owned_by: 'synthetique' }, { id: 'beta-v3', owned_by: 'synthetique' }];
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: served }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;

  Object.assign(process.env, { NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '0a'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin });
  await writeFile(command, `#!/usr/bin/env node
const answer = (slug) => console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(provisionSecret)} }));
if (process.argv[2] === 'inspect') answer(process.argv[3]);
else { let input = ''; process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => answer(JSON.parse(input).slug)); }
`, { mode: 0o700 });

  // Two fictitious instances, each holding the assignments it was pushed; a read answers what it holds.
  const held = { alpes: [], jura: [] };
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = ['alpes', 'jura'].find((slug) => String(url).startsWith(`https://${slug}.localhost`));
    if (!target) return realFetch(url, options);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    const origin = `https://${target}.localhost`;
    const path = String(url).slice(origin.length);
    if (path === '/api/provision') return Response.json({ invitationUrl: `${origin}/invitation#token=fiction-token-0123456789`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (path === '/api/inference/routes') return Response.json({ routes: held[target] });
    const pushed = /^\/api\/inference\/routes\/(.+)$/.exec(path);
    if (pushed) {
      const applied = { id: pushed[1], ...JSON.parse(options.body) };
      held[target] = [...held[target].filter((route) => route.id !== applied.id), applied];
      return Response.json(applied);
    }
    if (path.startsWith('/api/inference/connections/')) {
      const body = JSON.parse(options.body);
      return Response.json({ id: path.split('/').pop(), label: body.label, endpoint: body.endpoint });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  for (const [slug, name] of [['alpes', 'Atelier des Alpes'], ['jura', 'Bureau du Jura']]) {
    runtime.workspaces.create(new URLSearchParams({ slug, name, logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  }
  for (let n = 0; n < 200 && runtime.workspaces.list().filter((space) => space.status === 'ready').length < 2; n++) await delay(30);
  assert.equal(runtime.workspaces.list().filter((space) => space.status === 'ready').length, 2);

  const service = runtime.aiServices.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const connection = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 1', key }));
  const spare = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 2', key }));
  await runtime.aiServices.discoverModels(connection.id);
  const alpha = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'alpha-v2' }));
  const beta = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'beta-v3' }));

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (handler, path, body) => handler(new Request(`${providerOrigin}${path}`, {
    method: 'POST', headers: { cookie, origin: providerOrigin }, body: new URLSearchParams({ csrf, ...body }),
  }));
  const modelDeletion = (model) => submit(deleteModel, '/api/ai-models/delete', { modelId: model.id });
  const connectionDeletion = (own) => submit(deleteConnection, '/api/ai-services/connections/delete', { connectionId: own.id });

  // alpha-v2 is assigned in both espaces, beta-v3 nowhere.
  for (const slug of ['alpes', 'jura']) {
    await runtime.workspaces.pushInferenceConnection(slug, runtime.aiServices.connectionPush(connection.id));
    await runtime.workspaces.pushInferenceRoute(slug, `route-alpha-${slug}`, { connectionId: connection.id, model: 'alpha-v2', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  }

  // Nobody but the supplier, with a valid form, deletes anything.
  const anonymous = await deleteModel(new Request(`${providerOrigin}/api/ai-models/delete`, {
    method: 'POST', headers: { origin: providerOrigin }, body: new URLSearchParams({ csrf, modelId: alpha.id }),
  }));
  assert.equal(anonymous.status, 401);

  // The still-assigned model refuses deletion, naming both espaces concerned.
  const refusedModel = await modelDeletion(alpha);
  assert.equal(refusedModel.status, 409);
  const modelRefusal = await refusedModel.json();
  assert.match(modelRefusal.error, /affecté/);
  assert.deepEqual(modelRefusal.spaces, [{ slug: 'alpes', name: 'Atelier des Alpes' }, { slug: 'jura', name: 'Bureau du Jura' }]);
  assert.ok(runtime.aiServices.models().some((model) => model.id === alpha.id), 'the model is kept');

  // Its connection refuses deletion too, naming the same espaces.
  const refusedConnection = await connectionDeletion(connection);
  assert.equal(refusedConnection.status, 409);
  const connectionRefusal = await refusedConnection.json();
  assert.deepEqual(connectionRefusal.spaces, [{ slug: 'alpes', name: 'Atelier des Alpes' }, { slug: 'jura', name: 'Bureau du Jura' }]);
  assert.ok(runtime.aiServices.connections(service.id).some((own) => own.id === connection.id), 'the connection is kept');

  // The model the service no longer declares is still assigned: disappearance never lifts the refusal.
  served = [{ id: 'beta-v3', owned_by: 'synthetique' }];
  await runtime.aiServices.discoverModels(connection.id);
  assert.equal(runtime.aiServices.models().find((model) => model.id === alpha.id).available, false);
  assert.equal((await modelDeletion(alpha)).status, 409);

  // An unused model is deleted; an unused connection too, and nothing else moves.
  const deletedModel = await modelDeletion(beta);
  assert.equal(deletedModel.status, 204);
  assert.ok(!runtime.aiServices.models().some((model) => model.id === beta.id));
  const deletedConnection = await connectionDeletion(spare);
  assert.equal(deletedConnection.status, 204);
  assert.deepEqual(runtime.aiServices.connections(service.id).map((own) => own.id), [connection.id]);

  // Once no space uses the model any more, its deletion succeeds; then its connection's.
  held.alpes = [];
  held.jura = [];
  await runtime.workspaces.readInferenceRoutes('alpes');
  await runtime.workspaces.readInferenceRoutes('jura');
  assert.equal((await modelDeletion(alpha)).status, 204);
  assert.deepEqual(runtime.aiServices.models(), []);
  assert.equal((await connectionDeletion(connection)).status, 204);
  assert.deepEqual(runtime.aiServices.connections(service.id), []);

  // An unknown id is refused, nothing invented.
  assert.equal((await modelDeletion({ id: 'inconnue' })).status, 422);
  assert.equal((await connectionDeletion({ id: 'inconnue' })).status, 422);
});
