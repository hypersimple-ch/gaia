// Assigning condensation du contexte and mémoire persistante (ticket #214) through the route the console
// serves: the same authenticated push as chat (connection with write-only key, then AI route), with the
// exact pre-registered model, a local name and two independent tariffs. A singleton usage keeps at most
// one active assignment: a second distinct assignment replaces the active slot; the instance's refusal of
// a second active route is surfaced. Memory is configuration only — no Hindsight, no inference call here.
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

const key = 'cle-de-test-A-2-0123456789';

test('the supplier assigns memo-v1 to memory and a model to condensation, one active slot each', { timeout: 20_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-singleton-command-'));
  const command = join(directory, 'fixture.mjs');
  const slug = 'alpes';
  const tenantOrigin = 'https://alpes.localhost';
  const providerOrigin = 'http://127.0.0.1:3201';
  const provisionSecret = 'alpes-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  // A synthetic service: it answers memo-v1 and condense-v1 for the key, so they can be pre-registered.
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'memo-v1', owned_by: 'synthetique' }, { id: 'condense-v1', owned_by: 'synthetique', context_window: 65_536, max_output_tokens: 4_096 }] }));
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

  // The instance stores routes and enforces the singleton constraint itself: a second active route for a
  // singleton usage under a different id is refused with 409. Reads answer what was stored.
  const realFetch = globalThis.fetch;
  const stored = new Map();
  const pushed = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).startsWith(tenantOrigin)) return realFetch(url, options);
    assert.equal(options.headers.authorization, `Bearer ${provisionSecret}`);
    if (url === `${tenantOrigin}/api/provision`) return Response.json({ invitationUrl: `${tenantOrigin}/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (url === `${tenantOrigin}/api/inference/routes` && !options.body) return Response.json({ routes: [...stored.values()] });
    const body = JSON.parse(options.body);
    pushed.push({ url, method: options.method, body });
    if (url.startsWith(`${tenantOrigin}/api/inference/connections/`)) {
      const id = url.split('/').pop();
      return Response.json({ id, label: body.label, endpoint: body.endpoint, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' });
    }
    if (url.startsWith(`${tenantOrigin}/api/inference/routes/`)) {
      const id = url.split('/').pop();
      const active = [...stored.values()].find(route => route.usage === body.usage && route.id !== id);
      if (active && ['condensation', 'memory'].includes(body.usage)) return Response.json({ error: 'usage_conflict' }, { status: 409 });
      for (const [routeId, route] of stored) if (route.usage === body.usage && ['condensation', 'memory'].includes(body.usage)) stored.delete(routeId);
      const applied = { id, ...body, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' };
      stored.set(id, applied);
      return Response.json(applied);
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  runtime.workspaces.create(new URLSearchParams({ slug, name: 'Alpes', logoUrl: '', color: '#315c49', email: 'admin@example.test' }));
  for (let n = 0; n < 100 && runtime.workspaces.list()[0].status !== 'ready'; n++) await delay(30);
  assert.equal(runtime.workspaces.list()[0].status, 'ready');

  const service = runtime.aiServices.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const connection = runtime.aiServices.registerConnection(service.id, new URLSearchParams({ label: 'clé 2', key }));
  await runtime.aiServices.discoverModels(connection.id);
  const memo = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'memo-v1' }));
  const condense = runtime.aiServices.registerModel(connection.id, new URLSearchParams({ model: 'condense-v1' }));

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (body) => assign(new Request(`${providerOrigin}/api/workspaces/${slug}/assignments`, { method: 'POST', headers: { cookie, origin: providerOrigin }, body }), { params: Promise.resolve({ slug }) });
  const fields = { csrf, model: memo.id, usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: '300', outputCreditsPerMillion: '900' };

  // An unknown usage is refused; nothing is pushed.
  const unknown = await submit(new URLSearchParams({ ...fields, usage: 'memoire' }));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).field, 'usage');
  assert.equal(pushed.filter(({ url }) => url.includes('/api/inference/')).length, 0);

  // Recette: A/clé 2/memo-v1 → mémoire, pushed as its own route with its exact model, name and tariffs.
  const assigned = await submit(new URLSearchParams(fields));
  assert.equal(assigned.status, 201);
  const view = await assigned.json();
  assert.equal(view.usage, 'memory');
  assert.equal(view.modelId, 'memo-v1');
  assert.equal(view.name, 'Mémoire');
  assert.equal(view.inputCreditsPerMillion, 300);
  assert.equal(view.outputCreditsPerMillion, 900);
  assert.equal(view.connectionLabel, 'A/clé 2');
  assert.ok(!JSON.stringify(view).includes(key), 'the key is never returned');
  const inference = pushed.filter(({ url }) => url.includes('/api/inference/'));
  assert.equal(inference.length, 2);
  assert.equal(inference[0].url, `${tenantOrigin}/api/inference/connections/${connection.id}`);
  assert.equal(inference[0].body.key, key);
  assert.equal(inference[1].url, `${tenantOrigin}/api/inference/routes/route-${memo.id}`);
  assert.deepEqual(inference[1].body, { connectionId: connection.id, model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900 });

  // Condensation is assignable the same way, through its own route, propagating discovered limits.
  const condensed = await submit(new URLSearchParams({ csrf, model: condense.id, usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: '200', outputCreditsPerMillion: '600' }));
  assert.equal(condensed.status, 201);
  const condensedView = await condensed.json();
  assert.equal(condensedView.usage, 'condensation');
  assert.equal(condensedView.contextWindow, 65_536);
  assert.equal(condensedView.maxOutputTokens, 4_096);
  const condensePush = pushed.filter(({ url }) => url.includes('/api/inference/routes/')).at(-1);
  assert.equal(condensePush.body.contextWindow, 65_536);
  assert.equal(condensePush.body.maxOutputTokens, 4_096);

  // Replacing an active singleton slot without explicit approval is refused.
  const unapprovedUpdate = await submit(new URLSearchParams({ ...fields, inputCreditsPerMillion: '350', outputCreditsPerMillion: '1050' }));
  assert.equal(unapprovedUpdate.status, 400);
  assert.equal((await unapprovedUpdate.json()).field, 'approve');

  // Updating the active memory slot under its own route id with explicit approval succeeds.
  const updated = await submit(new URLSearchParams({ ...fields, inputCreditsPerMillion: '350', outputCreditsPerMillion: '1050', approve: 'yes' }));
  assert.equal(updated.status, 201);
  assert.equal((await updated.json()).inputCreditsPerMillion, 350);

  // A second distinct memory assignment replaces the active slot when explicitly approved: the console reads
  // the current routes, finds the active one and pushes over its id, so at most one memory assignment stays active.
  const replaced = await submit(new URLSearchParams({ ...fields, model: condense.id, name: 'Mémoire bis', inputCreditsPerMillion: '400', outputCreditsPerMillion: '1200', approve: 'yes' }));
  assert.equal(replaced.status, 201);
  const replacement = await replaced.json();
  assert.equal(replacement.id, `route-${memo.id}`, 'the active slot was replaced, not duplicated');
  assert.equal(replacement.modelId, 'condense-v1');
  const routes = await runtime.workspaces.readInferenceRoutes(slug);
  assert.equal(routes.filter(route => route.usage === 'memory').length, 1);
  assert.equal(routes.filter(route => route.usage === 'condensation').length, 1);

  // The instance's refusal of a second distinct active singleton route is surfaced, not silently confirmed:
  // an explicit route id that is not the active slot, with another memory route already active.
  stored.set('route-memo-autre', { id: 'route-memo-autre', connectionId: connection.id, model: 'memo-v1', usage: 'memory', name: 'Autre', inputCreditsPerMillion: 1, outputCreditsPerMillion: 1 });
  const conflicted = await submit(new URLSearchParams({ ...fields, routeId: 'route-memo-seconde', approve: 'yes' }));
  assert.equal(conflicted.status, 400);
  assert.match((await conflicted.json()).error, /affectation active/i);
});
