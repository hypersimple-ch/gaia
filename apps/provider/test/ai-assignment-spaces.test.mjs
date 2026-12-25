// The espaces concerned by each inference connection and each pre-registered model (ticket #215): the
// console tracks the assignments it pushes and reads across spaces through the Inference Control Plane's
// mirror, using an in-memory TenantInferencePort adapter.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createInMemoryTenantInferencePort, openInferenceControlPlane } from '../src/inference-control-plane.ts';

const assignment = (id, connectionId, model, name) => ({
  id, connectionId, model, usage: 'chat', name, inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500,
});

test('the spaces concerned by a connection or a model follow the assignments pushed and read across spaces', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-assignment-spaces-'));
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'memo-v1', owned_by: 'synthetique' }] }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;
  const previous = { NODE_ENV: process.env.NODE_ENV, GAIA_AI_SERVICE_TEST_ORIGINS: process.env.GAIA_AI_SERVICE_TEST_ORIGINS };
  process.env.NODE_ENV = 'test';
  process.env.GAIA_AI_SERVICE_TEST_ORIGINS = serviceOrigin;
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });
    await rm(directory, { recursive: true, force: true });
  });

  const tenant = createInMemoryTenantInferencePort({
    alpes: { name: 'Atelier des Alpes', routes: [assignment('route-good', 'conn-a1', 'beta-v3', 'Good')] },
    jura: { name: 'Bureau du Jura', routes: [assignment('route-fast', 'conn-b1', 'flash-v4', 'Fast'), assignment('route-alpha', 'conn-a1', 'alpha-v2', 'Alpha')] },
  });
  const controlPlane = openInferenceControlPlane({ tenant, directory, stateKeyHex: '08'.repeat(32) });

  // Nothing is tracked before any push or read: no space is concerned yet.
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1' }), []);

  // Reading the assignments of each space records what it holds.
  await controlPlane.readRoutes('alpes');
  await controlPlane.readRoutes('jura');
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1' }), [
    { slug: 'alpes', name: 'Atelier des Alpes' }, { slug: 'jura', name: 'Bureau du Jura' },
  ]);
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1', model: 'alpha-v2' }), [{ slug: 'jura', name: 'Bureau du Jura' }]);
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1', model: 'beta-v3' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-b1' }), [{ slug: 'jura', name: 'Bureau du Jura' }]);
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a2' }), []);

  // A push through assignModel is tracked at once, without a read.
  const service = controlPlane.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const connA2 = controlPlane.registerConnection(service.id, new URLSearchParams({ label: 'clé 2', key: 'cle-de-test-A-2-0123456789' }));
  await controlPlane.discoverModels(connA2.id);
  const memo = controlPlane.registerModel(connA2.id, new URLSearchParams({ model: 'memo-v1' }));
  const pushed = await controlPlane.assignModel('alpes', new URLSearchParams({
    model: memo.id, usage: 'chat', name: 'Memo', inputCreditsPerMillion: '100', outputCreditsPerMillion: '200',
  }), 'op@example.test');
  assert.equal(pushed.status, 'created');
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: connA2.id, model: 'memo-v1' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);

  // A read reconciles the mirror with the instance: an assignment the instance no longer holds frees its
  // model and connection for the spaces that only used it there.
  tenant.routes.set('jura', tenant.routes.get('jura').filter((route) => route.id !== 'route-alpha'));
  await controlPlane.readRoutes('jura');
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1', model: 'alpha-v2' }), []);
  assert.deepEqual(controlPlane.spacesUsing({ connectionId: 'conn-a1' }), [{ slug: 'alpes', name: 'Atelier des Alpes' }]);

  // The whole tracked state, as the registry screens show it.
  const all = controlPlane.inferenceAssignments();
  assert.equal(all.length, 3);
  assert.deepEqual(all.find((entry) => entry.slug === 'alpes' && entry.model === 'beta-v3'), {
    slug: 'alpes', name: 'Atelier des Alpes', connectionId: 'conn-a1', model: 'beta-v3', usage: 'chat',
  });
  assert.deepEqual(all.find((entry) => entry.slug === 'alpes' && entry.model === 'memo-v1'), {
    slug: 'alpes', name: 'Atelier des Alpes', connectionId: connA2.id, model: 'memo-v1', usage: 'chat',
  });
  assert.deepEqual(all.find((entry) => entry.slug === 'jura' && entry.model === 'flash-v4'), {
    slug: 'jura', name: 'Bureau du Jura', connectionId: 'conn-b1', model: 'flash-v4', usage: 'chat',
  });
});
