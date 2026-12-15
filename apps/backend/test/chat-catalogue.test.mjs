// The chat catalogue of an espace (ticket #213): several inference connections and AI services at once,
// the same pre-registered model reused for several assignments with its own local name and tariffs each,
// distinct chat names, descriptions, a default model, a conversational fallback order executed when the
// primary assignment fails with a retryable provider error (never after a model substitution), and a chat
// selector that shows only chat assignments.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { migrate } from '../dist/migrate.js';
import { fundFirstMember } from './credit-setup.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer catalogue-fixture-provision-secret';
const origin = 'https://catalogue.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { testOrigins }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const database = `gaia_chatcat_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'catalogue-fixture-auth-secret-long',
      PROVISION_SECRET: authorization.slice(7),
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
  request.query = async (sqlText) => {
    const tenantPool = new pg.Pool({ connectionString: connection.href });
    tenantPool.on('error', () => {});
    try { return (await tenantPool.query(sqlText)).rows; }
    finally { await tenantPool.end(); }
  };
  return request;
}

async function login(request) {
  const email = 'catalogue@example.test', password = 'Catalogue-fiction-2026';
  const invite = await request('/api/provision', { auth: true, body: { email, name: 'Fiction', logoUrl: '', color: '#315c49' } });
  assert.equal(invite.status, 200);
  const token = new URLSearchParams(new URL((await invite.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { body: { token, password } })).status, 204);
  const session = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  await fundFirstMember(request, cookie, { envelope: 1000 });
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

// A synthetic OpenAI-compatible service. It records the model it is asked for and the authorization used.
// A call number in `fail` answers a retryable provider error (HTTP 503); a call number in `substitute`
// reports another model than the one asked for. Every other call streams a fictional answer of 1000 input
// tokens and no output token.
async function syntheticService(t, { fail = new Set(), substitute = new Set() } = {}) {
  const received = [];
  const server = createServer(async (incoming, outgoing) => {
    let text = '';
    for await (const chunk of incoming) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    received.push({ url: incoming.url, authorization: incoming.headers.authorization, body });
    if (fail.has(received.length)) {
      outgoing.writeHead(503, { 'content-type': 'application/json' });
      outgoing.end(JSON.stringify({ error: { message: 'Service fictif momentanément indisponible.' } }));
      return;
    }
    const model = substitute.has(received.length) ? 'autre-modele' : body?.model;
    outgoing.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (choices, usage) => outgoing.write(`data: ${JSON.stringify({ id: `fixture-${received.length}`, object: 'chat.completion.chunk', created: 1, model, choices, usage })}\n\n`);
    event([{ index: 0, delta: { role: 'assistant', content: 'Réponse fictive' }, finish_reason: null }]);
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

const chatSettings = (request, value) => request('/api/inference/chat-catalogue', { auth: true, method: 'PUT', body: value });

test('the chat catalogue keeps distinct local names per assignment, descriptions, a default and a fallback order', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t);
  const request = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  // Two connections, two services, and the same pre-registered model B/clé 1/flash-v4 reused by two chat
  // assignments under distinct local names with independent tariffs. « Good » and « Fast » are free names.
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  await pushAssignment(request, 'route-eco', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éco', inputCreditsPerMillion: 40, outputCreditsPerMillion: 80 });
  // An assignment of another usage never enters the chat selector.
  await pushAssignment(request, 'route-memo', { connectionId: 'connexion-a-cle-1', model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 0, outputCreditsPerMillion: 0 });

  // A chat name already used in the espace is refused, whatever the case; the stored state is unchanged.
  const duplicate = await request('/api/inference/routes/route-dup', { auth: true, method: 'PUT', body: { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'good', inputCreditsPerMillion: 1, outputCreditsPerMillion: 1 } });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'name_conflict');
  assert.equal((await request('/api/inference/routes/route-dup', { auth: true })).status, 404);
  // An assignment keeps its own name when its tariffs change.
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 120, outputCreditsPerMillion: 240 });

  // Descriptions, the default chat model and the conversational fallback order are stored for the chat
  // assignments, by route id — never by name-as-role.
  const settings = await chatSettings(request, {
    descriptions: { 'route-good': 'Rédaction soignée', 'route-fast': 'Réponses rapides', 'route-eco': 'Le même modèle, moins cher' },
    defaultRouteId: 'route-fast', fallbackOrder: ['route-good', 'route-eco'],
  });
  assert.equal(settings.status, 200);
  const applied = await settings.json();
  assert.equal(applied.defaultRouteId, 'route-fast');
  assert.deepEqual(applied.fallbackOrder, ['route-good', 'route-eco']);
  assert.deepEqual(applied.descriptions, { 'route-good': 'Rédaction soignée', 'route-fast': 'Réponses rapides', 'route-eco': 'Le même modèle, moins cher' });
  assert.deepEqual(await (await request('/api/inference/chat-catalogue', { auth: true })).json(), applied);

  // Unknown routes and duplicated fallback entries are refused.
  assert.equal((await chatSettings(request, { defaultRouteId: 'route-inconnue' })).status, 400);
  assert.equal((await chatSettings(request, { fallbackOrder: ['route-good', 'route-good'] })).status, 400);
  assert.equal((await chatSettings(request, { descriptions: { 'route-inconnue': 'Fiction' } })).status, 400);

  // The selector shows only the chat assignments, with their local names, descriptions, default and tariffs.
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  assert.deepEqual(models.map(model => model.name), ['Good', 'Fast', 'Éco']);
  const good = models.find(model => model.name === 'Good');
  const fast = models.find(model => model.name === 'Fast');
  const eco = models.find(model => model.name === 'Éco');
  assert.equal(good.description, 'Rédaction soignée');
  assert.equal(fast.description, 'Réponses rapides');
  assert.equal(eco.description, 'Le même modèle, moins cher');
  assert.equal(fast.default, true);
  assert.equal(good.default, false);
  assert.equal(eco.default, false);
  assert.equal(fast.relativeCost, '120 / 240');
  assert.equal(eco.relativeCost, '40 / 80');
  assert.equal(models.every(model => model.costUnit === 'million'), true);
  // The same pre-registered model under two assignments keeps two distinct ids, names and tariffs.
  assert.notEqual(fast.id, eco.id);
});

