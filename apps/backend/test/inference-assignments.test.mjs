// A pushed chat assignment (ticket #212): the tenant instance stores the usage, the local displayed name and
// two independent tariffs in AI credits per million tokens, and subsequent chat calls go through the pushed
// connection to the exact pre-registered model — even with no development inference configured. Every call
// traces the connection, the model actually called and the applied tariffs, with no silent substitution.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { fundFirstMember } from './credit-setup.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer assignment-fixture-provision-secret';
const origin = 'https://assignment.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { testOrigins }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_assign_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'assignment-fixture-auth-secret-long',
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
  return (path, { body, auth, cookie, method = body ? 'POST' : 'GET' } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal: AbortSignal.timeout(10_000), headers: { origin, ...(auth ? { authorization } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function login(request) {
  const email = 'assign@example.test', password = 'Assign-fiction-2026';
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
  for (let i = 0; i < 200; i++) {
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

test('a pushed chat assignment is stored with its usage, local name and two independent tariffs', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const request = await tenant(t, { testOrigins: service.origin });
  await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${service.origin}/v1`, keys.a1);
  const stored = await pushAssignment(request, 'route-good', {
    connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good',
    inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500,
  });
  assert.equal(stored.usage, 'chat');
  assert.equal(stored.name, 'Good');
  assert.equal(stored.inputCreditsPerMillion, 500);
  assert.equal(stored.outputCreditsPerMillion, 1500);
  assert.equal(stored.connectionId, 'connexion-a-cle-1');
  assert.equal(stored.model, 'beta-v3');
  // The applied state is returned without the key.
  assert.equal(Object.hasOwn(stored, 'key'), false);
  const read = await (await request('/api/inference/routes/route-good', { auth: true })).json();
  assert.equal(read.name, 'Good');
  assert.equal(read.inputCreditsPerMillion, 500);
  assert.equal(Object.hasOwn(read, 'key'), false);
  assert.equal(Object.hasOwn(read, 'contextWindow'), false);
  assert.equal(Object.hasOwn(read, 'maxOutputTokens'), false);

  // Pushing with contextWindow and maxOutputTokens persists, returns, lists, and can later omit them.
  const limited = await pushAssignment(request, 'route-limited', {
    connectionId: 'connexion-a-cle-1', model: 'alpha-v2', usage: 'chat', name: 'Limited',
    inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
    contextWindow: 131_072, maxOutputTokens: 8_192,
  });
  assert.equal(limited.contextWindow, 131_072);
  assert.equal(limited.maxOutputTokens, 8_192);
  const readLimited = await (await request('/api/inference/routes/route-limited', { auth: true })).json();
  assert.equal(readLimited.contextWindow, 131_072);
  assert.equal(readLimited.maxOutputTokens, 8_192);
  const listed = (await (await request('/api/inference/routes', { auth: true })).json()).routes;
  assert.equal(listed.find(route => route.id === 'route-limited')?.contextWindow, 131_072);
  assert.equal(listed.find(route => route.id === 'route-limited')?.maxOutputTokens, 8_192);
  assert.equal(Object.hasOwn(listed.find(route => route.id === 'route-good'), 'contextWindow'), false);

  // Updating without limits clears them cleanly (omitted when null).
  const cleared = await pushAssignment(request, 'route-limited', {
    connectionId: 'connexion-a-cle-1', model: 'alpha-v2', usage: 'chat', name: 'Limited',
    inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
  });
  assert.equal(Object.hasOwn(cleared, 'contextWindow'), false);
  assert.equal(Object.hasOwn(cleared, 'maxOutputTokens'), false);

  // Invalid limits (zero, negative, non-integer, null, string) are rejected with 400 invalid_request.
  for (const invalid of [
    { contextWindow: 0 },
    { contextWindow: -1 },
    { contextWindow: 1.5 },
    { contextWindow: null },
    { contextWindow: '128000' },
    { maxOutputTokens: 0 },
    { maxOutputTokens: -100 },
    { maxOutputTokens: 4096.5 },
    { maxOutputTokens: null },
  ]) {
    const bad = await request('/api/inference/routes/route-invalid-limit', {
      auth: true, method: 'PUT',
      body: {
        connectionId: 'connexion-a-cle-1', model: 'alpha-v2', usage: 'chat', name: 'Invalid',
        inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, ...invalid,
      },
    });
    assert.equal(bad.status, 400, JSON.stringify(invalid));
    assert.equal((await bad.json()).error, 'invalid_request');
  }
});

test('chat calls go through the pushed connection to the exact model, with no development inference configured', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t);
  // Only the stored assignments drive inference.
  const request = await tenant(t, { testOrigins: [serviceA, serviceB].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${serviceA.origin}/v1`, keys.a1);
  await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  await pushAssignment(request, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 });

  // The chat catalogue lists the stored chat assignments by their local names.
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  const good = models.find(model => model.name === 'Good');
  const fast = models.find(model => model.name === 'Fast');
  assert.ok(good && fast, JSON.stringify(models));

  const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour', model: good.id } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const view = await finished(request, cookie, id);
  assert.equal(view.status, 'complete', JSON.stringify(view));
  assert.equal(serviceA.received.length, 1);
  assert.equal(serviceA.received[0].authorization, `Bearer ${keys.a1}`);
  assert.equal(serviceA.received[0].body.model, 'beta-v3');
  assert.equal(serviceB.received.length, 0);
  const answer = view.messages.at(-1).model;
  assert.equal(answer.model, 'beta-v3');
  assert.equal(answer.connectionId, 'connexion-a-cle-1');
  assert.equal(answer.connectionLabel, 'A/clé 1');
  assert.equal(answer.inputCreditsPerMillion, 500);
  assert.equal(answer.outputCreditsPerMillion, 1500);

  // The other assignment goes through its own connection to its own model and tariffs.
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Encore', model: fast.id } })).status, 202);
  const second = await finished(request, cookie, id);
  assert.equal(second.status, 'complete', JSON.stringify(second));
  assert.equal(serviceB.received.length, 1);
  assert.equal(serviceB.received[0].authorization, `Bearer ${keys.b1}`);
  assert.equal(serviceB.received[0].body.model, 'flash-v4');
  assert.equal(serviceA.received.length, 1);
  const secondAnswer = second.messages.at(-1).model;
  assert.equal(secondAnswer.model, 'flash-v4');
  assert.equal(secondAnswer.connectionId, 'connexion-b-cle-1');
  assert.equal(secondAnswer.inputCreditsPerMillion, 100);
  assert.equal(secondAnswer.outputCreditsPerMillion, 200);
});

test('a service that reports another model is refused, with no silent substitution', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const substituted = await syntheticService(t, { reportedModel: 'autre-modele' });
  const request = await tenant(t, { testOrigins: substituted.origin });
  const cookie = await login(request);
  await pushConnection(request, 'connexion-a-cle-1', 'A/clé 1', `${substituted.origin}/v1`, keys.a1);
  await pushAssignment(request, 'route-good', { connectionId: 'connexion-a-cle-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 });
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  const good = models.find(model => model.name === 'Good');
  const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour', model: good.id } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const view = await finished(request, cookie, id);
  assert.equal(view.status, 'error', JSON.stringify(view));
  assert.equal(substituted.received.length, 1, 'no second attempt after an unapproved reported model');
});

// Recette (#212): two spaces, Alpes and Jura, reuse the same pre-registered model B/clé 1/flash-v4 under
// different local names and different tariffs. Each space's chat calls go through that connection to that
// exact model, and each space's debit follows its own tariffs, independently.
test('Alpes and Jura reuse B/clé 1/flash-v4 under different names and tariffs, each debited independently', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const serviceB = await syntheticService(t);
  const testOrigins = serviceB.origin;
  const alpes = await tenant(t, { testOrigins });
  const jura = await tenant(t, { testOrigins });
  const alpesCookie = await login(alpes);
  const juraCookie = await login(jura);
  for (const request of [alpes, jura]) {
    await pushConnection(request, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  }
  // Alpes: flash-v4 as « Fast », 10000 / 20000 credits per million. Jura: the same model as « Éclair »,
  // 50000 / 100000 — another name and another tariff for the same pre-registered model.
  await pushAssignment(alpes, 'route-fast', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 10_000, outputCreditsPerMillion: 20_000 });
  await pushAssignment(jura, 'route-eclair', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éclair', inputCreditsPerMillion: 50_000, outputCreditsPerMillion: 100_000 });

  async function chat(request, cookie, name) {
    const { models } = await (await request('/api/chat/models', { cookie })).json();
    const chosen = models.find(model => model.name === name);
    assert.ok(chosen, `assignment ${name} present`);
    const created = await request('/api/chat/threads', { cookie, body: { message: 'Bonjour', model: chosen.id } });
    assert.equal(created.status, 202, await created.clone().text());
    const { id } = await created.json();
    const view = await finished(request, cookie, id);
    assert.equal(view.status, 'complete', JSON.stringify(view));
    return view.messages.at(-1).model;
  }

  const alpesAnswer = await chat(alpes, alpesCookie, 'Fast');
  assert.equal(alpesAnswer.model, 'flash-v4');
  assert.equal(alpesAnswer.connectionId, 'connexion-b-cle-1');
  assert.equal(alpesAnswer.connectionLabel, 'B/clé 1');
  assert.equal(alpesAnswer.name, 'Fast');
  assert.equal(alpesAnswer.inputCreditsPerMillion, 10_000);
  assert.equal(alpesAnswer.outputCreditsPerMillion, 20_000);

  const juraAnswer = await chat(jura, juraCookie, 'Éclair');
  assert.equal(juraAnswer.model, 'flash-v4');
  assert.equal(juraAnswer.connectionId, 'connexion-b-cle-1');
  assert.equal(juraAnswer.name, 'Éclair');
  assert.equal(juraAnswer.inputCreditsPerMillion, 50_000);
  assert.equal(juraAnswer.outputCreditsPerMillion, 100_000);

  // Both calls reached the same connection with its key and the exact model; the service was asked twice.
  assert.equal(serviceB.received.length, 2);
  for (const call of serviceB.received) {
    assert.equal(call.authorization, `Bearer ${keys.b1}`);
    assert.equal(call.body.model, 'flash-v4');
  }
  // Each space is debited by its own tariffs: 1000 input tokens at 10000/M = 10 credits on Alpes,
  // 1000 at 50000/M = 50 credits on Jura, independently.
  assert.equal((await (await alpes('/api/credits/me', { cookie: alpesCookie })).json()).percentUsed, 1);
  assert.equal((await (await jura('/api/credits/me', { cookie: juraCookie })).json()).percentUsed, 5);
});