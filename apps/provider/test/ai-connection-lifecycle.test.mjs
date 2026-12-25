// Key rotation and emergency disable of an inference connection in the supplier console (ticket #218):
// push to all concerned espaces with full acknowledgement required, and explicit partial state on failure.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as rotateConnection } from '../app/api/ai-services/connections/rotate/route.ts';
import { POST as disableConnection } from '../app/api/ai-services/connections/disable/route.ts';
import { initializeProvider } from '../lib/runtime.ts';

const initialKey = 'cle-de-test-B-1-0123456789';
const rotatedKey = 'cle-de-test-B-1-rotated-0123456789';

test('shared rotation and emergency disable require full ack and expose partial state on failure', { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-connection-lifecycle-'));
  const command = join(directory, 'inspect.mjs');
  const providerOrigin = 'http://127.0.0.1:3204';
  const provisionSecret = 'espace-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  let lastAuthHeader = '';
  const server = createServer((request, response) => {
    lastAuthHeader = request.headers.authorization ?? '';
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'flash-v4', owned_by: 'synthetique' }] }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;

  Object.assign(process.env, {
    NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '0b'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin,
  });
  await writeFile(command, `#!/usr/bin/env node
const answer = (slug) => console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(provisionSecret)} }));
if (process.argv[2] === 'inspect') answer(process.argv[3]);
else { let input = ''; process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => answer(JSON.parse(input).slug)); }
`, { mode: 0o700 });

  const held = { alpes: [], jura: [] };
  const instanceKeys = { alpes: '', jura: '' };
  const instanceDisabled = { alpes: false, jura: false };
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
    if (target === 'jura' && failJura) {
      return Response.json({ error: 'instance_unavailable' }, { status: 503 });
    }
    if (path === '/api/inference/routes') return Response.json({ routes: held[target] });
    const pushedRoute = /^\/api\/inference\/routes\/(.+)$/.exec(path);
    if (pushedRoute) {
      const applied = { id: pushedRoute[1], ...JSON.parse(options.body) };
      held[target] = [...held[target].filter((route) => route.id !== applied.id), applied];
      return Response.json(applied);
    }
    const disableMatch = /^\/api\/inference\/connections\/([^/]+)\/disable$/.exec(path);
    if (disableMatch) {
      instanceDisabled[target] = true;
      return Response.json({
        id: disableMatch[1], label: 'clé 1', endpoint: `${serviceOrigin}/v1`,
        disabledAt: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        aborted: target === 'alpes' ? 1 : 0,
      });
    }
    const connMatch = /^\/api\/inference\/connections\/([^/]+)$/.exec(path);
    if (connMatch) {
      const body = JSON.parse(options.body);
      instanceKeys[target] = body.key;
      return Response.json({ id: connMatch[1], label: body.label, endpoint: body.endpoint });
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  for (const [slug, name] of [['alpes', 'Atelier des Alpes'], ['jura', 'Bureau du Jura']]) {
    runtime.workspaces.create(new URLSearchParams({ slug, name, color: '#315c49', email: 'admin@example.test' }));
  }
  for (let n = 0; n < 200 && runtime.workspaces.list().filter((space) => space.status === 'ready').length < 2; n++) await delay(30);
  assert.equal(runtime.workspaces.list().filter((space) => space.status === 'ready').length, 2);

  const serviceB = runtime.inference.declareService(new URLSearchParams({ label: 'B', endpoint: `${serviceOrigin}/v1` }));
  const connB1 = runtime.inference.registerConnection(serviceB.id, new URLSearchParams({ label: 'clé 1', key: initialKey }));
  await runtime.inference.discoverModels(connB1.id);
  const flash = runtime.inference.registerModel(connB1.id, new URLSearchParams({ model: 'flash-v4' }));

  // Assign B/clé 1 (flash-v4) to both Alpes and Jura through the control plane.
  for (const slug of ['alpes', 'jura']) {
    const outcome = await runtime.inference.assignModel(slug, new URLSearchParams({
      model: flash.id, usage: 'chat', name: 'Flash',
      inputCreditsPerMillion: '100', outputCreditsPerMillion: '200',
    }), 'op@example.test');
    assert.equal(outcome.status, 'created');
  }
  assert.deepEqual(runtime.inference.spacesUsing({ connectionId: connB1.id }).map((s) => s.slug), ['alpes', 'jura']);
  assert.equal(runtime.inference.inferenceAssignments().filter((a) => a.connectionId === connB1.id).length, 2);

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (handler, path, body) => handler(new Request(`${providerOrigin}${path}`, {
    method: 'POST', headers: { cookie, origin: providerOrigin }, body: new URLSearchParams({ csrf, ...body }),
  }));

  // 1. Rotate with Jura failing: partial state (502, confirmed: false), Alpes has new key, Jura still has old key.
  failJura = true;
  const partialRotate = await submit(rotateConnection, '/api/ai-services/connections/rotate', { connectionId: connB1.id, key: rotatedKey });
  assert.equal(partialRotate.status, 502);
  const partialRotateBody = await partialRotate.json();
  assert.equal(partialRotateBody.confirmed, false);
  assert.equal(partialRotateBody.results.find((r) => r.slug === 'alpes')?.status, 'acknowledged');
  assert.equal(partialRotateBody.results.find((r) => r.slug === 'jura')?.status, 'failed');
  assert.equal(JSON.stringify(partialRotateBody).includes(rotatedKey), false, 'key is never returned');
  assert.equal(instanceKeys.alpes, rotatedKey);
  assert.equal(instanceKeys.jura, initialKey);
  await runtime.inference.discoverModels(connB1.id);
  assert.equal(lastAuthHeader, `Bearer ${initialKey}`, 'stored key remains unchanged on 502');

  // 2. Retry rotation once Jura recovers: full ack (200, confirmed: true).
  failJura = false;
  const fullRotate = await submit(rotateConnection, '/api/ai-services/connections/rotate', { connectionId: connB1.id, key: rotatedKey });
  assert.equal(fullRotate.status, 200);
  const fullRotateBody = await fullRotate.json();
  assert.equal(fullRotateBody.confirmed, true);
  assert.equal(fullRotateBody.results.every((r) => r.status === 'acknowledged'), true);
  assert.equal(instanceKeys.jura, rotatedKey);
  await runtime.inference.discoverModels(connB1.id);
  assert.equal(lastAuthHeader, `Bearer ${rotatedKey}`, 'stored key updates only after full ack');

  // 3. Emergency disable with Jura failing: partial state (502, confirmed: false).
  failJura = true;
  const partialDisable = await submit(disableConnection, '/api/ai-services/connections/disable', { connectionId: connB1.id });
  assert.equal(partialDisable.status, 502);
  const partialDisableBody = await partialDisable.json();
  assert.equal(partialDisableBody.confirmed, false);
  assert.equal(partialDisableBody.results.find((r) => r.slug === 'alpes')?.status, 'acknowledged');
  assert.equal(partialDisableBody.results.find((r) => r.slug === 'alpes')?.aborted, 1);
  assert.equal(partialDisableBody.results.find((r) => r.slug === 'jura')?.status, 'failed');
  assert.equal(instanceDisabled.alpes, true);
  assert.equal(instanceDisabled.jura, false);
  assert.equal(partialDisableBody.connection.disabledAt, undefined, '502 response does not mark connection disabled');
  assert.equal(runtime.inference.connection(connB1.id).disabledAt, undefined, 'disabledAt remains unset on 502');
  await assert.doesNotReject(() => runtime.inference.discoverModels(connB1.id));

  // 4. Retry emergency disable once Jura recovers: full ack (200, confirmed: true), connection marked disabled.
  failJura = false;
  const fullDisable = await submit(disableConnection, '/api/ai-services/connections/disable', { connectionId: connB1.id });
  assert.equal(fullDisable.status, 200);
  const fullDisableBody = await fullDisable.json();
  assert.equal(fullDisableBody.confirmed, true);
  assert.ok(fullDisableBody.connection.disabledAt);
  assert.equal(instanceDisabled.jura, true);
  assert.ok(runtime.inference.connection(connB1.id).disabledAt, 'disabledAt is set after full ack');

  // Disabled connection refuses outbound discovery/send from the console too.
  await assert.rejects(() => runtime.inference.send(connB1.id, '/models'), /désactivée/);
});
