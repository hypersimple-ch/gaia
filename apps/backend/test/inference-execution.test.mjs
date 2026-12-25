import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { privateChat } from '../dist/chat.js';
import { creditsStore } from '../dist/credits.js';
import { InferenceError, inferenceStore } from '../dist/inference.js';
import { migrate } from '../dist/migrate.js';
import { tenantStore } from '../dist/store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'https://execution.example.test';
const instanceSecret = 'execution-fixture-auth-secret-long';

async function setupSpace(t, transport) {
  assert.ok(databaseUrl, 'Set TEST_DATABASE_URL to run inference execution tests');
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_exec_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${dbName}`;
  const dbPool = new pg.Pool({ connectionString: connection.href });
  dbPool.on('error', () => {});
  const db = new Kysely({ dialect: new PostgresDialect({ pool: dbPool }) });
  t.after(async () => {
    await db.destroy();
    await pool.query(`drop database ${dbName}`);
    await pool.end();
  });
  await migrate(db, origin, instanceSecret);

  const store = tenantStore(db, origin, instanceSecret);
  const invitation = await store.provision({
    name: 'Alpes', color: '#315c49', email: 'ada@example.test',
  });
  assert.ok(invitation);
  const token = new URLSearchParams(new URL(invitation.invitationUrl).hash.slice(1)).get('token');
  const userId = await store.accept(token, 'Alpes-passphrase-2026');
  assert.ok(typeof userId === 'string' && userId.length > 0);

  const credits = creditsStore(db);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate()));
  const endsOn = nextMonth.toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 100 });

  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  return { db, userId, credits, inference };
}

function sseResponse(events) {
  const payload = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(payload, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

test('executeStep records usage under route.name in admin byModel while keeping full technical tuple in model_attempt', { skip: !databaseUrl }, async t => {
  const requests = [];
  const transport = {
    async send(req) {
      requests.push(req);
      const body = JSON.parse(req.body);
      return sseResponse([
        { id: `gen-${requests.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Bonjour' }, finish_reason: null }] },
        { id: `gen-${requests.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 0 } },
      ]);
    },
  };
  const { db, userId, credits, inference } = await setupSpace(t, transport);

  assert.equal(typeof await inference.pushConnection('conn-shared', {
    label: 'B/clé 1', endpoint: 'https://service-b.example.test/v1', key: 'cle-de-test-B-1-0123456789',
  }), 'object');
  assert.equal(typeof await inference.pushRoute('route-fast', {
    connectionId: 'conn-shared', model: 'flash-v4', usage: 'chat', name: 'Fast',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
  }), 'object');
  assert.equal(typeof await inference.pushRoute('route-eco', {
    connectionId: 'conn-shared', model: 'flash-v4', usage: 'chat', name: 'Éco',
    inputCreditsPerMillion: 250_000, outputCreditsPerMillion: 500_000,
  }), 'object');

  const fastStep = await inference.executeStep({
    userId, usage: 'chat', routeId: 'route-fast',
    body: { stream: true, messages: [{ role: 'user', content: 'Salut' }] },
  });
  assert.equal('key' in fastStep.route, false);
  assert.equal('secret' in fastStep.route, false);
  assert.equal(JSON.stringify(fastStep.route).includes('cle-de-test-B-1-0123456789'), false);
  await fastStep.response.text();
  const fastSettled = await fastStep.settled;
  assert.equal('key' in fastSettled.route, false);
  assert.equal('secret' in fastSettled.route, false);
  assert.equal(fastSettled.charged, 10);

  const ecoStep = await inference.executeStep({
    userId, usage: 'chat', routeId: 'route-eco',
    body: { stream: true, messages: [{ role: 'user', content: 'Salut' }] },
  });
  await ecoStep.response.text();
  const ecoSettled = await ecoStep.settled;
  assert.equal(ecoSettled.charged, 2.5);

  const summary = await credits.adminView(userId);
  assert.deepEqual(summary.byModel, [
    { model: 'Fast', consumed: 10 },
    { model: 'Éco', consumed: 2.5 },
  ]);

  const attempts = (await sql`select id, trace, generation_id, reported_model from gaia_chat.model_attempt order by occurred_at`.execute(db)).rows;
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].trace.id, 'route-fast');
  assert.equal(attempts[0].trace.name, 'Fast');
  assert.equal(attempts[0].trace.model, 'flash-v4');
  assert.equal(attempts[0].trace.connectionId, 'conn-shared');
  assert.equal(attempts[0].trace.inputCreditsPerMillion, 1_000_000);
  assert.equal(attempts[0].generation_id, 'gen-1');
  assert.equal(attempts[0].reported_model, 'flash-v4');

  assert.equal(attempts[1].trace.id, 'route-eco');
  assert.equal(attempts[1].trace.name, 'Éco');
  assert.equal(attempts[1].trace.model, 'flash-v4');
  assert.equal(attempts[1].trace.inputCreditsPerMillion, 250_000);
  assert.equal(attempts[1].generation_id, 'gen-2');
  assert.equal(attempts[1].reported_model, 'flash-v4');
});

test('executeStep refuses substitution without fallback or billing, and retries chat only in fallbackOrder on 429/5xx/network failure', { skip: !databaseUrl }, async t => {
  let mode = 'substitute';
  const calls = [];
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      calls.push({ endpoint: req.endpoint, model: body.model });
      if (mode === 'substitute') {
        return sseResponse([
          { id: 'gen-sub', object: 'chat.completion.chunk', created: 1, model: 'hijacked-model', choices: [{ index: 0, delta: { content: 'Bad' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        ]);
      }
      if (mode === 'fallback') {
        if (body.model === 'primary-v1') return new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429, headers: { 'content-type': 'application/json' } });
        if (body.model === 'reserve-1-v1') throw new TypeError('network down');
        return sseResponse([
          { id: 'gen-fb', object: 'chat.completion.chunk', created: 1, model: 'reserve-2-v1', choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 0 } },
        ]);
      }
      return new Response(JSON.stringify({ error: { message: 'unavailable' } }), { status: 503, headers: { 'content-type': 'application/json' } });
    },
  };
  const { db, userId, credits, inference } = await setupSpace(t, transport);

  assert.equal(typeof await inference.pushConnection('conn-alpha', { label: 'A', endpoint: 'https://service-a.example.test/v1', key: 'cle-de-test-A-1-0123456789' }), 'object');
  assert.equal(typeof await inference.pushRoute('route-primary', { connectionId: 'conn-alpha', model: 'primary-v1', usage: 'chat', name: 'Primary', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-res-1', { connectionId: 'conn-alpha', model: 'reserve-1-v1', usage: 'chat', name: 'Reserve 1', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-res-2', { connectionId: 'conn-alpha', model: 'reserve-2-v1', usage: 'chat', name: 'Reserve 2', inputCreditsPerMillion: 500_000, outputCreditsPerMillion: 500_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-cond', { connectionId: 'conn-alpha', model: 'cond-v1', usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-memo', { connectionId: 'conn-alpha', model: 'mem-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushChatSettings({ defaultRouteId: 'route-primary', fallbackOrder: ['route-res-1', 'route-res-2'] }), 'object');

  // 1. Substitution is refused mid-stream without fallback and without billing.
  const subStep = await inference.executeStep({
    userId, usage: 'chat', routeId: 'route-primary',
    body: { stream: true, messages: [{ role: 'user', content: 'Hi' }] },
  });
  await assert.rejects(() => subStep.response.text(), err => err instanceof InferenceError && err.kind === 'model_substituted');
  const subSettled = await subStep.settled;
  assert.equal(subSettled.substituted, true);
  assert.equal(subSettled.charged, 0);
  assert.deepEqual(calls.map(c => c.model), ['primary-v1']);
  assert.equal((await credits.adminView(userId)).cycle.consumed, 0);

  // 2. Fallback order on 429 -> network failure -> success, with separate model_attempt rows.
  mode = 'fallback';
  calls.length = 0;
  const fbStep = await inference.executeStep({
    userId, usage: 'chat', routeId: 'route-primary',
    body: { stream: true, messages: [{ role: 'user', content: 'Hi' }] },
  });
  assert.equal(fbStep.fallback, true);
  assert.equal(fbStep.route.name, 'Reserve 2');
  await fbStep.response.text();
  const fbSettled = await fbStep.settled;
  assert.equal(fbSettled.charged, 2);
  assert.deepEqual(calls.map(c => c.model), ['primary-v1', 'reserve-1-v1', 'reserve-2-v1']);
  assert.deepEqual((await credits.adminView(userId)).byModel, [{ model: 'Reserve 2', consumed: 2 }]);

  // 3. Condensation and memory never fall back on 503.
  mode = 'fail-503';
  for (const usage of ['condensation', 'memory']) {
    calls.length = 0;
    const auxStep = await inference.executeStep({
      userId, usage,
      body: { stream: false, messages: [{ role: 'user', content: 'Aux' }] },
    });
    assert.equal(auxStep.response.status, 503);
    assert.equal(calls.length, 1);
  }

  const attempts = (await sql`select trace->>'id' as route_id, reported_model from gaia_chat.model_attempt order by occurred_at`.execute(db)).rows;
  assert.deepEqual(attempts, [
    { route_id: 'route-primary', reported_model: 'hijacked-model' },
    { route_id: 'route-primary', reported_model: null },
    { route_id: 'route-res-1', reported_model: null },
    { route_id: 'route-res-2', reported_model: 'reserve-2-v1' },
    { route_id: 'route-cond', reported_model: null },
    { route_id: 'route-memo', reported_model: null },
  ]);
});

test('multi-step turn checks credit balance before each step and stops at cap without another transport call', { skip: !databaseUrl }, async t => {
  let transportCalls = 0;
  const transport = {
    async send(req) {
      transportCalls++;
      const body = JSON.parse(req.body);
      return sseResponse([
        { id: `step-${transportCalls}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: 'Étape 1 partielle.' }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 0 } },
      ]);
    },
  };
  const { db, userId, credits, inference } = await setupSpace(t, transport);
  const { cycle } = await credits.adminView(userId);
  await credits.setLimits(userId, { cycleId: cycle.id, limits: [{ memberId: userId, previousLimit: null, limit: 10 }] });

  assert.equal(typeof await inference.pushConnection('conn-alpha', { label: 'A', endpoint: 'https://service-a.example.test/v1', key: 'cle-de-test-A-1-0123456789' }), 'object');
  assert.equal(typeof await inference.pushRoute('route-alpha', { connectionId: 'conn-alpha', model: 'alpha-v1', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');

  // Step 1 succeeds, produces partial result, and exhausts the 10-credit limit.
  const step1 = await inference.executeStep({
    userId, usage: 'chat', routeId: 'route-alpha',
    body: { stream: true, messages: [{ role: 'user', content: 'Multi-step' }] },
  });
  const text1 = await step1.response.text();
  assert.match(text1, /Étape 1 partielle\./);
  const settled1 = await step1.settled;
  assert.equal(settled1.charged, 10);
  assert.equal(settled1.exhausted, true);

  // Step 2 checks balance before calling transport and stops immediately.
  await assert.rejects(
    () => inference.executeStep({
      userId, usage: 'chat', routeId: 'route-alpha',
      body: { stream: true, messages: [{ role: 'user', content: 'Multi-step' }, { role: 'assistant', content: 'Étape 1 partielle.' }, { role: 'tool', content: 'done' }] },
    }),
    err => err instanceof InferenceError && err.kind === 'credits_exhausted',
  );
  assert.equal(transportCalls, 1);
  assert.equal((await credits.ownView(userId)).exhausted, true);
  assert.equal((await sql`select count(*)::int as c from gaia_chat.model_attempt`.execute(db)).rows[0].c, 1);
});

test('disableConnection aborts all active chat, condensation and memory calls on that connection and leaves other connections untouched', { skip: !databaseUrl }, async t => {
  const activeSignals = new Map();
  let releaseB;
  const heldB = new Promise(resolve => { releaseB = resolve; });
  const transport = {
    send(req) {
      const body = JSON.parse(req.body);
      if (body.model === 'model-b') {
        return heldB.then(() => sseResponse([
          { id: 'gen-b', object: 'chat.completion.chunk', created: 1, model: 'model-b', choices: [{ index: 0, delta: { content: 'OK B' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 0 } },
        ]));
      }
      return new Promise((_resolve, reject) => {
        activeSignals.set(body.model, req.signal);
        req.signal.addEventListener('abort', () => reject(req.signal.reason), { once: true });
      });
    },
  };
  const { userId, inference } = await setupSpace(t, transport);

  assert.equal(typeof await inference.pushConnection('conn-alpha', { label: 'A', endpoint: 'https://service-a.example.test/v1', key: 'cle-de-test-A-1-0123456789' }), 'object');
  assert.equal(typeof await inference.pushConnection('conn-bravo', { label: 'B', endpoint: 'https://service-b.example.test/v1', key: 'cle-de-test-B-1-0123456789' }), 'object');
  assert.equal(typeof await inference.pushRoute('route-chat-a', { connectionId: 'conn-alpha', model: 'model-chat-a', usage: 'chat', name: 'Chat A', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-cond-a', { connectionId: 'conn-alpha', model: 'model-cond-a', usage: 'condensation', name: 'Cond A', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-mem-a', { connectionId: 'conn-alpha', model: 'model-mem-a', usage: 'memory', name: 'Mem A', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');
  assert.equal(typeof await inference.pushRoute('route-chat-b', { connectionId: 'conn-bravo', model: 'model-b', usage: 'chat', name: 'Chat B', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000 }), 'object');

  const callChatA = inference.executeStep({ userId, usage: 'chat', routeId: 'route-chat-a', body: { stream: true, messages: [{ role: 'user', content: '1' }] } });
  const callCondA = inference.executeStep({ userId, usage: 'condensation', body: { stream: true, messages: [{ role: 'user', content: '2' }] } });
  const callMemA = inference.executeStep({ userId, usage: 'memory', body: { stream: true, messages: [{ role: 'user', content: '3' }] } });
  const callChatB = inference.executeStep({ userId, usage: 'chat', routeId: 'route-chat-b', body: { stream: true, messages: [{ role: 'user', content: '4' }] } });

  for (let i = 0; i < 1000 && activeSignals.size < 3; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(activeSignals.size, 3);

  const disabled = await inference.disableConnection('conn-alpha');
  assert.notEqual(disabled, 'not_found');
  assert.equal(disabled.id, 'conn-alpha');
  assert.ok(disabled.disabledAt);
  assert.equal(disabled.aborted, 3);

  for (const pending of [callChatA, callCondA, callMemA]) {
    await assert.rejects(() => pending, err => err instanceof InferenceError && err.kind === 'connection_disabled');
  }
  releaseB();
  const stepB = await callChatB;
  await stepB.response.text();
  assert.equal((await stepB.settled).charged, 1);
});

test('in-process tenantApp + privateChat with in-memory transport bills by displayed name and cancels active chat via disableConnection', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_e2e_mem_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${dbName}`;
  const dbPool = new pg.Pool({ connectionString: connection.href });
  dbPool.on('error', () => {});
  const db = new Kysely({ dialect: new PostgresDialect({ pool: dbPool }) });

  let holdStream = false;
  let releaseStream;
  let partialSent;
  const partialSignal = new Promise(resolve => { partialSent = resolve; });
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      if (holdStream) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const chunk = (choices, usage) => controller.enqueue(encoder.encode(
              `data: ${JSON.stringify({ id: 'gen-hold', object: 'chat.completion.chunk', created: 1, model: body.model, choices, usage })}\n\n`,
            ));
            chunk([{ index: 0, delta: { role: 'assistant', content: 'Texte partiel conservé.' }, finish_reason: null }]);
            chunk([], { prompt_tokens: 4, completion_tokens: 2 });
            partialSent();
            releaseStream = () => {
              try {
                chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                controller.close();
              } catch { /* already aborted */ }
            };
            req.signal.addEventListener('abort', () => {
              try { controller.error(req.signal.reason); } catch { /* ignore */ }
            }, { once: true });
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return sseResponse([
        { id: `gen-${body.model}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Réponse en mémoire.' }, finish_reason: null }] },
        { id: `gen-${body.model}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 0 } },
      ]);
    },
  };

  await migrate(db, origin, instanceSecret);
  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  const chat = privateChat(db, connection.href, { credits, inference });
  t.after(async () => {
    await chat.close();
    await db.destroy();
    await pool.query(`drop database ${dbName}`);
    await pool.end();
  });
  await chat.start();
  const provisionSecret = 'in-memory-provision-secret';
  const authHeader = `Bearer ${provisionSecret}`;
  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, chat, { credits, inference });

  const request = (path, { method, body, auth, cookie } = {}) => app.request(`${origin}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      origin,
      ...(auth ? { authorization: authHeader } : {}),
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const email = 'mem@example.test';
  const password = 'Memory-passphrase-2026';
  const inv = await request('/api/provision', { auth: true, body: { name: 'Alpes', color: '#315c49', email } });
  assert.equal(inv.status, 200);
  const token = new URLSearchParams(new URL((await inv.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { body: { token, password } })).status, 204);
  const session = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().map(v => v.split(';', 1)[0]).join('; ');

  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  assert.equal((await request('/api/credits/initialize', { auth: true, body: { startsOn, endsOn, envelope: 100 } })).status, 200);

  assert.equal((await request('/api/inference/connections/conn-shared', {
    method: 'PUT', auth: true, body: { label: 'B/clé 1', endpoint: 'https://service-b.example.test/v1', key: 'cle-de-test-B-1-0123456789' },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-fast', {
    method: 'PUT', auth: true, body: { connectionId: 'conn-shared', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-eco', {
    method: 'PUT', auth: true, body: { connectionId: 'conn-shared', model: 'flash-v4', usage: 'chat', name: 'Éco', inputCreditsPerMillion: 200_000, outputCreditsPerMillion: 400_000 },
  })).status, 200);

  const waitDone = async id => {
    for (let i = 0; i < 200; i++) {
      const snap = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
      if (snap.status !== 'running') return snap;
      await new Promise(r => setTimeout(r, 25));
    }
    assert.fail('Chat run did not finish');
  };

  // Call Fast then Éco (same pre-registered model, different displayed names and tariffs).
  const first = await request('/api/chat/threads', { cookie, body: { message: 'Un', model: 'route-fast' } });
  assert.equal(first.status, 202);
  const { id } = await first.json();
  assert.equal((await waitDone(id)).status, 'complete');

  const second = await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Deux', model: 'route-eco' } });
  assert.equal(second.status, 202);
  assert.equal((await waitDone(id)).status, 'complete');

  const summary = await (await request('/api/admin/credits', { cookie })).json();
  assert.deepEqual(summary.byModel, [
    { model: 'Fast', consumed: 10 },
    { model: 'Éco', consumed: 2 },
  ]);

  // Hold a streaming chat call, disable its connection via HTTP, and verify partial output is preserved.
  holdStream = true;
  const third = await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Trois', model: 'route-fast' } });
  assert.equal(third.status, 202);
  await partialSignal;
  for (let i = 0; i < 100; i++) {
    const snap = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (snap.messages.at(-1)?.text?.includes('Texte partiel conservé.')) break;
    await new Promise(r => setTimeout(r, 20));
  }
  const disabled = await (await request('/api/inference/connections/conn-shared/disable', { method: 'POST', auth: true })).json();
  assert.equal(disabled.aborted, 1);
  releaseStream?.();
  const stopped = await waitDone(id);
  assert.equal(stopped.status, 'stopped');
  assert.match(stopped.messages.at(-1).text, /Texte partiel conservé\./);
});

test('admitChatTurn exposes stored contextWindow and maxOutputTokens without keys, pushRoute rejects non-finite/non-positive limits, and migrateInferenceRouteLimits is idempotent', { skip: !databaseUrl }, async t => {
  const { db, userId, inference } = await setupSpace(t, { async send() { throw new Error('unused'); } });

  assert.equal(typeof await inference.pushConnection('conn-limits', {
    label: 'Limits', endpoint: 'https://service-a.example.test/v1', key: 'cle-de-test-A-1-0123456789',
  }), 'object');

  // Non-finite, non-integer, <= 0, and overflow values are refused directly by pushRoute.
  for (const bad of [
    { contextWindow: 0 },
    { contextWindow: -1 },
    { contextWindow: 1.5 },
    { contextWindow: Number.NaN },
    { contextWindow: Number.POSITIVE_INFINITY },
    { maxOutputTokens: 0 },
    { maxOutputTokens: -10 },
    { maxOutputTokens: Number.NEGATIVE_INFINITY },
    { maxOutputTokens: 2_147_483_648 },
  ]) {
    const res = await inference.pushRoute('route-bad', {
      connectionId: 'conn-limits', model: 'alpha-v2', usage: 'chat', name: 'Bad',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, ...bad,
    });
    assert.equal(res, 'invalid_request', JSON.stringify(bad));
  }

  const withLimits = await inference.pushRoute('route-with-limits', {
    connectionId: 'conn-limits', model: 'alpha-v2', usage: 'chat', name: 'Alpha',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200,
    contextWindow: 262_144, maxOutputTokens: 8_192,
  });
  assert.equal(typeof withLimits, 'object');
  const admittedWith = await inference.admitChatTurn({
    userId,
    requestedModel: 'route-with-limits',
    systemInstructions: 'Test',
    currentRequest: 'Bonjour',
    history: [],
  });
  assert.equal(admittedWith.ok, true);
  assert.equal(admittedWith.admission.route.contextWindow, 262_144);
  assert.equal(admittedWith.admission.route.maxOutputTokens, 8_192);
  assert.equal('key' in admittedWith.admission.route, false);
  assert.equal('secret' in admittedWith.admission.route, false);

  const withoutLimits = await inference.pushRoute('route-no-limits', {
    connectionId: 'conn-limits', model: 'beta-v3', usage: 'chat', name: 'Beta',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200,
  });
  assert.equal(typeof withoutLimits, 'object');
  const admittedWithout = await inference.admitChatTurn({
    userId,
    requestedModel: 'route-no-limits',
    systemInstructions: 'Test',
    currentRequest: 'Bonjour',
    history: [],
  });
  assert.equal(admittedWithout.ok, true);
  assert.equal(Object.hasOwn(admittedWithout.admission.route, 'contextWindow'), false);
  assert.equal(Object.hasOwn(admittedWithout.admission.route, 'maxOutputTokens'), false);

  // Idempotent on fresh DB (already migrated): running migrate() again succeeds and keeps limits.
  await migrate(db, origin, instanceSecret);
  const reAdmitted = await inference.admitChatTurn({
    userId,
    requestedModel: 'route-with-limits',
    systemInstructions: 'Test',
    currentRequest: 'Bonjour',
    history: [],
  });
  assert.equal(reAdmitted.ok, true);
  assert.equal(reAdmitted.admission.route.contextWindow, 262_144);

  // Idempotent on a pre-existing database lacking 'inference-route-limits' and its columns.
  await sql`alter table gaia_inference_route drop column context_window, drop column max_output_tokens`.execute(db);
  await sql`delete from gaia_schema_feature_migration where name = 'inference-route-limits'`.execute(db);
  await migrate(db, origin, instanceSecret);
  await migrate(db, origin, instanceSecret);
  const migratedRoute = await inference.route('route-no-limits');
  assert.ok(migratedRoute);
  assert.equal(Object.hasOwn(migratedRoute, 'contextWindow'), false);
  assert.equal(Object.hasOwn(migratedRoute, 'maxOutputTokens'), false);
  await assert.rejects(
    sql`insert into gaia_inference_route (id, connection_id, model, usage, name, context_window)
      values ('route-db-check', 'conn-limits', 'beta-v3', 'chat', 'Check', 0)`.execute(db),
  );
  await assert.rejects(
    sql`insert into gaia_inference_route (id, connection_id, model, usage, name, max_output_tokens)
      values ('route-db-check-2', 'conn-limits', 'beta-v3', 'chat', 'Check2', -5)`.execute(db),
  );
});

test('createStepModel classifies post-exhaustion subsequent step as credits_exhausted without another transport call', { skip: !databaseUrl }, async t => {
  let transportCalls = 0;
  const transport = {
    async send(req) {
      transportCalls++;
      const body = JSON.parse(req.body);
      return sseResponse([
        {
          id: `gen-multi-${transportCalls}`,
          object: 'chat.completion.chunk',
          created: 1,
          model: body.model,
          choices: [{ index: 0, delta: { role: 'assistant', content: 'Étape 1 partielle.' }, finish_reason: 'tool_calls' }],
          usage: { prompt_tokens: 10, completion_tokens: 0 },
        },
      ]);
    },
  };
  const { userId, credits, inference } = await setupSpace(t, transport);
  const { cycle } = await credits.adminView(userId);
  await credits.setLimits(userId, { cycleId: cycle.id, limits: [{ memberId: userId, previousLimit: null, limit: 10 }] });

  assert.equal(typeof await inference.pushConnection('conn-alpha', {
    label: 'A', endpoint: 'https://service-a.example.test/v1', key: 'cle-de-test-A-1-0123456789',
  }), 'object');
  assert.equal(typeof await inference.pushRoute('route-alpha', {
    connectionId: 'conn-alpha', model: 'alpha-v1', usage: 'chat', name: 'Alpha',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000,
  }), 'object');

  const controller = new AbortController();
  const handle = inference.createStepModel({
    name: 'gaia-inference',
    userId,
    usage: 'chat',
    routeId: 'route-alpha',
    initialFallback: false,
    signal: controller.signal,
    onDisable: () => controller.abort(),
  });

  // Step 1 produces partial output and exhausts the 10-credit limit.
  const step1 = await handle.model.doStream({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Multi-étape' }] }],
  });
  let text1 = '';
  for await (const part of step1.stream) {
    if (part.type === 'text-delta') text1 += part.delta;
  }
  assert.equal(text1, 'Étape 1 partielle.');
  const settled = await handle.waitForSettlements();
  assert.equal(settled[0].exhausted, true);

  // Step 2 is blocked by exhaustion and must record InferenceError('credits_exhausted'), not a generic Error.
  await assert.rejects(
    () => handle.model.doStream({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Multi-étape' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Étape 1 partielle.' }] },
      ],
    }),
    err => err instanceof InferenceError && err.kind === 'credits_exhausted',
  );
  assert.equal(transportCalls, 1);
  assert.equal(handle.attempted, true);
  assert.ok(handle.lastError instanceof InferenceError && handle.lastError.kind === 'credits_exhausted');
});