test('chat falls back in the configured order to another connection when the primary fails with a provider error', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t, { fail: new Set([1]) });
  const serviceB = await syntheticService(t);
  const request = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 1000, outputCreditsPerMillion: 2000 });
  await pushAssignment(request, 'route-eco', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éco', inputCreditsPerMillion: 40, outputCreditsPerMillion: 80 });
  assert.equal((await chatSettings(request, { defaultRouteId: 'route-good', fallbackOrder: ['route-fast', 'route-eco'] })).status, 200);

  const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour' } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const view = await finished(request, cookie, id);
  assert.equal(view.status, 'complete', JSON.stringify(view));
  assert.equal(serviceA.received.length, 1);
  assert.equal(serviceA.received[0].body.model, 'beta-v3');
  assert.equal(serviceB.received.length, 1);
  assert.equal(serviceB.received[0].body.model, 'flash-v4');
  assert.equal(serviceB.received[0].authorization, `Bearer ${keys.b1}`);
  const answer = view.messages.at(-1);
  assert.equal(answer.fallback, true);
  assert.equal(answer.model.name, 'Fast');
  assert.equal(answer.model.connectionId, 'connexion-b-cle-1');
  assert.equal(answer.model.inputCreditsPerMillion, 1000);
  // The fallback is debited by the tariffs of the assignment that answered: 1000 tokens at 1000/M = 1 credit.
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 0);
  assert.equal((await (await request('/api/admin/credits', { cookie })).json()).cycle.consumed, 1);
  // The preferred model stays the default the operator chose; the fallback never rewrites it.
  assert.equal(view.preferredModel, 'route-good');
});

test('a provider error advances through the whole fallback order, and a substitution never falls back', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t, { fail: new Set([1]), substitute: new Set([2]) });
  const serviceB = await syntheticService(t, { fail: new Set([1]) });
  const request = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  await pushAssignment(request, 'route-eco', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éco', inputCreditsPerMillion: 40, outputCreditsPerMillion: 80 });
  assert.equal((await chatSettings(request, { defaultRouteId: 'route-good', fallbackOrder: ['route-fast', 'route-eco'] })).status, 200);
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  const good = models.find(model => model.name === 'Good');
  const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour', model: good.id } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const send = message => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message, model: good.id } });

  // Good fails (503), Fast fails (503), Éco answers: the order is followed to the next eligible assignment.
  const view = await finished(request, cookie, id);
  assert.equal(view.status, 'complete', JSON.stringify(view));
  assert.equal(serviceA.received.length, 1);
  assert.equal(serviceB.received.length, 2);
  assert.equal(view.messages.at(-1).model.name, 'Éco');
  assert.equal(view.messages.at(-1).fallback, true);

  // Good answers with another model than the one asked for: a substitution is refused, never fallen back.
  assert.equal((await send('Encore')).status, 202);
  const substituted = await finished(request, cookie, id);
  assert.equal(substituted.status, 'error', JSON.stringify(substituted));
  assert.equal(serviceA.received.length, 2);
  assert.equal(serviceB.received.length, 2, 'no fallback attempt after an unapproved reported model');
});

