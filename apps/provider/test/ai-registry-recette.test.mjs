// The recette of ticket #215 through the routes the console serves, without a real key nor paid inference:
// a model is removed from a synthetic service after a successful discovery; the console flags it, refuses a
// new assignment naming it, keeps the existing assignment, shows the espaces concerned for the connection
// and the model, and refuses to delete the still-assigned model and its connection.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as discover } from '../app/api/ai-models/discovery/route.ts';
import { POST as assign } from '../app/api/workspaces/[slug]/assignments/route.ts';
import { POST as deleteModel } from '../app/api/ai-models/delete/route.ts';
import { POST as deleteConnection } from '../app/api/ai-services/connections/delete/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

test('recette: a model removed from a synthetic service is flagged, refused for new assignments, kept where assigned, and undeletable with its connection', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-registry-recette-'));
  const command = join(directory, 'inspect.mjs');
  const providerOrigin = 'http://127.0.0.1:3203';
  const provisionSecret = 'espace-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  // The synthetic service A: alpha-v2 and beta-v3 through clé 1, until alpha-v2 is removed.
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
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '0b'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin });
  await writeFile(command, `#!/usr/bin/env node\nconst answer = (slug) => console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(provisionSecret)} }));\nif (process.argv[2] === 'inspect') answer(process.argv[3]);\nelse { let input = ''; process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => answer(JSON.parse(input).slug)); }\n`, { mode: 0o700 });

  // The instance of the espace Alpes: it holds the assignments it was pushed, and answers them on a read.
  let held = [];
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith('https://alpes.localhost')) return realFetch(url, options);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    const path = String(url).slice('https://alpes.localhost'.length);
    if (path === '/api/provision') return Response.json({ invitationUrl: 'https://alpes.localhost/invitation#token=fiction-token-0123456789', expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (path === '/api/inference/routes') return Response.json({ routes: held });
    const pushed = /^\/api\/inference\/routes\/(.+)$/.exec(path);
    if (pushed) {
      const applied = { id: pushed[1], ...JSON.parse(options.body) };
      held = [...held.filter((route) => route.id !== applied.id), applied];
      return Response.json(applied);
    }
    if (path.startsWith('/api/inference/connections/')) {
      const body = JSON.parse(options.body);
      return Response.json({ id: path.split('/').pop(), label: body.label, endpoint: body.endpoint });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug: 'alpes', name: 'Atelier des Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 200 && runtime.workspaces.list()[0]?.status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');

  const service = runtime.aiServices.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const connection = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 1', key }));
  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const post = (handler, path, params, body) => handler(new Request(`${providerOrigin}${path}`, {
    method: 'POST', headers: { cookie, origin: providerOrigin }, body: new URLSearchParams({ csrf, ...body }),
  }), params && Object.keys(params).length ? { params: Promise.resolve(params) } : undefined);

  // A first successful discovery, then alpha-v2 is pre-registered and assigned to the chat of Alpes.
  const first = await post(discover, '/api/ai-models/discovery', {}, { connectionId: connection.id });
  assert.equal(first.status, 200);
  const alpha = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'alpha-v2' }));
  const assigned = await post(assign, '/api/workspaces/alpes/assignments', { slug: 'alpes' },
    { model: alpha.id, usage: 'chat', name: 'Alpha', inputCreditsPerMillion: '500', outputCreditsPerMillion: '1500' });
  assert.equal(assigned.status, 201);
  assert.equal(held.length, 1);
  const before = held[0];

  // The service no longer declares alpha-v2: the successful refresh flags it, and keeps it.
  served = [{ id: 'beta-v3', owned_by: 'synthetique' }];
  const refreshed = await post(discover, '/api/ai-models/discovery', {}, { connectionId: connection.id });
  assert.equal(refreshed.status, 200);
  const { discovery, models } = await refreshed.json();
  assert.equal(discovery.failure, null);
  const flagged = models.find((model) => model.id === alpha.id);
  assert.equal(flagged.available, false);
  assert.equal(flagged.missingSince, discovery.refreshedAt);

  // A new assignment naming the disappeared model is refused, under its field; nothing is pushed.
  const refused = await post(assign, '/api/workspaces/alpes/assignments', { slug: 'alpes' },
    { model: alpha.id, usage: 'chat', name: 'Encore', inputCreditsPerMillion: '700', outputCreditsPerMillion: '2100' });
  assert.equal(refused.status, 400);
  const refusal = await refused.json();
  assert.equal(refusal.field, 'model');
  assert.match(refusal.error, /disparu/);
  assert.equal(held.length, 1);

  // The existing assignment is neither replaced nor erased: the instance still holds it, exactly as pushed.
  assert.deepEqual(held[0], before);
  const stored = await runtime.workspaces.readInferenceRoutes('alpes');
  assert.deepEqual(stored, [before]);

  // The espaces concerned are shown for the connection and for the model, from the pushed assignment.
  assert.deepEqual(runtime.workspaces.spacesUsing({ connectionId: connection.id }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);
  assert.deepEqual(runtime.workspaces.spacesUsing({ connectionId: connection.id, model: 'alpha-v2' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);

  // Deleting the still-assigned model, and its connection, is refused, naming the espace concerned.
  const modelDeletion = await post(deleteModel, '/api/ai-models/delete', null, { modelId: alpha.id });
  assert.equal(modelDeletion.status, 409);
  assert.deepEqual((await modelDeletion.json()).spaces, [{ slug: 'alpes', name: 'Atelier des Alpes' }]);
  const connectionDeletion = await post(deleteConnection, '/api/ai-services/connections/delete', null, { connectionId: connection.id });
  assert.equal(connectionDeletion.status, 409);
  assert.deepEqual((await connectionDeletion.json()).spaces, [{ slug: 'alpes', name: 'Atelier des Alpes' }]);
  assert.ok(runtime.aiServices.models().some((model) => model.id === alpha.id));
  assert.ok(runtime.aiServices.connections(service.id).some((own) => own.id === connection.id));
});
