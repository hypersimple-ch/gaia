// Protecting the espaces when the common registry moves (ticket #215): after a successful discovery that no
// longer lists a pre-registered model, the model is flagged, no new assignment may name it, and the existing
// assignments are neither replaced nor erased. The espaces concerned are shown for each connection and each
// pre-registered model, and deletion of a still-assigned model or connection is refused, listing them.
// Recette without a real key nor paid inference: synthetic services on this machine, fictitious instances.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { openInferenceControlPlane, parseAssignmentForm, resolveChoice } from '../src/inference-control-plane.ts';
import { initializeProvider } from '../lib/runtime.ts';

const key = 'cle-de-test-A-1-0123456789';

// A synthetic OpenAI-compatible service whose list of models can change between two discoveries.
async function syntheticService(t, models) {
  const state = { models };
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: state.models }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, state };
}

// A console state of its own, with the environment the registry reads.
async function consoleState(t, origins) {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-registry-guard-'));
  const env = {
    NODE_ENV: 'test', GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '09'.repeat(32),
    GAIA_AI_SERVICE_TEST_ORIGINS: origins,
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  t.after(async () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(directory, { recursive: true, force: true });
  });
  Object.assign(process.env, env);
  return { directory, registry: openInferenceControlPlane() };
}

test('a model that disappeared after a successful discovery refuses any new assignment and keeps the existing ones', { timeout: 20_000 }, async (t) => {
  const service = await syntheticService(t, [{ id: 'alpha-v2', owned_by: 'synthetique' }, { id: 'beta-v3', owned_by: 'synthetique' }]);
  const { registry } = await consoleState(t, service.origin);
  const declared = registry.declareService(new URLSearchParams({ label: 'A', endpoint: `${service.origin}/v1` }));
  const connection = registry.registerConnection(declared.id, new URLSearchParams({ label: 'clé 1', key }));
  await registry.discoverModels(connection.id);
  const alpha = registry.registerModel(connection.id, new URLSearchParams({ model: 'alpha-v2' }));
  const beta = registry.registerModel(connection.id, new URLSearchParams({ model: 'beta-v3' }));

  // An assignment already pushed to an espace names alpha-v2: it is stored, and stays.
  const stored = { id: 'route-alpha', connectionId: connection.id, model: 'alpha-v2', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 };
  const choice = (model) => parseAssignmentForm(new URLSearchParams({
    model: model.id, usage: 'chat', name: 'Nouveau', inputCreditsPerMillion: '700', outputCreditsPerMillion: '2100',
  }));
  assert.equal(resolveChoice(registry, choice(alpha)).id, alpha.id);

  // The service no longer declares alpha-v2: a successful discovery flags it, and keeps it.
  service.state.models = [{ id: 'beta-v3', owned_by: 'synthetique' }];
  const refreshed = await registry.discoverModels(connection.id);
  assert.equal(refreshed.failure, null);
  const flagged = registry.models(connection.id).find((model) => model.id === alpha.id);
  assert.equal(flagged.available, false);
  assert.equal(flagged.missingSince, refreshed.refreshedAt);

  // No new assignment may name the disappeared model; a model still declared is a valid choice.
  assert.throws(() => resolveChoice(registry, choice(alpha)), (error) => {
    assert.equal(error.field, 'model');
    assert.match(error.message, /disparu/);
    return true;
  });
  assert.equal(resolveChoice(registry, choice(beta)).id, beta.id);

  // The existing assignment is neither replaced nor erased: it keeps its stored identity, shown as disappeared.
  const { assignmentView } = await import('../src/inference-control-plane.ts');
  const view = assignmentView(registry, stored);
  assert.deepEqual({ ...view }, {
    ...stored, modelId: 'alpha-v2', modelRegistryId: alpha.id, serviceId: declared.id, serviceLabel: 'A',
    connectionName: 'clé 1', connectionLabel: 'A/clé 1', available: false,
    capabilities: [], contextWindow: null, maxOutputTokens: null, priceLabel: 'non communiqué',
  });
  const storedWithLimits = { ...stored, model: 'deleted-v1', contextWindow: 128_000, maxOutputTokens: 4_096 };
  const fallbackView = assignmentView(registry, storedWithLimits);
  assert.equal(fallbackView.contextWindow, 128_000);
  assert.equal(fallbackView.maxOutputTokens, 4_096);
});