// Recette (#213), without a real key or paid inference: Alpes uses Good via A/clé 1/beta-v3 and Fast via
// B/clé 1/flash-v4; Jura reuses B/clé 1/flash-v4 under another name and another tariff. Names, descriptions,
// default and fallback order are independent per espace, and each espace's debit follows its own tariffs.
test('Alpes and Jura keep independent names, descriptions, defaults and fallback orders over shared models', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t);
  const testOrigins = [serviceA, serviceB].map(({ origin }) => origin).join(',');
  const alpes = await tenant(t, { testOrigins });
  const jura = await tenant(t, { testOrigins });
  const alpesCookie = await login(alpes);
  const juraCookie = await login(jura);
  for (const request of [alpes, jura]) {
    await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
    await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  }
  // Alpes: Good via A/clé 1/beta-v3, Fast via B/clé 1/flash-v4; Good is the default, Fast the secours.
  await pushAssignment(alpes, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 10_000, outputCreditsPerMillion: 20_000 });
  await pushAssignment(alpes, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  assert.equal((await chatSettings(alpes, {
    descriptions: { 'route-good': 'Rédaction soignée des Alpes', 'route-fast': 'Réponses rapides des Alpes' },
    defaultRouteId: 'route-good', fallbackOrder: ['route-fast'],
  })).status, 200);
  // Jura: the same pre-registered model B/clé 1/flash-v4 under another name and another tariff, its own
  // description and its own default; no fallback configured.
  await pushAssignment(jura, 'route-eclair', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éclair', inputCreditsPerMillion: 50_000, outputCreditsPerMillion: 100_000 });
  assert.equal((await chatSettings(jura, {
    descriptions: { 'route-eclair': 'Réponses du Jura' }, defaultRouteId: 'route-eclair', fallbackOrder: [],
  })).status, 200);

  async function defaultChat(request, cookie) {
    const { models } = await (await request('/api/chat/models', { cookie })).json();
    const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour' } });
    assert.equal(created.status, 202, await created.clone().text());
    const { id } = await created.json();
    const view = await finished(request, cookie, id);
    assert.equal(view.status, 'complete', JSON.stringify(view));
    return { models, answer: view.messages.at(-1).model };
  }

  const alpesChat = await defaultChat(alpes, alpesCookie);
  assert.deepEqual(alpesChat.models.map(model => [model.name, model.description, model.default]), [
    ['Good', 'Rédaction soignée des Alpes', true], ['Fast', 'Réponses rapides des Alpes', false],
  ]);
  assert.equal(alpesChat.answer.name, 'Good');
  assert.equal(alpesChat.answer.model, 'beta-v3');
  assert.equal(alpesChat.answer.connectionId, 'connexion-a-cle-1');

  const juraChat = await defaultChat(jura, juraCookie);
  assert.deepEqual(juraChat.models.map(model => [model.name, model.description, model.default]), [
    ['Éclair', 'Réponses du Jura', true],
  ]);
  assert.equal(juraChat.answer.name, 'Éclair');
  assert.equal(juraChat.answer.model, 'flash-v4');
  assert.equal(juraChat.answer.connectionId, 'connexion-b-cle-1');

  // Alpes' Good was asked once on A/clé 1; Jura's Éclair once on B/clé 1 — the shared model, two espaces.
  assert.equal(serviceA.received.length, 1);
  assert.equal(serviceA.received[0].authorization, `Bearer ${keys.a1}`);
  assert.equal(serviceB.received.length, 1);
  assert.equal(serviceB.received[0].authorization, `Bearer ${keys.b1}`);
  // Each espace is debited by its own tariffs: 1000 input tokens at 10000/M = 10 credits on Alpes,
  // 1000 at 50000/M = 50 credits on Jura, independently.
  assert.equal((await (await alpes('/api/credits/me', { cookie: alpesCookie })).json()).percentUsed, 1);
  assert.equal((await (await jura('/api/credits/me', { cookie: juraCookie })).json()).percentUsed, 5);
  // Changing Alpes' settings leaves Jura's catalogue untouched.
  assert.equal((await chatSettings(alpes, { defaultRouteId: 'route-fast', fallbackOrder: ['route-good'] })).status, 200);
  const juraAfter = await (await jura('/api/chat/models', { cookie: juraCookie })).json();
  assert.deepEqual(juraAfter.models.map(model => [model.name, model.default]), [['Éclair', true]]);
});

