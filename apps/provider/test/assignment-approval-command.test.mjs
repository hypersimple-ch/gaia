// Preview and explicit approval of an assignment change (ticket #217):
// - Changing an existing assignment (routeId or active singleton) requires explicit approval (approve=yes)
//   and matching expectedRevision; otherwise nothing is pushed.
// - previewAssignmentChange produces a clear before -> after diff (connection/model, capabilities/limits,
//   local name, description, input/output tariffs).
// - Replacing Good on Alpes (A/clé 1/beta-v3 -> A/clé 1/alpha-v2) leaves Fast, mémoire, chat settings,
//   and Jura untouched, and refreshing the Service IA registry (discoverModels) never overwrites approvals,
//   local names, or tariffs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { POST as assign } from '../app/api/workspaces/[slug]/assignments/route.ts';
import { assignmentView, previewAssignmentChange } from '../src/ai-assignments.ts';
import { initializeProvider } from '../lib/runtime.ts';

const keys = { a1: 'cle-de-test-A-1-0123456789', a2: 'cle-de-test-A-2-0123456789', b1: 'cle-de-test-B-1-0123456789' };

test('preview and explicit approval change only the targeted assignment and survive registry refresh', { timeout: 25_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-assignment-approval-'));
  const command = join(directory, 'fixture.mjs');
  const providerOrigin = 'http://127.0.0.1:3202';
  const provisionSecret = 'approval-provision-secret';
  const credentials = { email: 'supplier@example.test', password: 'fictive-password-long-enough' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  let discoveryVersion = 1;
  const server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      const data = discoveryVersion === 1
        ? [
            { id: 'beta-v3', owned_by: 'synthetique', capabilities: ['chat', 'tools'], context_window: 32768, max_output_tokens: 4096 },
            { id: 'alpha-v2', owned_by: 'synthetique', capabilities: ['chat', 'vision', 'tools'], context_window: 131072, max_output_tokens: 8192 },
            { id: 'memo-v1', owned_by: 'synthetique', capabilities: ['memory'], context_window: 16384, max_output_tokens: 2048 },
            { id: 'flash-v4', owned_by: 'synthetique', capabilities: ['chat'], context_window: 65536, max_output_tokens: 4096 },
          ]
        : [
            { id: 'beta-v3', owned_by: 'synthetique', capabilities: ['chat'], context_window: 16000, max_output_tokens: 2000 },
            { id: 'alpha-v2', owned_by: 'synthetique', capabilities: ['chat'], context_window: 64000, max_output_tokens: 4096, pricing: { currency: 'USD', unit: 'per_million_tokens', input: '9', output: '27' } },
          ];
      response.end(JSON.stringify({ object: 'list', data }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  await writeFile(command, `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const slug = process.argv[2] === 'inspect' ? process.argv[3] : JSON.parse(readFileSync(0, 'utf8')).slug;
console.log(JSON.stringify({ origin: 'https://' + slug + '.localhost', provisionSecret: ${JSON.stringify(provisionSecret)} }));
`, { mode: 0o700 });

  const serviceOrigin = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, {
    NODE_ENV: 'test', GAIA_PROVIDER_ORIGIN: providerOrigin, GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password,
    GAIA_PROVIDER_STATE_DIR: directory, GAIA_PROVIDER_STATE_KEY: '09'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
    GAIA_AI_SERVICE_TEST_ORIGINS: serviceOrigin,
  });

  const spaceState = {
    alpes: {
      routes: new Map(),
      chatSettings: { descriptions: {}, defaultRouteId: 'route-good', fallbackOrder: ['route-fast'] },
    },
    jura: {
      routes: new Map(),
      chatSettings: { descriptions: {}, defaultRouteId: 'route-jura-good', fallbackOrder: [] },
    },
  };
  const pushed = [];
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const match = /^https:\/\/(alpes|jura)\.localhost(\/.*)$/.exec(String(url));
    if (!match) return realFetch(url, options);
    const [, slug, path] = match;
    const state = spaceState[slug];
    if (path === '/api/provision') return Response.json({ invitationUrl: `https://${slug}.localhost/invitation#token=fiction`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (path === '/api/inference/routes' && (!options.method || options.method === 'GET')) return Response.json({ routes: [...state.routes.values()] });
    if (path === '/api/inference/chat-catalogue' && (!options.method || options.method === 'GET')) return Response.json(state.chatSettings);
    const body = JSON.parse(options.body);
    pushed.push({ slug, path, body });
    if (path.startsWith('/api/inference/connections/')) {
      const id = path.split('/').pop();
      return Response.json({ id, label: body.label, endpoint: body.endpoint, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' });
    }
    if (path.startsWith('/api/inference/routes/')) {
      const id = path.split('/').pop();
      const current = state.routes.get(id);
      if (body.expectedRevision !== undefined && (!current || current.revision !== body.expectedRevision)) {
        return Response.json({ error: 'revision_conflict' }, { status: 409 });
      }
      const applied = {
        id,
        connectionId: body.connectionId,
        model: body.model,
        usage: body.usage,
        name: body.name,
        inputCreditsPerMillion: body.inputCreditsPerMillion,
        outputCreditsPerMillion: body.outputCreditsPerMillion,
        ...(body.contextWindow !== undefined ? { contextWindow: body.contextWindow } : {}),
        ...(body.maxOutputTokens !== undefined ? { maxOutputTokens: body.maxOutputTokens } : {}),
        revision: `rev-${pushed.length}`,
        ...(body.approve && body.approvedBy ? { approvedBy: body.approvedBy, approvedAt: '2026-12-10T10:00:00.000Z' } : {}),
        createdAt: current?.createdAt ?? '2026-12-09T00:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
      };
      state.routes.set(id, applied);
      return Response.json(applied);
    }
    if (path === '/api/inference/chat-catalogue') {
      state.chatSettings = body;
      return Response.json(state.chatSettings);
    }
    throw new Error(`unexpected fetch ${url}`);
  });

  const runtime = initializeProvider();
  for (const [slug, name] of [['alpes', 'Alpes'], ['jura', 'Jura']]) {
    runtime.workspaces.create(new URLSearchParams({ slug, name, logoUrl: '', color: '#315c49', email: `${slug}@example.test` }));
  }
  while (runtime.workspaces.list().some(w => w.status !== 'ready')) await delay(10);

  const serviceA = runtime.aiServices.declareService(new URLSearchParams({ label: 'A', endpoint: `${serviceOrigin}/v1` }));
  const serviceB = runtime.aiServices.declareService(new URLSearchParams({ label: 'B', endpoint: `${serviceOrigin}/v1` }));
  const connA1 = runtime.aiServices.registerConnection(serviceA.id, new URLSearchParams({ label: 'clé 1', key: keys.a1 }));
  const connA2 = runtime.aiServices.registerConnection(serviceA.id, new URLSearchParams({ label: 'clé 2', key: keys.a2 }));
  const connB1 = runtime.aiServices.registerConnection(serviceB.id, new URLSearchParams({ label: 'clé 1', key: keys.b1 }));
  await runtime.aiServices.discoverModels(connA1.id);
  await runtime.aiServices.discoverModels(connA2.id);
  await runtime.aiServices.discoverModels(connB1.id);
  const beta = runtime.aiServices.registerModel(connA1.id, new URLSearchParams({ model: 'beta-v3' }));
  const alpha = runtime.aiServices.registerModel(connA1.id, new URLSearchParams({ model: 'alpha-v2' }));
  const memo = runtime.aiServices.registerModel(connA2.id, new URLSearchParams({ model: 'memo-v1' }));
  const flash = runtime.aiServices.registerModel(connB1.id, new URLSearchParams({ model: 'flash-v4' }));

  // Seed Alpes (Good, Fast, Mémoire) and Jura (Good).
  spaceState.alpes.routes.set('route-good', { id: 'route-good', connectionId: connA1.id, model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500, revision: 'rev-alpes-good-1' });
  spaceState.alpes.routes.set('route-fast', { id: 'route-fast', connectionId: connB1.id, model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, revision: 'rev-alpes-fast-1' });
  spaceState.alpes.routes.set('route-memo', { id: 'route-memo', connectionId: connA2.id, model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900, revision: 'rev-alpes-memo-1' });
  spaceState.alpes.chatSettings = { descriptions: { 'route-good': 'Soigné', 'route-fast': 'Rapide' }, defaultRouteId: 'route-good', fallbackOrder: ['route-fast'] };
  spaceState.jura.routes.set('route-jura-good', { id: 'route-jura-good', connectionId: connA1.id, model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 400, outputCreditsPerMillion: 1200, revision: 'rev-jura-good-1' });
  void memo;
  void flash;

  // 1. Preview helper computes exact before -> after diff (capabilities, limits, model, tariffs).
  const currentGoodView = assignmentView(runtime.aiServices, spaceState.alpes.routes.get('route-good'));
  const preview = previewAssignmentChange(runtime.aiServices, currentGoodView, {
    modelRegistryId: alpha.id, usage: 'chat', name: 'Good', description: 'Soigné (alpha)',
    inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
  }, 'Soigné');
  assert.equal(preview.previous.modelId, 'beta-v3');
  assert.deepEqual(preview.previous.capabilities, ['chat', 'tools']);
  assert.equal(preview.previous.contextWindow, 32768);
  assert.equal(preview.previous.maxOutputTokens, 4096);
  assert.equal(preview.previous.inputCreditsPerMillion, 500);
  assert.equal(preview.next.modelId, 'alpha-v2');
  assert.deepEqual(preview.next.capabilities, ['chat', 'vision', 'tools']);
  assert.equal(preview.next.contextWindow, 131072);
  assert.equal(preview.next.maxOutputTokens, 8192);
  assert.equal(preview.next.inputCreditsPerMillion, 200);
  assert.equal(preview.hasChanges, true);
  assert.ok(preview.changes.includes('model'));
  assert.ok(preview.changes.includes('inputCreditsPerMillion'));

  const { cookie: setCookie } = runtime.access.signIn(new URLSearchParams(credentials));
  const cookie = setCookie.split(';')[0];
  const { session: { csrf } } = runtime.access.sessionFor(cookie);
  const submit = (slug, body) => assign(
    new Request(`${providerOrigin}/api/workspaces/${slug}/assignments`, { method: 'POST', headers: { cookie, origin: providerOrigin }, body }),
    { params: Promise.resolve({ slug }) },
  );

  // 2. Modifying an existing assignment WITHOUT explicit approval is refused; nothing is pushed.
  const pushesBefore = pushed.length;
  const unapproved = await submit('alpes', new URLSearchParams({
    csrf, routeId: 'route-good', model: alpha.id, usage: 'chat', name: 'Good', description: 'Soigné',
    inputCreditsPerMillion: '200', outputCreditsPerMillion: '600', expectedRevision: 'rev-alpes-good-1',
  }));
  assert.equal(unapproved.status, 400);
  assert.equal((await unapproved.json()).field, 'approve');
  assert.equal(pushed.length, pushesBefore);

  // 3. Stale expectedRevision is refused (409); nothing is pushed.
  const stale = await submit('alpes', new URLSearchParams({
    csrf, routeId: 'route-good', model: alpha.id, usage: 'chat', name: 'Good', description: 'Soigné',
    inputCreditsPerMillion: '200', outputCreditsPerMillion: '600', approve: 'yes', expectedRevision: 'wrong-rev',
  }));
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).field, 'expectedRevision');
  assert.equal(pushed.length, pushesBefore);

  // 4. Explicit approval with matching expectedRevision succeeds and records approval metadata.
  const approved = await submit('alpes', new URLSearchParams({
    csrf, routeId: 'route-good', model: alpha.id, usage: 'chat', name: 'Good', description: 'Soigné (alpha)',
    inputCreditsPerMillion: '200', outputCreditsPerMillion: '600', approve: 'yes', expectedRevision: 'rev-alpes-good-1',
  }));
  assert.equal(approved.status, 200);
  const updatedView = await approved.json();
  assert.equal(updatedView.modelId, 'alpha-v2');
  assert.equal(updatedView.inputCreditsPerMillion, 200);
  assert.equal(updatedView.outputCreditsPerMillion, 600);
  assert.equal(updatedView.approvedBy, credentials.email);
  assert.equal(updatedView.approvedAt, '2026-12-10T10:00:00.000Z');
  assert.deepEqual(updatedView.capabilities, ['chat', 'vision', 'tools']);
  assert.equal(updatedView.contextWindow, 131072);
  assert.equal(updatedView.maxOutputTokens, 8192);
  const approvedPush = pushed.filter(({ slug, path }) => slug === 'alpes' && path === '/api/inference/routes/route-good').at(-1);
  assert.equal(approvedPush.body.contextWindow, 131072);
  assert.equal(approvedPush.body.maxOutputTokens, 8192);

  // Fast, Mémoire, chat settings (defaultRouteId & fallbackOrder), and Jura are untouched.
  assert.equal(spaceState.alpes.routes.get('route-fast').model, 'flash-v4');
  assert.equal(spaceState.alpes.routes.get('route-fast').inputCreditsPerMillion, 100);
  assert.equal(spaceState.alpes.routes.get('route-memo').model, 'memo-v1');
  assert.equal(spaceState.alpes.chatSettings.defaultRouteId, 'route-good');
  assert.deepEqual(spaceState.alpes.chatSettings.fallbackOrder, ['route-fast']);
  assert.equal(spaceState.jura.routes.get('route-jura-good').model, 'beta-v3');
  assert.equal(spaceState.jura.routes.get('route-jura-good').inputCreditsPerMillion, 400);

  // 5. Refreshing the common Service IA registry (discoverModels) NEVER overwrites approvals, local names, or tariffs.
  discoveryVersion = 2;
  await runtime.aiServices.discoverModels(connA1.id);
  const alpesGoodAfterRefresh = assignmentView(runtime.aiServices, spaceState.alpes.routes.get('route-good'));
  assert.equal(alpesGoodAfterRefresh.name, 'Good');
  assert.equal(alpesGoodAfterRefresh.inputCreditsPerMillion, 200);
  assert.equal(alpesGoodAfterRefresh.outputCreditsPerMillion, 600);
  assert.equal(alpesGoodAfterRefresh.approvedBy, credentials.email);
  assert.equal(alpesGoodAfterRefresh.approvedAt, '2026-12-10T10:00:00.000Z');
  const juraGoodAfterRefresh = assignmentView(runtime.aiServices, spaceState.jura.routes.get('route-jura-good'));
  assert.equal(juraGoodAfterRefresh.modelId, 'beta-v3');
  assert.equal(juraGoodAfterRefresh.inputCreditsPerMillion, 400);
  void beta;
});
