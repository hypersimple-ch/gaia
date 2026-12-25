// The discovery of the models a connection's key gives access to, and their pre-registration in the common
// registry (ticket #210), exercised the way the recette asks for it: two synthetic services A and B, the
// connections A/clé 1, A/clé 2 and B/clé 1, no real key and no paid inference.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openInferenceControlPlane, publishedPriceLabel } from '../src/inference-control-plane.ts';

const keys = {
  a1: 'cle-de-test-A-1-0123456789',
  a2: 'cle-de-test-A-2-0123456789',
  b1: 'cle-de-test-B-1-0123456789',
};
const everyKey = Object.values(keys);

// A console state of its own, in a directory of its own, with the environment the registry reads.
async function consoleState(t, { origins = '' } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-ai-models-'));
  const env = {
    NODE_ENV: 'test',
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '04'.repeat(32),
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

// Everything the console writes out while a test runs, to prove no key reaches a log.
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

// A model as a service publishes it.
const published = (id, extra = {}) => ({ id, object: 'model', owned_by: 'synthetique', ...extra });

// A synthetic OpenAI-compatible service on this machine: it records what it is asked, and with which
// authorization. For a key, it answers the models `lists[authorization]` holds; `broken` makes it answer a
// failure for every key, and `payload` makes it answer something else than a list of models.
async function syntheticService(t, { lists = {} } = {}) {
  const received = [];
  let broken;
  let payload;
  const server = createServer((request, response) => {
    received.push({ method: request.method, url: request.url, authorization: request.headers.authorization, body: '' });
    request.resume();
    request.on('data', (chunk) => { received.at(-1).body += chunk; });
    request.on('end', () => {
      if (broken) {
        response.writeHead(broken.status ?? 503, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message: broken.message ?? 'indisponible' } }));
        return;
      }
      const models = lists[request.headers.authorization] ?? [];
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(payload ?? { object: 'list', data: models }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return {
    origin: `http://127.0.0.1:${server.address().port}`, received, lists,
    set broken(value) { broken = value; },
    set payload(value) { payload = value; },
  };
}

// The three connections of the recette, on two synthetic services.
async function recette(t, { a, b }) {
  const { registry } = await consoleState(t, { origins: `${a.origin},${b.origin}` });
  const serviceA = registry.declareService(new URLSearchParams({ label: 'Service A', endpoint: `${a.origin}/v1` }));
  const serviceB = registry.declareService(new URLSearchParams({ label: 'Service B', endpoint: `${b.origin}/v1` }));
  return {
    registry,
    a1: registry.registerConnection(serviceA.id, new URLSearchParams({ label: 'clé 1', key: keys.a1 })),
    a2: registry.registerConnection(serviceA.id, new URLSearchParams({ label: 'clé 2', key: keys.a2 })),
    b1: registry.registerConnection(serviceB.id, new URLSearchParams({ label: 'clé 1', key: keys.b1 })),
  };
}

test('a connection discovers the models its service declares for its key, without any generation', { timeout: 15_000 }, async (t) => {
  const a = await syntheticService(t, {
    lists: {
      [`Bearer ${keys.a1}`]: [published('alpha-v2'), published('beta-v3')],
      [`Bearer ${keys.a2}`]: [published('memo-v1')],
    },
  });
  const b = await syntheticService(t, { lists: { [`Bearer ${keys.b1}`]: [published('flash-v4')] } });
  const { registry, a1, a2, b1 } = await recette(t, { a, b });
  const written = captureLogs(t);

  // Nothing is known of a connection before it is asked.
  assert.deepEqual(registry.discovery(a1.id), { connectionId: a1.id, refreshedAt: null, failedAt: null, failure: null, models: [] });

  const discovered = await registry.discoverModels(a1.id);
  assert.deepEqual(discovered.models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.deepEqual(discovered.models.map(({ priceLabel }) => priceLabel), ['non communiqué', 'non communiqué']);
  assert.ok(Date.parse(discovered.refreshedAt) > 0);
  // Only the list of models is asked, with the key of this connection, and nothing else: no generation.
  assert.deepEqual(a.received, [{ method: 'GET', url: '/v1/models', authorization: `Bearer ${keys.a1}`, body: '' }]);

  // Each key sees its own models: another connection of the same service is another discovery.
  assert.deepEqual((await registry.discoverModels(a2.id)).models.map(({ id }) => id), ['memo-v1']);
  assert.deepEqual((await registry.discoverModels(b1.id)).models.map(({ id }) => id), ['flash-v4']);
  assert.deepEqual(a.received.map(({ authorization }) => authorization), [`Bearer ${keys.a1}`, `Bearer ${keys.a2}`]);
  assert.deepEqual(b.received.map(({ authorization }) => authorization), [`Bearer ${keys.b1}`]);

  // What a discovery found is kept, and read again without asking the service.
  assert.deepEqual(registry.discovery(a1.id).models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.equal(a.received.length, 2);
  assert.deepEqual(registry.discovery('inconnue').models, []);
  await assert.rejects(() => registry.discoverModels('inconnue'), /introuvable|inconnue/);

  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});

test('a list of models is read whole up to its cap, and a list beyond it is a failed discovery', { timeout: 15_000 }, async (t) => {
  const many = Array.from({ length: 2_000 }, (_, index) => published(`modele-${String(index).padStart(4, '0')}`, { description: 'x'.repeat(64) }));
  const a = await syntheticService(t, { lists: { [`Bearer ${keys.a1}`]: many } });
  const { registry } = await consoleState(t, { origins: a.origin });
  const service = registry.declareService(new URLSearchParams({ label: 'Service A', endpoint: `${a.origin}/v1` }));
  const a1 = registry.registerConnection(service.id, new URLSearchParams({ label: 'clé 1', key: keys.a1 }));

  // Real services answer lists far larger than any other answer they give: this one is well beyond 16 KiB.
  const discovered = await registry.discoverModels(a1.id);
  assert.equal(discovered.failure, null);
  assert.deepEqual(discovered.models.map(({ id }) => id), many.map(({ id }) => id));

  // Beyond the cap, the answer is not read: it is a failed discovery, which erases nothing.
  a.lists[`Bearer ${keys.a1}`] = Array.from({ length: 40_000 }, (_, index) => published(`grand-${index}`, { description: 'x'.repeat(64) }));
  const refused = await registry.discoverModels(a1.id);
  assert.match(refused.failure, /trop grande/);
  assert.deepEqual(refused.models.map(({ id }) => id), many.map(({ id }) => id));
});

test('only the models discovered for a connection can be pre-registered, each with the metadata its service publishes', { timeout: 15_000 }, async (t) => {
  const a = await syntheticService(t, {
    lists: {
      [`Bearer ${keys.a1}`]: [
        published('alpha-v2', {
          capabilities: { chat: true, tools: true, vision: false },
          context_window: 262_144,
          max_output_tokens: 8_192,
          pricing: { currency: 'chf', unit: 'per_million_tokens', input: '1.50', output: 6 },
        }),
        // No price published for this one.
        published('beta-v3', { capabilities: ['chat'], context_length: 131_072 }),
        // A price without a currency or a unit is not a published price: nothing is guessed.
        published('gamma-v1', { pricing: { input: '0.000002', output: '0.000004' } }),
      ],
      [`Bearer ${keys.a2}`]: [published('memo-v1')],
    },
  });
  const b = await syntheticService(t, { lists: { [`Bearer ${keys.b1}`]: [published('flash-v4')] } });
  const { registry, a1, a2, b1 } = await recette(t, { a, b });
  const written = captureLogs(t);

  // A model can only be pre-registered among those this connection's key discovered: a free identifier is
  // refused, whoever gives it.
  for (const connection of [a1, a2, b1]) await registry.discoverModels(connection.id);
  assert.throws(() => registry.registerModel(a1.id, new URLSearchParams({ model: 'gamma-v9' })), /découvert/);
  assert.throws(() => registry.registerModel(a1.id, new URLSearchParams({ model: '' })), /découvert|modèle/);
  assert.throws(() => registry.registerModel(a1.id, new URLSearchParams({ model: 'alpha-v2 ', model2: 'alpha-v2' })), /découvert/);
  assert.throws(() => registry.registerModel(a2.id, new URLSearchParams({ model: 'alpha-v2' })), /découvert/);
  assert.throws(() => registry.registerModel('inconnue', new URLSearchParams({ model: 'alpha-v2' })), /introuvable|inconnue/);
  assert.deepEqual(registry.models(), [], 'no refused model is recorded');

  const alpha = registry.registerModel(a1.id, new URLSearchParams({ model: 'alpha-v2' }));
  const beta = registry.registerModel(a1.id, new URLSearchParams({ model: 'beta-v3' }));
  const memo = registry.registerModel(a2.id, new URLSearchParams({ model: 'memo-v1' }));
  const flash = registry.registerModel(b1.id, new URLSearchParams({ model: 'flash-v4' }));

  // The same model id through two connections would be two pre-registered models; two models through one
  // connection stay distinct. Here, four choices, each its own.
  assert.equal(new Set([alpha.id, beta.id, memo.id, flash.id]).size, 4);
  assert.deepEqual(registry.models().map(({ id }) => id), [alpha.id, beta.id, memo.id, flash.id]);
  assert.deepEqual(registry.models(a1.id).map(({ modelId }) => modelId), ['alpha-v2', 'beta-v3']);
  assert.deepEqual(registry.models(a2.id).map(({ modelId }) => modelId), ['memo-v1']);
  assert.deepEqual(registry.models(b1.id).map(({ modelId }) => modelId), ['flash-v4']);
  // A model is pre-registered once per connection.
  assert.throws(() => registry.registerModel(a1.id, new URLSearchParams({ model: 'alpha-v2' })), /déjà/);
  assert.equal(registry.models(a1.id).length, 2);

  // What the service publishes of a model is imported as it is published: nothing is guessed, nothing added.
  assert.deepEqual(
    { modelId: alpha.modelId, connectionId: alpha.connectionId, serviceId: alpha.serviceId, available: alpha.available, missingSince: alpha.missingSince,
      ownedBy: alpha.ownedBy, capabilities: alpha.capabilities, contextWindow: alpha.contextWindow, maxOutputTokens: alpha.maxOutputTokens, prices: alpha.prices },
    {
      modelId: 'alpha-v2', connectionId: a1.id, serviceId: a1.serviceId, available: true, missingSince: null,
      ownedBy: 'synthetique', capabilities: ['chat', 'tools'], contextWindow: 262_144, maxOutputTokens: 8_192,
      prices: [
        { direction: 'input', amount: '1.50', currency: 'CHF', unit: 'per_million_tokens' },
        { direction: 'output', amount: '6', currency: 'CHF', unit: 'per_million_tokens' },
      ],
    });
  assert.deepEqual({ contextWindow: beta.contextWindow, maxOutputTokens: beta.maxOutputTokens, capabilities: beta.capabilities, prices: beta.prices },
    { contextWindow: 131_072, maxOutputTokens: null, capabilities: ['chat'], prices: [] });
  assert.deepEqual({ ownedBy: memo.ownedBy, capabilities: memo.capabilities, contextWindow: memo.contextWindow, maxOutputTokens: memo.maxOutputTokens, prices: memo.prices },
    { ownedBy: 'synthetique', capabilities: [], contextWindow: null, maxOutputTokens: null, prices: [] });

  // A price that is missing is said so, in words; the common registry holds no Gaia credit scale.
  assert.deepEqual([alpha.priceLabel, beta.priceLabel, memo.priceLabel, flash.priceLabel],
    ['1.50 CHF par million de tokens (entrée) · 6 CHF par million de tokens (sortie)', 'non communiqué', 'non communiqué', 'non communiqué']);
  assert.equal(alpha.priceLabel, publishedPriceLabel(alpha.prices));
  assert.equal(beta.priceLabel, publishedPriceLabel([]));
  assert.deepEqual(registry.models().map(({ priceLabel }) => priceLabel), [alpha.priceLabel, beta.priceLabel, memo.priceLabel, flash.priceLabel]);
  for (const model of [alpha, beta, memo, flash]) {
    assert.deepEqual(Object.keys(model).sort(), ['available', 'capabilities', 'connectionId', 'contextWindow', 'createdAt', 'id',
      'maxOutputTokens', 'missingSince', 'modelId', 'ownedBy', 'priceLabel', 'prices', 'serviceId']);
    assert.ok(!/credit|tarif|gaia/i.test(JSON.stringify(model)), 'aucun barème en crédits Gaia dans le registre commun');
  }
  // A model whose price is incomplete is not a price: it stays « non communiqué ».
  const gamma = registry.registerModel(a1.id, new URLSearchParams({ model: 'gamma-v1' }));
  assert.deepEqual(gamma.prices, []);
  assert.equal(gamma.priceLabel, 'non communiqué');

  // The same model id through two connections is two pre-registered models: each connection is its own choice.
  const b2 = registry.registerConnection(b1.serviceId, new URLSearchParams({ label: 'clé 2', key: 'cle-de-test-B-2-0123456789' }));
  b.lists['Bearer cle-de-test-B-2-0123456789'] = [published('flash-v4')];
  await registry.discoverModels(b2.id);
  const otherFlash = registry.registerModel(b2.id, new URLSearchParams({ model: 'flash-v4' }));
  assert.notEqual(otherFlash.id, flash.id);
  assert.deepEqual([otherFlash.modelId, otherFlash.connectionId], ['flash-v4', b2.id]);
  assert.deepEqual(registry.models(b1.id).map(({ id }) => id), [flash.id]);
  assert.deepEqual(registry.models(b2.id).map(({ id }) => id), [otherFlash.id]);
  // Two models through the same connection stay distinct.
  assert.notEqual(alpha.id, beta.id);
  assert.deepEqual([alpha.connectionId, beta.connectionId], [a1.id, a1.id]);

  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});

test('a failed discovery erases nothing, and a model that disappeared is flagged after a successful refresh, never deleted', { timeout: 15_000 }, async (t) => {
  const a = await syntheticService(t, {
    lists: {
      [`Bearer ${keys.a1}`]: [published('alpha-v2'), published('beta-v3')],
      [`Bearer ${keys.a2}`]: [published('memo-v1')],
    },
  });
  const b = await syntheticService(t, { lists: { [`Bearer ${keys.b1}`]: [published('flash-v4')] } });
  const { registry, a1, a2, b1 } = await recette(t, { a, b });
  const written = captureLogs(t);

  for (const connection of [a1, a2, b1]) await registry.discoverModels(connection.id);
  const alpha = registry.registerModel(a1.id, new URLSearchParams({ model: 'alpha-v2' }));
  const beta = registry.registerModel(a1.id, new URLSearchParams({ model: 'beta-v3' }));
  const memo = registry.registerModel(a2.id, new URLSearchParams({ model: 'memo-v1' }));
  const flash = registry.registerModel(b1.id, new URLSearchParams({ model: 'flash-v4' }));
  const before = registry.models();
  const refreshedBefore = registry.discovery(a1.id).refreshedAt;

  // The service is down: nothing of what was discovered, nothing of what was pre-registered changes.
  a.broken = { status: 503, message: 'maintenance' };
  const failed = await registry.discoverModels(a1.id);
  assert.match(failed.failure, /503/);
  assert.ok(Date.parse(failed.failedAt) > 0);
  assert.deepEqual(failed.models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.equal(failed.refreshedAt, refreshedBefore);
  assert.deepEqual(registry.models(), before, 'a failed discovery erases no pre-registered model');

  // A service that answers something else than a list of models is a failed discovery too.
  a.broken = undefined;
  a.payload = { error: { message: 'pas une liste' } };
  const unreadable = await registry.discoverModels(a1.id);
  assert.match(unreadable.failure, /liste de modèles/);
  assert.deepEqual(unreadable.models.map(({ id }) => id), ['alpha-v2', 'beta-v3']);
  assert.equal(unreadable.refreshedAt, refreshedBefore);
  assert.deepEqual(registry.models(), before);
  a.payload = undefined;

  // After a successful refresh, a model the service no longer declares is flagged, and kept.
  a.lists[`Bearer ${keys.a1}`] = [published('alpha-v2')];
  const refreshed = await registry.discoverModels(a1.id);
  assert.equal(refreshed.failure, null);
  assert.equal(refreshed.failedAt, null);
  assert.deepEqual(refreshed.models.map(({ id }) => id), ['alpha-v2']);
  const after = registry.models();
  assert.equal(after.length, 4, 'a disappeared model is not deleted');
  const flagged = after.find((model) => model.id === beta.id);
  assert.equal(flagged.available, false);
  assert.ok(Date.parse(flagged.missingSince) > 0, 'the model is said missing since the refresh that no longer saw it');
  assert.equal(flagged.missingSince, refreshed.refreshedAt);
  // What was published of it stays, and the other connections are untouched.
  assert.deepEqual({ ...flagged, available: true, missingSince: null }, beta);
  assert.deepEqual(after.filter((model) => model.id !== beta.id), before.filter((model) => model.id !== beta.id));
  assert.deepEqual(registry.models(a1.id).map(({ modelId, available }) => ({ modelId, available })),
    [{ modelId: 'alpha-v2', available: true }, { modelId: 'beta-v3', available: false }]);

  // A model that comes back is available again, and no longer said missing.
  a.lists[`Bearer ${keys.a1}`] = [published('alpha-v2'), published('beta-v3')];
  await registry.discoverModels(a1.id);
  const back = registry.models(a1.id).find((model) => model.id === beta.id);
  assert.deepEqual({ available: back.available, missingSince: back.missingSince }, { available: true, missingSince: null });

  // The metadata a pre-registered model was registered with stays what it was published as at that time.
  a.lists[`Bearer ${keys.a1}`] = [published('alpha-v2', { context_window: 1_000_000, pricing: { currency: 'chf', unit: 'per_million_tokens', input: '9' } })];
  await registry.discoverModels(a1.id);
  assert.deepEqual(registry.models(a1.id).find((model) => model.id === alpha.id).prices, alpha.prices);

  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});
