// Fractional AI credits (ticket #216): debits are computed in exact sub-credit units (microcredits,
// 1e-6 credit) from the per-assignment tariffs in credits per million tokens, with no per-call ceiling.
// Caps, deduplication, 80% alerts, workspace isolation and interrupted-call settlement keep working with
// fractional amounts. The recipe runs without real keys or paid inference: synthetic services only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { fundFirstMember } from './credit-setup.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;
const provisionSecret = 'fractional-credits-provision-secret';
const authorization = `Bearer ${provisionSecret}`;
const origin = 'https://credits.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { testOrigins = '' } = {}) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_credits_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'fractional-credits-auth-secret-long',
      PROVISION_SECRET: provisionSecret, GAIA_TEST_INFERENCE_URL: '', GAIA_DEV_OPENROUTER_KEY: '',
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
  return {
    request,
    // Arrange billable usage through the real server-internal seam, as the chat adapter does.
    async accounting(work) {
      const { creditsStore } = await import('../dist/credits.js');
      const database = new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: connection.href }) }) });
      try { await work(creditsStore(database)); } finally { await database.destroy(); }
    },
    async prepare(text, parameters) {
      const tenantPool = new pg.Pool({ connectionString: connection.href });
      try { await tenantPool.query(text, parameters); } finally { await tenantPool.end(); }
    },
  };
}

async function login(t, { envelope = 100, limit = envelope } = {}) {
  const email = 'credits@example.test', password = 'Credits-fiction-2026';
  const invite = await t.request('/api/provision', { auth: true, body: { email, name: 'Fiction', logoUrl: '', color: '#315c49' } });
  assert.equal(invite.status, 200);
  const token = new URLSearchParams(new URL((await invite.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await t.request('/api/invitations/accept', { body: { token, password } })).status, 204);
  const session = await t.request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  const cycle = await fundFirstMember(t.request, cookie, { envelope, limit });
  return { cookie, ...cycle };
}

const admin = (t, cookie) => t.request('/api/admin/credits', { cookie }).then(response => response.json());
const own = (t, cookie) => t.request('/api/credits/me', { cookie }).then(response => response.json());

async function finished(t, cookie, id) {
  for (let i = 0; i < 200; i++) {
    const result = await (await t.request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Generation did not finish');
}

// A synthetic OpenAI-compatible service reporting exactly 1000 input tokens and no output.
async function syntheticService(t) {
  const received = [];
  const server = createServer(async (incoming, outgoing) => {
    let text = '';
    for await (const chunk of incoming) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    received.push({ url: incoming.url, authorization: incoming.headers.authorization, body });
    const model = body?.model;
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

async function pushConnection(t, id, label, endpoint, key) {
  assert.equal((await t.request(`/api/inference/connections/${id}`, { auth: true, method: 'PUT', body: { label, endpoint, key } })).status, 200);
}

async function pushAssignment(t, id, body) {
  assert.equal((await t.request(`/api/inference/routes/${id}`, { auth: true, method: 'PUT', body })).status, 200);
}

test('fractional usage accumulates exactly, with no per-call ceiling', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const space = await tenant(t);
  const { cookie, memberId } = await login(space);
  await space.accounting(async accounting => {
    const step = await accounting.startStep(memberId);
    // Two half-credit events: neither is rounded up, and together they consume exactly one credit.
    assert.deepEqual(await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 500_000 }), { charged: 0.5, exhausted: false });
    assert.deepEqual(await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 500_000 }), { charged: 0.5, exhausted: false });
  });
  const summary = await admin(space, cookie);
  assert.equal(summary.cycle.consumed, 1);
  assert.deepEqual(summary.byModel, [{ model: 'Modèle A', consumed: 1 }]);
  assert.equal(summary.members.find(({ id }) => id === memberId).consumed, 1);
  assert.equal((await own(space, cookie)).percentUsed, 1);
});

// Reference case (#216): at 500 AI credits per million input tokens (no output), two calls of 1,000
// input tokens consume together exactly 1 credit — 0.5 + 0.5, no per-call ceiling. No real key, no
// paid inference: a synthetic loopback service reports the usage.
test('two calls of 1000 input tokens at 500 credits per million consume exactly one credit', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const space = await tenant(t, { testOrigins: service.origin });
  const { cookie } = await login(space);
  await pushConnection(space, 'connexion-a-cle-1', 'A/clé 1', `${service.origin}/v1`, keys.a1);
  await pushAssignment(space, 'route-flash', { connectionId: 'connexion-a-cle-1', model: 'flash-v4', usage: 'chat', name: 'Flash', inputCreditsPerMillion: 500, outputCreditsPerMillion: 0 });
  let id;
  for (let call = 1; call <= 2; call++) {
    const sent = id
      ? await space.request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: `Appel ${call}` } })
      : await space.request('/api/chat/threads', { cookie, body: { message: `Appel ${call}` } });
    assert.equal(sent.status, 202, await sent.clone().text());
    if (!id) id = (await sent.json()).id;
    const view = await finished(space, cookie, id);
    assert.equal(view.status, 'complete', JSON.stringify(view));
    // After each call the debit is exactly half a credit: never rounded up to one.
    const summary = await admin(space, cookie);
    assert.equal(summary.cycle.consumed, call * 0.5);
    assert.equal(summary.byModel[0].consumed, call * 0.5);
    assert.equal((await own(space, cookie)).percentUsed, Math.floor(call * 0.5));
  }
  assert.equal(service.received.length, 2);
  const summary = await admin(space, cookie);
  assert.equal(summary.cycle.consumed, 1);
  assert.equal(summary.members[0].consumed, 1);
});