test('POST /api/chat/threads refuses unavailable, context_incompatible, and disabled-connection requests without creating a thread', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const request = await tenant(t, { testOrigins: service.origin });
  const cookie = await login(request);

  // 1. No chat route configured -> 503 unavailable, no thread created.
  const noRoute = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour' } });
  assert.equal(noRoute.status, 503);
  assert.deepEqual(await noRoute.json(), { error: 'unavailable' });
  assert.deepEqual(await (await request('/api/chat/threads', { cookie })).json(), []);

  // 2. Route with default contextBytes (128 KiB) -> 503 context_incompatible for oversized first message, no thread created.
  await pushConnection(request, 'connexion-test-1', 'Service/clé', `${service.origin}/v1`, keys.a1);
  await pushAssignment(request, 'route-small-ctx', { connectionId: 'connexion-test-1', model: 'flash-v4', usage: 'chat', name: 'Standard', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });
  assert.equal((await chatSettings(request, { defaultRouteId: 'route-small-ctx', fallbackOrder: [] })).status, 200);
  const tooLong = await request('/api/chat/threads', { cookie, body: { message: 'é'.repeat(64_000) } });
  assert.equal(tooLong.status, 503);
  assert.deepEqual(await tooLong.json(), { error: 'context_incompatible' });
  assert.deepEqual(await (await request('/api/chat/threads', { cookie })).json(), []);

  // 3. Disabled inference connection -> 503 unavailable, no outbound call, no thread created.
  assert.equal((await request('/api/inference/connections/connexion-test-1/disable', { method: 'POST', auth: true })).status, 200);
  const disabled = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour' } });
  assert.equal(disabled.status, 503);
  assert.deepEqual(await disabled.json(), { error: 'unavailable' });
  assert.equal(service.received.length, 0);
  assert.deepEqual(await (await request('/api/chat/threads', { cookie })).json(), []);
});

test('legacy /api/models/catalogue endpoints and tables are removed', { timeout: 45_000, skip: !databaseUrl }, async t => {
  const request = await tenant(t, { testOrigins: '' });
  assert.equal((await request('/api/models/catalogue', { auth: true })).status, 404);
  assert.equal((await request('/api/models/catalogue', { auth: true, method: 'PUT', body: { approve: true } })).status, 404);
  const tables = await request.query("select to_regclass('gaia_model_catalogue') as cat, to_regclass('gaia_model_catalogue_approval') as approval");
  assert.deepEqual(tables, [{ cat: null, approval: null }]);
});

test('migrate drops pre-existing legacy gaia_model_catalogue tables idempotently', { timeout: 30_000, skip: !databaseUrl }, async t => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_dropcat_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${dbName}`;
  const dbPool = new pg.Pool({ connectionString: connection.href });
  dbPool.on('error', () => {});
  const db = new Kysely({ dialect: new PostgresDialect({ pool: dbPool }) });
  t.after(async () => {
    await db.destroy();
    await pool.query(`drop database ${dbName} with (force)`);
    await pool.end();
  });

  await dbPool.query(`
    create table gaia_model_catalogue (singleton boolean primary key check (singleton), catalogue jsonb not null);
    create table gaia_model_catalogue_approval (revision uuid primary key, catalogue jsonb not null);
  `);

  await migrate(db, origin, 'drop-legacy-catalogue-secret-32-chars');
  await migrate(db, origin, 'drop-legacy-catalogue-secret-32-chars');

  const { rows } = await dbPool.query(
    "select to_regclass('gaia_model_catalogue') as cat, to_regclass('gaia_model_catalogue_approval') as approval",
  );
  assert.deepEqual(rows, [{ cat: null, approval: null }]);
});
