// The tenant instance stores the inference connections pushed by the supplier console (ticket #211):
// connection id, label, immutable endpoint and a write-only key encrypted at rest with a secret of this
// instance. No read ever gives a key back, and nothing that runs writes one to a log.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { migrate } from '../dist/migrate.js';

const secret = 'regression-only-auth-secret-shared-deliberately';
const provisionSecret = 'regression-only-provision-secret';
const authorization = `Bearer ${provisionSecret}`;
const path = '/api/inference/connections';
const keys = {
  a1: 'cle-de-test-A-1-0123456789',
  a2: 'cle-de-test-A-2-0123456789',
  b1: 'cle-de-test-B-1-0123456789',
};
const everyKey = Object.values(keys);

async function tenant(t, origin) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a disposable PostgreSQL server/role with CREATEDB');
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_test_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const db = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.href }) }) });
  t.after(async () => {
    await db.destroy();
    await admin.query(`DROP DATABASE ${name}`);
    await admin.end();
  });
  await migrate(db, origin, secret);
  const app = tenantApp(db, origin, secret, provisionSecret);
  const request = (target, { method = 'GET', headers = {}, body } = {}) => app.request(`${origin}${target}`, {
    method,
    headers: { ...headers, ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.equal((await request('/api/provision', { method: 'POST', headers: { authorization }, body: {
    name: 'Alpine', color: '#315c49', email: 'ada@example.test',
  } })).status, 200);
  return { db, request };
}

// Everything this process writes out while a test runs, to prove no key reaches a log.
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
  const server = createServer((incoming, outgoing) => {
    received.push({ url: incoming.url, authorization: incoming.headers.authorization });
    incoming.resume();
    incoming.on('end', () => {
      if (redirectTo && incoming.url === '/v1/redirect') {
        outgoing.writeHead(302, { Location: redirectTo });
        return outgoing.end();
      }
      outgoing.writeHead(200, { 'content-type': 'application/json' });
      outgoing.end(JSON.stringify({ object: 'list', data: [] }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, received };
}

test('a pushed connection is stored with its key encrypted at rest, write-only, and its endpoint never changes', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { db, request } = await tenant(t, 'https://alpine.test');
  const written = captureLogs(t);
  const id = 'a1b2c3d4e5f60718293a4b5c';
  const push = (target, body, headers = { authorization }) => request(`${path}/${target}`, { method: 'PUT', headers, body });

  // Only the authenticated admin channel pushes a connection.
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await push(id, { label: 'clé 1', endpoint: 'https://service-a.example.test/v1', key: keys.a1 }, {})).status, 401);
  assert.deepEqual(await (await request(path, { headers: { authorization } })).json(), { connections: [] });

  // What is pushed is validated before anything is stored.
  for (const [body, why] of [
    [{ label: '', endpoint: 'https://service-a.example.test/v1', key: keys.a1 }, 'un nom vide'],
    [{ label: 'clé 1', endpoint: 'http://service-a.example.test/v1', key: keys.a1 }, 'un endpoint non HTTPS'],
    [{ label: 'clé 1', endpoint: 'https://127.0.0.1/v1', key: keys.a1 }, 'une adresse de boucle'],
    [{ label: 'clé 1', endpoint: 'https://service-a.example.test:8443/v1', key: keys.a1 }, 'un port non standard'],
    [{ label: 'clé 1', endpoint: 'https://service-a.example.test/v1?cle=1', key: keys.a1 }, 'une chaîne de requête'],
    [{ label: 'clé 1', endpoint: 'https://operateur:secret@service-a.example.test/v1', key: keys.a1 }, 'des identifiants'],
    [{ label: 'clé 1', endpoint: 'https://service-a.example.test/v1', key: 'trop-court' }, 'une clé trop courte'],
    [{ label: 'clé 1', endpoint: 'https://service-a.example.test/v1', key: keys.a1, endpoint2: 'x' }, 'un champ inconnu'],
  ]) {
    assert.equal((await push(id, body)).status, 400, why);
  }
  assert.deepEqual(await (await request(path, { headers: { authorization } })).json(), { connections: [] }, 'a refused push is not stored');

  const stored = await push(id, { label: 'clé 1', endpoint: 'https://service-a.example.test/v1', key: keys.a1 });
  assert.equal(stored.status, 200);
  const connection = await stored.json();
  assert.deepEqual(Object.keys(connection).sort(), ['createdAt', 'endpoint', 'id', 'label', 'updatedAt']);
  assert.equal(connection.id, id);
  assert.equal(connection.label, 'clé 1');
  assert.equal(connection.endpoint, 'https://service-a.example.test/v1');

  // The endpoint of a connection id is immutable: another address for the same id is refused, and the
  // stored endpoint is unchanged.
  const moved = await push(id, { label: 'clé 1', endpoint: 'https://service-b.example.test/v1', key: keys.a1 });
  assert.equal(moved.status, 409);
  assert.deepEqual(await moved.json(), { error: 'endpoint_immutable' });
  assert.equal((await (await request(`${path}/${id}`, { headers: { authorization } })).json()).endpoint, 'https://service-a.example.test/v1');

  // The same id with the same endpoint may receive a new key and label (rotation, ticket #218).
  const rotated = await push(id, { label: 'clé 1 bis', endpoint: 'https://service-a.example.test/v1', key: keys.a2 });
  assert.equal(rotated.status, 200);
  const rotatedBody = await rotated.json();
  assert.equal(rotatedBody.label, 'clé 1 bis');
  assert.equal(rotatedBody.createdAt, connection.createdAt);

  // A second connection of the same service is its own connection.
  const other = 'b1c2d3e4f5a60718293a4b5d';
  assert.equal((await push(other, { label: 'clé 2', endpoint: 'https://service-a.example.test/v1', key: keys.b1 })).status, 200);
  const list = await (await request(path, { headers: { authorization } })).json();
  assert.deepEqual(list.connections.map(({ id: own, label }) => ({ id: own, label })), [
    { id, label: 'clé 1 bis' }, { id: other, label: 'clé 2' },
  ]);

  // No read gives a key back, whatever the shape of what is read.
  for (const read of [connection, rotatedBody, list, await (await request(`${path}/${id}`, { headers: { authorization } })).json()]) {
    const text = JSON.stringify(read);
    for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est renvoyée par une lecture`);
  }

  // At rest, the keys are encrypted: the table holds none of them in clear, and two pushes of the same key
  // never produce the same ciphertext.
  const rows = async id => {
    const result = await db.selectFrom('gaia_inference_connection').selectAll()
      .$if(id !== undefined, query => query.where('id', '=', id)).execute();
    return result.map(row => ({ id: row.id, label: row.label, endpoint: row.endpoint, secret: row.secret }));
  };
  assert.equal((await rows()).length, 2);
  for (const row of await rows()) {
    const blob = Buffer.from(row.secret);
    for (const key of everyKey) assert.ok(!blob.includes(Buffer.from(key, 'utf8')), `la clé ${key} est écrite en clair`);
  }
  const first = (await rows(id))[0].secret;
  const again = await push(id, { label: 'clé 1 bis', endpoint: 'https://service-a.example.test/v1', key: keys.a2 });
  assert.equal(again.status, 200);
  const second = (await rows(id))[0].secret;
  assert.ok(!Buffer.from(first).equals(Buffer.from(second)), 'a random nonce is used for every write');

  // And nothing that runs writes a key to a log.
  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});

test('a key is only ever sent to the declared endpoint of its connection', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { db, request } = await tenant(t, 'https://alpine.test');
  const written = captureLogs(t);
  const other = await syntheticService(t);
  const service = await syntheticService(t, { redirectTo: `${other.origin}/v1/models` });
  const previous = process.env.GAIA_INFERENCE_TEST_ORIGINS;
  process.env.GAIA_INFERENCE_TEST_ORIGINS = `${service.origin},${other.origin}`;
  t.after(() => { if (previous === undefined) delete process.env.GAIA_INFERENCE_TEST_ORIGINS; else process.env.GAIA_INFERENCE_TEST_ORIGINS = previous; });
  const connectionId = 'f1a2b3c4d5e60718293a4b61', routeId = 'route-de-test';
  assert.equal((await request(`${path}/${connectionId}`, { method: 'PUT', headers: { authorization }, body: { label: 'A/clé 1', endpoint: `${service.origin}/v1`, key: keys.a1 } })).status, 200);
  assert.equal((await request(`/api/inference/routes/${routeId}`, { method: 'PUT', headers: { authorization }, body: { connectionId, model: 'alpha-v2', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 } })).status, 200);
  const { inferenceStore, InferenceError } = await import('../dist/inference.js');
  const store = inferenceStore(db, secret);

  // Its own endpoint: the service is asked with the key of the connection, and only that key.
  const response = await store.send(routeId, `${service.origin}/v1/models`);
  assert.equal(response.status, 200);
  assert.deepEqual(service.received, [{ url: '/v1/models', authorization: `Bearer ${keys.a1}` }]);
  assert.equal(other.received.length, 0);

  // Another address, another path of the same origin: refused before anything leaves the instance, so no
  // key is ever transmitted there.
  for (const target of [`${other.origin}/v1/models`, `${service.origin}/models`, `${service.origin}/v10/models`, 'https://service-a.example.test/v1/models']) {
    await assert.rejects(() => store.send(routeId, target), error => error instanceof InferenceError && error.kind === 'destination_refused', target);
  }
  assert.deepEqual(other.received, []);
  assert.equal(service.received.length, 1, 'no refused destination was asked');

  // A redirect is never followed: it would send the key to an address the connection never declared.
  await assert.rejects(() => store.send(routeId, `${service.origin}/v1/redirect`));
  assert.deepEqual(other.received, []);
  assert.equal(service.received.at(-1).url, '/v1/redirect');

  // The model a service reports must be the exact model the route names: no suffix is stripped to make it fit.
  const { reportedModelIs } = await import('../dist/inference.js');
  assert.equal(reportedModelIs({ model: 'alpha-v2' }, 'alpha-v2'), true);
  assert.equal(reportedModelIs({ model: 'alpha-v2' }, 'alpha-v2-20261204'), false);
  assert.equal(reportedModelIs({ model: 'alpha-v2' }, 'alpha-v3'), false);
  assert.equal(reportedModelIs({ model: 'alpha-v2' }, undefined), false);

  // An unknown route resolves to nothing; a key of another instance cannot read this instance's keys.
  await assert.rejects(() => store.send('route-inconnue', `${service.origin}/v1/models`), error => error instanceof InferenceError && error.kind === 'not_found');
  const foreign = inferenceStore(db, 'un-autre-secret-de-l-instance-32-caracteres');
  await assert.rejects(() => foreign.send(routeId, `${service.origin}/v1/models`), error => error instanceof InferenceError && error.kind === 'key_unreadable');

  for (const text of written) for (const key of everyKey) assert.ok(!text.includes(key), `la clé ${key} est journalisée`);
});

test('a loopback endpoint is only accepted through the test-only seam, never in production', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { request } = await tenant(t, 'https://alpine.test');
  let id = 'c1d2e3f4a5b60718293a4b5e';
  const push = (endpoint, headers = { authorization }) => request(`${path}/${id}`, {
    method: 'PUT', headers, body: { label: 'Service local', endpoint, key: keys.a1 },
  });
  const previous = { nodeEnv: process.env.NODE_ENV, origins: process.env.GAIA_INFERENCE_TEST_ORIGINS };
  t.after(() => {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.origins === undefined) delete process.env.GAIA_INFERENCE_TEST_ORIGINS; else process.env.GAIA_INFERENCE_TEST_ORIGINS = previous.origins;
  });

  process.env.NODE_ENV = 'production';
  delete process.env.GAIA_INFERENCE_TEST_ORIGINS;
  assert.equal((await push('http://127.0.0.1:8080/v1')).status, 400, 'a loopback endpoint is refused in production');
  assert.equal((await push('https://service-a.example.test/v1')).status, 200);

  // The seam names the origins of synthetic services, and is read outside production only.
  process.env.GAIA_INFERENCE_TEST_ORIGINS = 'http://127.0.0.1:8080';
  assert.equal((await push('http://127.0.0.1:8080/v1')).status, 400, 'the seam is closed in production');

  id = 'd1e2f3a4b5c60718293a4b5f';
  process.env.NODE_ENV = 'test';
  const synthetic = await push('http://127.0.0.1:8080/v1/');
  assert.equal(synthetic.status, 200);
  assert.equal((await synthetic.json()).endpoint, 'http://127.0.0.1:8080/v1', 'the declared endpoint keeps its origin and base path');
  id = 'e1f2a3b4c5d60718293a4b60';
  assert.equal((await push('http://127.0.0.1:9090/v1')).status, 400, 'only the origins the seam names are allowed');
});