// Recette (#216): two spaces, Alpes and Jura, use the same pre-registered model B/clé 1/flash-v4 at two
// distinct tariffs. Each space's debit follows its own assignment tariffs, independently and fractionally:
// 1000 input tokens at 250/M = 0.25 credit on Alpes, at 750/M = 0.75 credit on Jura. No real key is used.
test('Alpes and Jura debit B/clé 1/flash-v4 fractionally at their own tariffs', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const serviceB = await syntheticService(t);
  const alpes = await tenant(t, { testOrigins: serviceB.origin });
  const jura = await tenant(t, { testOrigins: serviceB.origin });
  const alpesLogin = await login(alpes, { envelope: 3, limit: 3 });
  const juraLogin = await login(jura, { envelope: 3, limit: 3 });
  for (const space of [alpes, jura]) {
    await pushConnection(space, 'connexion-b-cle-1', 'B/clé 1', `${serviceB.origin}/v1`, keys.b1);
  }
  await pushAssignment(alpes, 'route-flash', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éclair des Alpes', inputCreditsPerMillion: 250, outputCreditsPerMillion: 500 });
  await pushAssignment(jura, 'route-flash', { connectionId: 'connexion-b-cle-1', model: 'flash-v4', usage: 'chat', name: 'Éclair du Jura', inputCreditsPerMillion: 750, outputCreditsPerMillion: 1500 });

  async function call(space, cookie) {
    const created = await space.request('/api/chat/threads', { cookie, body: { message: 'Bonjour' } });
    assert.equal(created.status, 202, await created.clone().text());
    const { id } = await created.json();
    const view = await finished(space, cookie, id);
    assert.equal(view.status, 'complete', JSON.stringify(view));
    const answer = view.messages.at(-1).model;
    assert.equal(answer.model, 'flash-v4');
    assert.equal(answer.connectionId, 'connexion-b-cle-1');
    return answer;
  }

  const alpesAnswer = await call(alpes, alpesLogin.cookie);
  assert.equal(alpesAnswer.inputCreditsPerMillion, 250);
  const alpesSummary = await admin(alpes, alpesLogin.cookie);
  assert.equal(alpesSummary.cycle.consumed, 0.25);
  assert.equal(alpesSummary.byModel[0].consumed, 0.25);
  assert.equal((await own(alpes, alpesLogin.cookie)).percentUsed, 8);

  const juraAnswer = await call(jura, juraLogin.cookie);
  assert.equal(juraAnswer.inputCreditsPerMillion, 750);
  const juraSummary = await admin(jura, juraLogin.cookie);
  assert.equal(juraSummary.cycle.consumed, 0.75);
  assert.equal(juraSummary.byModel[0].consumed, 0.75);
  assert.equal((await own(jura, juraLogin.cookie)).percentUsed, 25);

  // The Alpes debit did not leak into Jura's envelope, nor the reverse.
  assert.equal((await admin(alpes, alpesLogin.cookie)).cycle.consumed, 0.25);
  assert.equal(serviceB.received.length, 2);
  for (const received of serviceB.received) {
    assert.equal(received.authorization, `Bearer ${keys.b1}`);
    assert.equal(received.body.model, 'flash-v4');
  }
});

