// Condensation du contexte and mémoire persistante assignments (ticket #214): at most one active assignment
// per usage per espace, enforced by the store and by the database; neither usage appears in the chat
// selector, and a chat call refuses their route ids. Condensation calls its own stored route through its
// own inference connection, with the connection and tariffs in its trace, and never falls back to a chat
// model. Memory is configuration only: no Hindsight here. Recette on Alpes with synthetic services and
// keys only — no real key, no paid inference, no pilot activation (#57).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer singleton-fixture-provision-secret';
const origin = 'https://alpes.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', a2: 'cle-de-test-A-2-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { testOrigins }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_singleton_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'singleton-fixture-auth-secret-long',
      PROVISION_SECRET: authorization.slice(7), GAIA_TEST_INFERENCE_URL: '', GAIA_DEV_OPENROUTER_KEY: '',
      GAIA_INFERENCE_TEST_ORIGINS: testOrigins,
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  t.after(async () => { child.kill(); await closed; await pool.query(`drop database ${database} with (force)`); await pool.end(); });
  let stderr = '', stdout = '';
  child.stderr.on('data', data => { stderr += data; });
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', data => {
      stdout += data;
      const match = /^Gaia backend listening on port (\d+)$/m.exec(stdout);
      if (match) resolve(Number(match[1]));
    });
    child.once('close', code => reject(new Error(`${code}: ${stderr || stdout}`)));
  });
  const request = (path, { body, auth, cookie, method = body ? 'POST' : 'GET' } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal: AbortSignal.timeout(10_000), headers: { origin, ...(auth ? { authorization } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { request, tenantUrl: connection.href };
}

async function login(request) {
  const email = 'direction@alpes.example.test', password = 'Alpes-fiction-2026';
  const invite = await request('/api/provision', { auth: true, body: { email, name: 'Alpes', logoUrl: '', color: '#315c49' } });
  assert.equal(invite.status, 200);
  const token = new URLSearchParams(new URL((await invite.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { body: { token, password } })).status, 204);
  const session = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  const { members } = await (await request('/api/admin/users', { cookie })).json();
  const startsOn = new Date().toISOString().slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 28 * 86_400_000).toISOString().slice(0, 10);
  const { cycleId } = await (await request('/api/credits/initialize', { auth: true, body: { startsOn, endsOn, envelope: 1000 } })).json();
  assert.equal((await request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Fiction', allocations: [{ memberId: members[0].id, previousBudget: 0, budget: 1000 }] } })).status, 200);
  return cookie;
}

async function finished(request, cookie, id) {
  for (let i = 0; i < 400; i++) {
    const result = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Generation did not finish');
}

// A synthetic OpenAI-compatible service: it records the model it is asked for and the authorization used,
// and reports the model it was asked for unless `reportedModel` says otherwise.
async function syntheticService(t, { reportedModel } = {}) {
  const received = [];
  const server = createServer(async (incoming, outgoing) => {
    let text = '';
    for await (const chunk of incoming) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    received.push({ url: incoming.url, authorization: incoming.headers.authorization, body });
    const model = reportedModel ?? body?.model;
    outgoing.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (choices, usage) => outgoing.write(`data: ${JSON.stringify({ id: `fixture-${received.length}`, object: 'chat.completion.chunk', created: 1, model, choices, usage })}\n\n`);
    const content = body?.max_tokens === 256 ? '<observations>\n- Synthèse fictive du contexte antérieur.\n</observations>' : 'Réponse fictive';
    event([{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }]);
    event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    event([], { prompt_tokens: 1000, completion_tokens: 0, total_tokens: 1000 });
    outgoing.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, received };
}

async function pushConnection(request, id, label, endpoint, key) {
  const response = await request(`/api/inference/connections/${id}`, { auth: true, method: 'PUT', body: { label, endpoint, key } });
  assert.equal(response.status, 200);
}

async function pushAssignment(request, id, body) {
  const response = await request(`/api/inference/routes/${id}`, { auth: true, method: 'PUT', body });
  assert.equal(response.status, 200);
  return response.json();
}

test('condensation and memory keep at most one active assignment each, replaced cleanly, guarded by the database', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const { request, tenantUrl } = await tenant(t, { testOrigins: service.origin });
  await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${service.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-a-cle-2', 'A/clé 2', `${service.origin}/v1`, keys.a2);

  // Recette: A/clé 2/memo-v1 → mémoire, with its exact model, local name and two independent tariffs.
  const memory = await pushAssignment(request, 'route-memo-v1', {
    connectionId: 'connexion-a-cle-2', model: 'memo-v1', usage: 'memory', name: 'Mémoire',
    inputCreditsPerMillion: 300, outputCreditsPerMillion: 900,
  });
  assert.equal(memory.usage, 'memory');
  assert.equal(memory.model, 'memo-v1');
  assert.equal(memory.name, 'Mémoire');
  assert.equal(memory.inputCreditsPerMillion, 300);
  assert.equal(memory.outputCreditsPerMillion, 900);
  assert.equal(Object.hasOwn(memory, 'key'), false);
  const condensation = await pushAssignment(request, 'route-condensation', {
    connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'condensation', name: 'Condensation',
    inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
  });
  assert.equal(condensation.usage, 'condensation');

  // A second distinct active route for the same singleton usage replaces the active slot cleanly.
  await pushAssignment(request, 'route-memo-remplacante', {
    connectionId: 'connexion-a-cle-1', model: 'alpha-v2', usage: 'memory', name: 'Mémoire bis',
    inputCreditsPerMillion: 400, outputCreditsPerMillion: 1200,
  });
  await pushAssignment(request, 'route-condensation-remplacante', {
    connectionId: 'connexion-a-cle-2', model: 'memo-v1', usage: 'condensation', name: 'Condensation bis',
    inputCreditsPerMillion: 250, outputCreditsPerMillion: 750,
  });
  const { routes } = await (await request('/api/inference/routes', { auth: true })).json();
  const memories = routes.filter(route => route.usage === 'memory');
  const condensations = routes.filter(route => route.usage === 'condensation');
  assert.equal(memories.length, 1, JSON.stringify(routes));
  assert.equal(memories[0].id, 'route-memo-remplacante');
  assert.equal(memories[0].model, 'alpha-v2');
  assert.equal(condensations.length, 1, JSON.stringify(routes));
  assert.equal(condensations[0].id, 'route-condensation-remplacante');
  assert.equal((await request('/api/inference/routes/route-memo-v1', { auth: true })).status, 404);
  assert.equal((await request('/api/inference/routes/route-condensation', { auth: true })).status, 404);

  // Updating the active slot itself keeps it active, with the new configuration.
  const updated = await pushAssignment(request, 'route-memo-remplacante', {
    connectionId: 'connexion-a-cle-2', model: 'memo-v1', usage: 'memory', name: 'Mémoire',
    inputCreditsPerMillion: 350, outputCreditsPerMillion: 1050,
  });
  assert.equal(updated.inputCreditsPerMillion, 350);
  const after = await (await request('/api/inference/routes', { auth: true })).json();
  assert.equal(after.routes.filter(route => route.usage === 'memory').length, 1);

  // The database itself refuses a second active row for a singleton usage, whatever writes to it.
  const pool = new pg.Pool({ connectionString: tenantUrl });
  t.after(() => pool.end());
  await assert.rejects(
    pool.query(`insert into gaia_inference_route (id, connection_id, model, usage, name) values ('route-memo-double', 'connexion-a-cle-1', 'beta-v3', 'memory', 'Double')`),
    error => error.code === '23505',
  );
  await assert.rejects(
    pool.query(`insert into gaia_inference_route (id, connection_id, model, usage, name) values ('route-condensation-double', 'connexion-a-cle-1', 'beta-v3', 'condensation', 'Double')`),
    error => error.code === '23505',
  );
  // Chat is not a singleton usage: several active chat assignments stay allowed.
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-a-cle-1', model: 'alpha-v2', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  // An unknown usage is refused.
  assert.equal((await request('/api/inference/routes/route-inconnu', { auth: true, method: 'PUT', body: { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'memoire', name: 'X', inputCreditsPerMillion: 1, outputCreditsPerMillion: 1 } })).status, 400);
});

test('the chat selector never offers condensation or memory, and a chat call refuses their route ids', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const { request } = await tenant(t, { testOrigins: service.origin });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${service.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-a-cle-2', 'A/clé 2', `${service.origin}/v1`, keys.a2);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-condensation', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: 200, outputCreditsPerMillion: 600 });
  await pushAssignment(request, 'route-memo-v1', { connectionId: 'connexion-a-cle-2', model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900 });

  const { models } = await (await request('/api/chat/models', { cookie })).json();
  assert.deepEqual(models.map(model => model.name), ['Good']);
  assert.ok(!models.some(model => model.id === 'route-condensation' || model.id === 'route-memo-v1'), JSON.stringify(models));

  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  for (const routeId of ['route-memo-v1', 'route-condensation']) {
    const refused = await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Bonjour', model: routeId } });
    assert.equal(refused.status, 503, routeId);
    assert.equal((await refused.json()).error, 'unavailable');
    const view = await finished(request, cookie, id);
    assert.equal(view.status, 'unavailable');
    assert.equal(view.draft, 'Bonjour');
  }
  assert.equal(service.received.length, 0, 'no inference call for a condensation or memory route id');
});

// Recette (#214) on Alpes: chat Good = A/clé 1/beta-v3, condensation = B/clé 1/flash-v4 through its own
// connection, mémoire = A/clé 2/memo-v1 (configuration only). The condensation call reaches its own
// connection with its own key and exact model, traces connection and tariffs, and the memory route is
// never called.
test('condensation calls its own stored route and connection, traces it, and never calls the memory route', { timeout: 180_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t);
  const { request } = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-a-cle-2', 'A/clé 2', `${serviceA.origin}/v1`, keys.a2);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-condensation', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: 1000, outputCreditsPerMillion: 2000 });
  await pushAssignment(request, 'route-memo-v1', { connectionId: 'connexion-a-cle-2', model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900 });

  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  const send = message => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message } });
  for (let turn = 1; turn <= 10; turn++) {
    assert.equal((await send(`Échange fictif ${turn}${turn === 1 ? ' BLEU-42' : ''}`)).status, 202);
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  const before = await finished(request, cookie, id);
  assert.equal(before.messages.length, 20);
  assert.equal(serviceA.received.length, 10);
  assert.equal(serviceB.received.length, 0);

  assert.equal((await send('Synthèse finale')).status, 202);
  const after = await finished(request, cookie, id);
  assert.equal(after.status, 'complete', JSON.stringify(after));
  // History is preserved; the condensation went to its own connection, key and exact model.
  assert.deepEqual(after.messages.slice(0, 20), before.messages);
  assert.equal(serviceB.received.length, 1);
  assert.equal(serviceB.received[0].authorization, `Bearer ${keys.b1}`);
  assert.equal(serviceB.received[0].body.model, 'flash-v4');
  assert.equal(serviceB.received[0].body.max_tokens, 256);
  assert.match(JSON.stringify(serviceB.received[0].body.messages), /Échange fictif 1 BLEU-42/);
  // The conversational answer went through the chat connection; the summary replaced the old prefix.
  assert.equal(serviceA.received.length, 11);
  assert.equal(serviceA.received[10].authorization, `Bearer ${keys.a1}`);
  assert.equal(serviceA.received[10].body.model, 'beta-v3');
  assert.match(JSON.stringify(serviceA.received[10].body.messages), /Synthèse finale/);
  assert.doesNotMatch(JSON.stringify(serviceA.received[10].body.messages), /Échange fictif 1 BLEU-42/);
  // The memory assignment is configuration only: its connection key and model were never called.
  assert.ok(!serviceA.received.some(call => call.authorization === `Bearer ${keys.a2}` || call.body.model === 'memo-v1'));
  assert.ok(!serviceB.received.some(call => call.body.model === 'memo-v1'));
  // The condensation trace carries its own connection, model and tariffs, without the supplier price.
  const context = after.messages.at(-1).context;
  assert.ok(context, JSON.stringify(after.messages.at(-1)));
  assert.equal(context.model.model, 'flash-v4');
  assert.equal(context.model.name, 'Condensation');
  assert.equal(context.model.connectionId, 'connexion-b-cle-1');
  assert.equal(context.model.connectionLabel, 'B/clé 1');
  assert.equal(context.model.inputCreditsPerMillion, 1000);
  assert.equal(context.model.outputCreditsPerMillion, 2000);
  assert.equal(Object.hasOwn(context.model, 'maxPrice'), false);
  assert.match(context.summary, /Synthèse fictive du contexte antérieur/);
});

test('condensation refuses a substituted model without falling back to a chat model', { timeout: 180_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t, { reportedModel: 'autre-modele' });
  const { request } = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-condensation', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: 1000, outputCreditsPerMillion: 2000 });

  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  const send = message => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message } });
  for (let turn = 1; turn <= 10; turn++) {
    assert.equal((await send(`Échange fictif ${turn}`)).status, 202);
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  assert.equal((await send('Synthèse finale')).status, 202);
  const refused = await finished(request, cookie, id);
  assert.equal(refused.status, 'error', JSON.stringify(refused));
  assert.equal(refused.draft, 'Synthèse finale');
  assert.equal(serviceB.received.length, 1, 'one condensation attempt, no retry');
  assert.equal(serviceA.received.length, 10, 'no conversational fallback after a refused condensation');
});
