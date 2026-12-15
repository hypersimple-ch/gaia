import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { privateChat } from '../dist/chat.js';
import { creditsStore } from '../dist/credits.js';
import { inferenceStore } from '../dist/inference.js';
import { migrate } from '../dist/migrate.js';
import { tenantStore } from '../dist/store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'https://context.example.test';
const instanceSecret = 'context-integration-auth-secret-long';

function sseResponse(events) {
  const payload = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(payload, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

async function setupChatApp(t, transport) {
  assert.ok(databaseUrl, 'Set TEST_DATABASE_URL to run conversation context integration tests');
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_ctx_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${dbName}`;
  const dbPool = new pg.Pool({ connectionString: connection.href });
  dbPool.on('error', () => {});
  const db = new Kysely({ dialect: new PostgresDialect({ pool: dbPool }) });

  let chat;
  t.after(async () => {
    await chat?.close();
    await db.destroy();
    await pool.query(`drop database ${dbName} with (force)`);
    await pool.end();
  });

  await migrate(db, origin, instanceSecret);
  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  chat = privateChat(db, connection.href, { credits, inference });
  await chat.start();

  const provisionSecret = 'context-provision-secret';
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

  const store = tenantStore(db, origin, instanceSecret);
  const invitation = await store.provision({ name: 'Alpes', logoUrl: '', color: '#315c49', email: 'ctx@example.test' });
  const token = new URLSearchParams(new URL(invitation.invitationUrl).hash.slice(1)).get('token');
  await store.accept(token, 'Context-passphrase-2026');
  const session = await request('/api/auth/sign-in/email', { body: { email: 'ctx@example.test', password: 'Context-passphrase-2026' } });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().map(v => v.split(';', 1)[0]).join('; ');

  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  assert.equal((await request('/api/credits/initialize', { auth: true, body: { startsOn, endsOn, envelope: 10_000 } })).status, 200);

  const waitDone = async id => {
    for (let i = 0; i < 1500; i++) {
      const snap = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
      if (snap.status !== 'running') return snap;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.fail('Chat run did not finish');
  };

  return { db, request, cookie, waitDone };
}

test('incremental condensation beyond 20 turns never re-condenses prior prefix and InputProcessor saves zero duplicates', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const chatCalls = [];
  const condensationCalls = [];
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      if (body.model === 'cond-model') {
        condensationCalls.push(body);
        const phase = condensationCalls.length;
        const text = `<observations>\n- RESUME-PHASE-${phase}\n</observations>`;
        return sseResponse([
          { id: `cond-${phase}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
          { id: `cond-${phase}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        ]);
      }
      chatCalls.push(body);
      const reply = `Réponse tour ${chatCalls.length}`;
      return sseResponse([
        { id: `chat-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] },
        { id: `chat-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
      ]);
    },
  };

  const { db, request, cookie, waitDone } = await setupChatApp(t, transport);
  assert.equal((await request('/api/inference/connections/conn-ctx-1', {
    method: 'PUT', auth: true, body: { label: 'Service', endpoint: 'https://ctx.example.test/v1', key: 'cle-de-test-ctx-0123456789' },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-chat', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'chat-model', usage: 'chat', name: 'Chat 200k',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 200_000, maxOutputTokens: 8_192,
    },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-cond', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'cond-model', usage: 'condensation', name: 'Condensation',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 65_536, maxOutputTokens: 2_048,
    },
  })).status, 200);

  let id;
  const sendTurn = async text => {
    const res = id
      ? await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: text } })
      : await request('/api/chat/threads', { cookie, body: { message: text } });
    assert.equal(res.status, 202, await res.clone().text());
    if (!id) id = (await res.json()).id;
    const done = await waitDone(id);
    assert.equal(done.status, 'complete');
    return done;
  };

  for (let turn = 1; turn <= 22; turn++) {
    await sendTurn(`MARQUEUR-T${String(turn).padStart(2, '0')}`);
  }

  assert.equal(chatCalls.length, 22);
  // Honors pushed maxOutputTokens on both chat (8192) and condensation (2048), never fixed 512/256.
  assert.equal(chatCalls[0].max_tokens, 8_192);
  assert.equal(condensationCalls.length, 2, 'condensation runs only at boundary turns 11 and 17 across 22 turns');
  assert.equal(condensationCalls[0].max_tokens, 2_048);
  assert.equal(condensationCalls[1].max_tokens, 2_048);

  // First condensation covered T01..T06 (messages 1..12).
  const cond1Text = JSON.stringify(condensationCalls[0].messages);
  assert.match(cond1Text, /MARQUEUR-T01/);
  assert.match(cond1Text, /MARQUEUR-T06/);
  assert.doesNotMatch(cond1Text, /MARQUEUR-T07/);

  // Second condensation received RESUME-PHASE-1 + ONLY T07..T12 (messages 13..24), never T01..T06.
  const cond2Text = JSON.stringify(condensationCalls[1].messages);
  assert.match(cond2Text, /RESUME-PHASE-1/);
  assert.match(cond2Text, /MARQUEUR-T07/);
  assert.match(cond2Text, /MARQUEUR-T12/);
  assert.doesNotMatch(cond2Text, /MARQUEUR-T01|MARQUEUR-T06|MARQUEUR-T13/);

  // Turn 22 prompt receives RESUME-PHASE-2 + recent window, not evicted T01..T12.
  const chat22Text = JSON.stringify(chatCalls[21].messages);
  assert.match(chat22Text, /RESUME-PHASE-2/);
  assert.match(chat22Text, /MARQUEUR-T13/);
  assert.match(chat22Text, /MARQUEUR-T22/);
  assert.doesNotMatch(chat22Text, /MARQUEUR-T01|MARQUEUR-T12/);

  // Canonical history retains all 22 turns (44 messages) without rewriting or duplicating user messages.
  const finalView = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
  assert.equal(finalView.messages.length, 44);
  const userTexts = finalView.messages.filter(m => m.role === 'user').map(m => m.text);
  assert.equal(userTexts.length, 22);
  assert.equal(new Set(userTexts).size, 22);

  // Verify PostgreSQL table itself has zero duplicate user/signal rows.
  const dbRows = (await sql`select id, role, content from gaia_chat.mastra_messages where thread_id = ${id} order by "createdAt"`.execute(db)).rows;
  assert.equal(dbRows.length, 44);
});

test('lifts 128 KiB ceiling for large contextWindow routes and enforces context_incompatible on tight limits', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const chatCalls = [];
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      chatCalls.push(body);
      return sseResponse([
        { id: `big-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] },
        { id: `big-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 10 } },
      ]);
    },
  };

  const { request, cookie, waitDone } = await setupChatApp(t, transport);
  assert.equal((await request('/api/inference/connections/conn-ctx-1', {
    method: 'PUT', auth: true, body: { label: 'Service', endpoint: 'https://ctx.example.test/v1', key: 'cle-de-test-ctx-0123456789' },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-large', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'large-model', usage: 'chat', name: 'Large',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 200_000, maxOutputTokens: 8_192,
    },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-tiny', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'tiny-model', usage: 'chat', name: 'Tiny',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 2_048, maxOutputTokens: 512,
    },
  })).status, 200);

  // Send 4 turns of 45 KiB each (~180 KiB > 128 KiB) to route-large -> succeeds without condensation or 128 KiB refusal.
  const first = await request('/api/chat/threads', { cookie, body: { message: `TURN1-${'A'.repeat(45_000)}`, model: 'route-large' } });
  assert.equal(first.status, 202);
  const { id } = await first.json();
  assert.equal((await waitDone(id)).status, 'complete');
  for (let i = 2; i <= 4; i++) {
    const res = await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, {
      cookie,
      body: { message: `TURN${i}-${'B'.repeat(45_000)}`, model: 'route-large' },
    });
    assert.equal(res.status, 202);
    assert.equal((await waitDone(id)).status, 'complete');
  }
  assert.equal(chatCalls.length, 4);
  assert.ok(Buffer.byteLength(JSON.stringify(chatCalls[3].messages)) > 128 * 1024);

  // Sending an 8 KiB message on route-tiny (inputBudget = 1536 tokens ~ 6 KiB) refuses with context_incompatible.
  const refused = await request('/api/chat/threads', { cookie, body: { message: 'C'.repeat(8_000), model: 'route-tiny' } });
  assert.equal(refused.status, 503);
  assert.deepEqual(await refused.json(), { error: 'context_incompatible' });
});

test('branching isolates condensation cursors and summaries strictly per variant', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const chatCalls = [];
  const condensationCalls = [];
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      if (body.model === 'cond-model') {
        condensationCalls.push(body);
        const raw = JSON.stringify(body.messages);
        const tag = raw.includes('BRANCH-C-EDIT') ? 'RESUME-BRANCH-C' : `RESUME-${condensationCalls.length}`;
        return sseResponse([
          { id: `cond-${condensationCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: `<observations>\n- ${tag}\n</observations>` }, finish_reason: null }] },
          { id: `cond-${condensationCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        ]);
      }
      chatCalls.push(body);
      return sseResponse([
        { id: `chat-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: `Réponse ${chatCalls.length}` }, finish_reason: null }] },
        { id: `chat-${chatCalls.length}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
      ]);
    },
  };

  const { request, cookie, waitDone } = await setupChatApp(t, transport);
  assert.equal((await request('/api/inference/connections/conn-ctx-1', {
    method: 'PUT', auth: true, body: { label: 'Service', endpoint: 'https://ctx.example.test/v1', key: 'cle-de-test-ctx-0123456789' },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-chat', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'chat-model', usage: 'chat', name: 'Chat',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
    },
  })).status, 200);
  assert.equal((await request('/api/inference/routes/route-cond', {
    method: 'PUT', auth: true, body: {
      connectionId: 'conn-ctx-1', model: 'cond-model', usage: 'condensation', name: 'Cond',
      inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 65_536, maxOutputTokens: 2_048,
    },
  })).status, 200);

  let id;
  const send = async (message, extra = {}) => {
    const res = id
      ? await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message, ...extra } })
      : await request('/api/chat/threads', { cookie, body: { message } });
    assert.equal(res.status, 202, await res.clone().text());
    if (!id) id = (await res.json()).id;
    const snap = await waitDone(id);
    assert.equal(snap.status, 'complete');
    return snap;
  };

  // Build 12 turns on root variant A: turn 11 triggers RESUME-1 (covering messages 1..12, T1..T6).
  let rootSnap;
  for (let turn = 1; turn <= 12; turn++) {
    rootSnap = await send(`ROOT-T${turn}`);
  }
  assert.equal(condensationCalls.length, 1);
  const rootVariantId = rootSnap.variantId;

  // 1. Edit T2 (strictly before cursor m12): Branch B MUST NOT inherit RESUME-1.
  const t2Msg = rootSnap.messages.find(m => m.text === 'ROOT-T2');
  const branchB = await send('BRANCH-B-EDIT', { editId: t2Msg.id, variantId: rootVariantId });
  assert.notEqual(branchB.variantId, rootVariantId);
  assert.doesNotMatch(JSON.stringify(chatCalls.at(-1).messages), /RESUME-1/);

  // 2. Switch back to root A and edit T11 (strictly after cursor m12): Branch C MUST inherit RESUME-1
  // without re-running condensation, and advance independently without leaking into root A.
  assert.equal((await request(`/api/chat/threads/${id}/variants/${rootVariantId}/select`, { cookie, body: {} })).status, 204);
  const t11Msg = rootSnap.messages.find(m => m.text === 'ROOT-T11');
  const branchC0 = await send('BRANCH-C-EDIT', { editId: t11Msg.id, variantId: rootVariantId });
  assert.equal(condensationCalls.length, 1, 'branch after cursor reuses RESUME-1 without re-condensing');
  assert.match(JSON.stringify(chatCalls.at(-1).messages), /RESUME-1/);
  assert.doesNotMatch(JSON.stringify(chatCalls.at(-1).messages), /ROOT-T1"/);

  // Advance Branch C until its own second condensation runs (producing RESUME-BRANCH-C).
  for (let i = 0; i < 6; i++) {
    await send(`BRANCH-C-FOLLOW-${i}`);
  }
  assert.equal(condensationCalls.length, 2);
  assert.match(JSON.stringify(chatCalls.at(-1).messages), /RESUME-BRANCH-C/);

  // 3. Select back root variant A and continue: root A MUST still use RESUME-1, NEVER RESUME-BRANCH-C.
  assert.equal((await request(`/api/chat/threads/${id}/variants/${rootVariantId}/select`, { cookie, body: {} })).status, 204);
  await send('ROOT-AFTER-SELECT');
  const rootResumedPrompt = JSON.stringify(chatCalls.at(-1).messages);
  assert.match(rootResumedPrompt, /RESUME-1/);
  assert.doesNotMatch(rootResumedPrompt, /RESUME-BRANCH-C|BRANCH-C-EDIT/);
});