// Invariants under fractional debits: exact capping to the remaining balance (no leak, no overflow),
// event deduplication, and the 80% threshold — all in exact sub-credit units.
test('fractional usage is capped exactly, deduplicated, and crosses the 80% threshold', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const space = await tenant(t);
  const { cookie, memberId, cycleId } = await login(space, { envelope: 100, limit: 100 });
  const limit = (limits) => space.request('/api/admin/credits/limits', { method: 'PUT', cookie, body: { cycleId, limits } });
  await space.accounting(async accounting => {
    const step = await accounting.startStep(memberId);
    // 79.5 consumed of a 100 limit: no alert yet (5 × 79.5 < 4 × 100).
    assert.deepEqual(await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 79_500_000 }), { charged: 79.5, exhausted: false });
    assert.deepEqual(await own(space, cookie), { percentUsed: 79, exhausted: false, alerts: [] });
    // A replayed event returns the prior settlement without debiting again.
    const event = { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 400_000 };
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 0.4, exhausted: false });
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 0.4, exhausted: false });
    assert.equal((await admin(space, cookie)).cycle.consumed, 79.9);
    // The same event id with different data is refused.
    await assert.rejects(() => accounting.recordUsage(step, { ...event, weightedMicrocredits: 500_000 }), /already used for different usage/);
    // Reducing to 80 with 79.9 consumed crosses the individual 80% threshold exactly.
    assert.equal((await limit([{ memberId, previousLimit: 100, limit: 80 }])).status, 200);
    const personal = await own(space, cookie);
    assert.equal(personal.percentUsed, 99);
    assert.equal(personal.exhausted, false);
    assert.equal(personal.alerts.length, 1);
    assert.deepEqual((await admin(space, cookie)).alerts, [], 'the company envelope is not at its threshold yet');
    // The remaining 0.1 caps a larger fractional event exactly: no leak beyond the individual limit.
    const capped = { id: randomUUID(), model: 'Modèle B', weightedMicrocredits: 750_000 };
    assert.deepEqual(await accounting.recordUsage(step, capped), { charged: 0.1, exhausted: true });
    assert.deepEqual(await accounting.recordUsage(step, capped), { charged: 0.1, exhausted: true });
    assert.equal(await accounting.startStep(memberId), undefined, 'an exhausted individual limit authorizes no further step');
  });
  const summary = await admin(space, cookie);
  assert.equal(summary.cycle.consumed, 80);
  assert.deepEqual(summary.byModel, [{ model: 'Modèle A', consumed: 79.9 }, { model: 'Modèle B', consumed: 0.1 }]);
  assert.equal(summary.members.find(({ id }) => id === memberId).consumed, 80);
  assert.equal(summary.alerts.length, 1, 'the company envelope crossed 80% with the capped fractional debit');
  assert.equal((await own(space, cookie)).percentUsed, 100);
});

