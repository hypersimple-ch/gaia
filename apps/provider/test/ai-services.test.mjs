// The common registry of AI services and their named inference connections (ticket #209), exercised the way
// the recette asks for it: two synthetic services A and B, the connections A/clé 1, A/clé 2 and B/clé 1, no
// real key and no paid inference.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openInferenceControlPlane } from '../src/inference-control-plane.ts';

const keys = {
  a1: 'cle-de-test-A-1-0123456789',
  a2: 'cle-de-test-A-2-0123456789',
  b1: 'cle-de-test-B-1-0123456789',
};
const everyKey = Object.values(keys);

// A console state of its own, in a directory of its own, with the environment the registry reads.
async function consoleState(t, { origins = '' } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-ai-services-'));
  const env = {
    NODE_ENV: 'test',
    GAIA_PROVIDER_STATE_DIR: directory,
    GAIA_PROVIDER_STATE_KEY: '02'.repeat(32),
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

// A synthetic OpenAI-compatible service on this machine: it records what it is asked, and with which
// authorization, and answers an empty list of models.
async function syntheticService(t, { redirectTo } = {}) {
  const received = [];
  const server = createServer((request, response) => {
    received.push({ url: request.url, authorization: request.headers.authorization });
    request.resume();
    request.on('end', () => {
      if (redirectTo && request.url === '/v1/redirect') {
        response.writeHead(302, { Location: redirectTo });
        response.end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [] }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  return { origin: `http://127.0.0.1:${server.address().port}`, received };
}

test('an AI service is declared by its public HTTPS endpoint, which can never be changed afterwards', async (t) => {
  const { registry } = await consoleState(t);
  const service = registry.declareService(new URLSearchParams({ label: 'Service A', endpoint: 'https://service-a.example.test/v1' }));
  assert.match(service.id, /^[0-9a-f]{24}$/);
  assert.deepEqual({ label: service.label, endpoint: service.endpoint }, { label: 'Service A', endpoint: 'https://service-a.example.test/v1' });
  assert.deepEqual(registry.services().map(({ id, label, endpoint }) => ({ id, label, endpoint })),
    [{ id: service.id, label: 'Service A', endpoint: 'https://service-a.example.test/v1' }]);

  // The endpoint is immutable: no operation of the registry changes it.
  assert.throws(() => registry.changeEndpoint(service.id, 'https://autre.example.test/v1'), /immuable/);
  assert.throws(() => registry.changeEndpoint(service.id, 'https://service-a.example.test/v2'), /immuable/);
  assert.equal(registry.services()[0].endpoint, 'https://service-a.example.test/v1');

  for (const [endpoint, why] of [
    ['http://service-a.example.test/v1', 'un endpoint non HTTPS'],
    ['https://127.0.0.1/v1', 'une adresse de boucle'],
    ['https://localhost/v1', 'un nom de boucle'],
    ['https://service.localhost/v1', 'un nom de boucle'],
    ['https://10.1.2.3/v1', 'une adresse privée'],
    ['https://[::1]/v1', 'une adresse de boucle'],
    ['https://intranet/v1', 'un nom sans domaine'],
    ['https://service-a.example.test:8443/v1', 'un port non standard'],
    ['https://service-a.example.test/v1?cle=1', 'une chaîne de requête'],
    ['https://service-a.example.test/v1#fragment', 'un fragment'],
    ['https://operateur:secret@service-a.example.test/v1', 'des identifiants'],
    ['pas-une-adresse', 'un endpoint illisible'],
  ]) {
    assert.throws(() => registry.declareService(new URLSearchParams({ label: 'Refusé', endpoint })), /endpoint|adresse|Endpoint/, `${endpoint} : ${why}`);
  }
  assert.equal(registry.services().length, 1, 'no refused declaration is recorded');
  assert.throws(() => registry.declareService(new URLSearchParams({ label: '  ', endpoint: 'https://service-b.example.test/v1' })), /nom/);
});

test('a service holds several named inference connections, whose keys are write-only and encrypted at rest', async (t) => {
  const { directory, registry } = await consoleState(t);
  const written = captureLogs(t);
  const a = registry.declareService(new URLSearchParams({ label: 'Service A', endpoint: 'https://service-a.example.test/v1' }));
  const b = registry.declareService(new URLSearchParams({ label: 'Service B', endpoint: 'https://service-b.example.test/v1' }));

  const a1 = registry.registerConnection(a.id, new URLSearchParams({ label: 'clé 1', key: keys.a1 }));
  const a2 = registry.registerConnection(a.id, new URLSearchParams({ label: 'clé 2', key: keys.a2 }));
  const b1 = registry.registerConnection(b.id, new URLSearchParams({ label: 'clé 1', key: keys.b1 }));
  assert.equal(new Set([a1.id, a2.id, b1.id]).size, 3, 'each connection is its own');
  assert.deepEqual(registry.connections(a.id).map(({ label }) => label), ['clé 1', 'clé 2']);
  assert.deepEqual(registry.connections(b.id).map(({ label }) => label), ['clé 1']);

  // A name identifies one connection of a service; the same name on another service is another connection.
  assert.throws(() => registry.registerConnection(a.id, new URLSearchParams({ label: 'clé 1', key: keys.b1 })), /existe déjà/);
  assert.throws(() => registry.registerConnection(a.id, new URLSearchParams({ label: 'clé 3', key: 'trop-court' })), /clé/);
  assert.throws(() => registry.registerConnection('inconnu', new URLSearchParams({ label: 'clé 1', key: keys.a1 })), /introuvable|inconnu/);
  assert.equal(registry.connections(a.id).length, 2, 'a refused connection is not recorded');

  // No read gives a key back, whatever the shape of what is read.
  const reads = [registry.services(), registry.connections(a.id), registry.connections(b.id), a1, a2, b1];
  for (const read of reads) {
    const text = JSON.stringify(read);
    for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est renvoyée par une lecture`);
  }
  for (const connection of [a1, a2, b1]) assert.deepEqual(Object.keys(connection).sort(), ['createdAt', 'id', 'label', 'serviceId']);

  // At rest, the keys are encrypted: the state file holds none of them in clear.
  const state = await readFile(join(directory, 'ai-services.sqlite'));
  for (const key of everyKey) assert.ok(!state.includes(Buffer.from(key, 'utf8')), `la clé ${key} est écrite en clair`);
  assert.ok(state.includes(Buffer.from('Service A', 'utf8')), 'the registry itself is readable');

  // And nothing that runs writes a key to a log.
  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});

test('a key is only ever sent to the endpoint its service declares', { timeout: 15_000 }, async (t) => {
  const other = await syntheticService(t);
  const a = await syntheticService(t, { redirectTo: `${other.origin}/v1/models` });
  const { registry } = await consoleState(t, { origins: `${a.origin},${other.origin}` });
  const written = captureLogs(t);
  const serviceA = registry.declareService(new URLSearchParams({ label: 'Service A', endpoint: `${a.origin}/v1` }));
  const serviceB = registry.declareService(new URLSearchParams({ label: 'Service B', endpoint: `${other.origin}/v1` }));
  const a1 = registry.registerConnection(serviceA.id, new URLSearchParams({ label: 'clé 1', key: keys.a1 }));
  const b1 = registry.registerConnection(serviceB.id, new URLSearchParams({ label: 'clé 1', key: keys.b1 }));

  // Its own endpoint: the service is asked with the key of the connection, and only that key.
  const response = await registry.send(a1.id, `${a.origin}/v1/models`);
  assert.equal(response.status, 200);
  assert.deepEqual(a.received, [{ url: '/v1/models', authorization: `Bearer ${keys.a1}` }]);
  assert.equal(other.received.length, 0);

  // Another address, another service's endpoint, another path of the same origin: refused before anything
  // leaves the console, so no key is ever transmitted there.
  for (const target of [`${other.origin}/v1/models`, `${other.origin}/v1/models/`, `${a.origin}/models`, `${a.origin}/v10/models`, 'https://service-a.example.test/v1/models']) {
    await assert.rejects(() => registry.send(a1.id, target), /endpoint déclaré/, target);
  }
  assert.deepEqual(other.received, []);
  assert.equal(a.received.length, 1, 'no refused destination was asked');

  // A redirect is never followed: it would send the key to an address the service did not declare.
  await assert.rejects(() => registry.send(a1.id, `${a.origin}/v1/redirect`));
  assert.deepEqual(other.received, []);
  assert.equal(a.received.at(-1).url, '/v1/redirect');

  // Each connection keeps its own key.
  const b1Response = await registry.send(b1.id, `${other.origin}/v1/models`);
  assert.equal(b1Response.status, 200);
  assert.deepEqual(other.received, [{ url: '/v1/models', authorization: `Bearer ${keys.b1}` }]);
  await assert.rejects(() => registry.send('inconnue', `${a.origin}/v1/models`), /introuvable|inconnue/);

  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});