// A fractional settlement after expiry debits the authorizing cycle's remaining balance, never the next.
test('fractional usage completed after expiry settles once against the authorizing individual limit', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const space = await tenant(t);
  const { cookie, memberId, cycleId, startsOn, endsOn } = await login(space, { envelope: 100, limit: 1 });
  const nextId = randomUUID();
  await space.accounting(async accounting => {
    const step = await accounting.startStep(memberId);
    await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 600_000 });
    await space.prepare('UPDATE gaia_credit_cycle SET starts_on = $2::date - 28, ends_on = $2::date WHERE id = $1', [cycleId, startsOn]);
    await space.prepare('INSERT INTO gaia_credit_cycle (id, starts_on, ends_on, envelope) VALUES ($1, $2, $3, 100)', [nextId, startsOn, endsOn]);
    // 0.5 weighted against the 0.4 remaining of the authorizing cycle: charged exactly 0.4, once.
    const event = { id: randomUUID(), model: 'Modèle B', weightedMicrocredits: 500_000 };
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 0.4, exhausted: true });
    assert.deepEqual(await accounting.recordUsage(step, event), { charged: 0.4, exhausted: true });
  });
  const summary = await admin(space, cookie);
  assert.equal(summary.cycle.id, nextId);
  assert.equal(summary.cycle.consumed, 0);
  assert.deepEqual(summary.byModel, []);
  assert.equal((await own(space, cookie)).percentUsed, 0);
});

test('shared envelope works without limits, and optional limits cap without reserving', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const space = await tenant(t);
  const { cookie, memberId, cycleId } = await login(space, { envelope: 10, limit: null });
  // Removed allocation endpoints return 404.
  assert.equal((await space.request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, limits: [] } })).status, 404);
  assert.equal((await space.request('/api/admin/credits/next-allocations', { method: 'PUT', cookie, body: { cycleId, limits: [] } })).status, 404);
  assert.deepEqual(await own(space, cookie), { percentUsed: null, exhausted: false, alerts: [] });

  await space.accounting(async accounting => {
    const step = await accounting.startStep(memberId);
    assert.ok(step, 'member without individual limit can start immediately on the shared envelope');
    // Consume 8 of 10: triggers company 80% alert, never an individual alert when limit is null.
    assert.deepEqual(await accounting.recordUsage(step, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 8_000_000 }), { charged: 8, exhausted: false });
    assert.deepEqual(await own(space, cookie), { percentUsed: null, exhausted: false, alerts: [] });
    assert.equal((await admin(space, cookie)).alerts.length, 1);

    // Lowering limit below consumed (5 < 8) is allowed, blocks immediately, and caps in-flight debit at 0.
    const inFlight = await accounting.startStep(memberId);
    assert.ok(inFlight);
    assert.equal((await space.request('/api/admin/credits/limits', {
      method: 'PUT', cookie, body: { cycleId, limits: [{ memberId, previousLimit: null, limit: 5 }] },
    })).status, 200);
    const overLimit = await own(space, cookie);
    assert.equal(overLimit.percentUsed, 100);
    assert.equal(overLimit.exhausted, true);
    assert.equal(overLimit.alerts.length, 1);
    assert.equal(await accounting.startStep(memberId), undefined);
    assert.deepEqual(await accounting.recordUsage(inFlight, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 1_000_000 }), { charged: 0, exhausted: true });

    // Setting limit to 0 yields percentUsed: null and exhausted: true.
    assert.equal((await space.request('/api/admin/credits/limits', {
      method: 'PUT', cookie, body: { cycleId, limits: [{ memberId, previousLimit: 5, limit: 0 }] },
    })).status, 200);
    assert.equal((await own(space, cookie)).percentUsed, null);
    assert.equal((await own(space, cookie)).exhausted, true);

    // Raising limit above envelope (20 > 10) is allowed; debit is still capped by company remaining (2).
    assert.equal((await space.request('/api/admin/credits/limits', {
      method: 'PUT', cookie, body: { cycleId, limits: [{ memberId, previousLimit: 0, limit: 20 }] },
    })).status, 200);
    assert.deepEqual(await own(space, cookie), { percentUsed: 40, exhausted: false, alerts: overLimit.alerts });
    const cappedStep = await accounting.startStep(memberId);
    assert.deepEqual(await accounting.recordUsage(cappedStep, { id: randomUUID(), model: 'Modèle A', weightedMicrocredits: 5_000_000 }), { charged: 2, exhausted: true });
    assert.equal((await own(space, cookie)).exhausted, true);
    assert.equal(await accounting.startStep(memberId), undefined);
  });
});
