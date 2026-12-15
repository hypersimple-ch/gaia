import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { tenantApp } from '../dist/app.js';
import { privateChat } from '../dist/chat.js';
import { creditsStore } from '../dist/credits.js';
import { inferenceStore } from '../dist/inference.js';
import { migrate } from '../dist/migrate.js';
import { tenantStore } from '../dist/store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'https://sse-push.example.test';
const instanceSecret = 'sse-push-auth-secret-32-chars-ok!!';
const provisionSecret = 'sse-push-provision-secret-32-chars!';

async function createTempDb() {
  assert.ok(databaseUrl, 'Set TEST_DATABASE_URL to run SSE push tests');
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_sse_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${dbName}`;
  const dbPool = new pg.Pool({ connectionString: connection.href });
  dbPool.on('error', () => {});
  const db = new Kysely({ dialect: new PostgresDialect({ pool: dbPool }) });
  await migrate(db, origin, instanceSecret);
  return {
    db,
    connectionUrl: connection.href,
    async cleanup() {
      await db.destroy();
      await pool.query(`drop database ${dbName} with (force)`);
      await pool.end();
    },
  };
}

async function setupUserAndSession(db, app) {
  const store = tenantStore(db, origin, instanceSecret);
  const invitation = await store.provision({
    name: 'SSE Push',
    logoUrl: '',
    color: '#315c49',
    email: 'sse@example.test',
  });
  const token = new URLSearchParams(new URL(invitation.invitationUrl).hash.slice(1)).get('token');
  const password = 'Sse-push-passphrase-2026';
  const userId = await store.accept(token, password);
  assert.equal(typeof userId, 'string');

  const signInRes = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'sse@example.test', password }),
  });
  assert.equal(signInRes.status, 200);
  const cookie = signInRes.headers.getSetCookie().map(v => v.split(';')[0]).join('; ');
  return { userId, cookie, store };
}

function createGate() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, release: () => resolve() };
}

async function openEventReader(app, path, cookie) {
  const res = await app.request(path, {
    headers: { origin, cookie },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  async function nextEvent(timeoutMs = 5_000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const boundary = buffer.indexOf('\n\n');
      if (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const lines = frame.split('\n');
        const event = lines.find(l => l.startsWith('event: '))?.slice(7) ?? 'message';
        const dataLine = lines.find(l => l.startsWith('data: '));
        if (dataLine) return { event, data: JSON.parse(dataLine.slice(6)) };
        continue;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Timed out waiting for SSE event');
      const chunk = await Promise.race([
        reader.read(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SSE read timeout')), remaining)),
      ]);
      if (chunk.done) return null;
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  }

  return { nextEvent, cancel: () => reader.cancel() };
}

test('SSE push emits immediate snapshot, granular deltas in real time, and final reconciled snapshot without polling chat.read', { timeout: 30_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();

  const gates = [];
  const chunk1Gate = createGate();
  const chunk2Gate = createGate();
  const finishGate = createGate();
  gates.push(chunk1Gate, chunk2Gate, finishGate);
  let chat;
  let sse;
  t.after(async () => {
    for (const g of gates) g.release();
    await sse?.cancel().catch(() => {});
    await chat?.close();
    await cleanup();
  });

  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const abortHandler = () => {
            for (const g of gates) g.release();
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          };
          req.signal?.addEventListener('abort', abortHandler, { once: true });
          const push = (payload) => {
            if (req.signal?.aborted) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          };

          await chunk1Gate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-sse-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Premier ' }, finish_reason: null }] });

          await chunk2Gate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-sse-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: 'fragment' }, finish_reason: null }] });

          await finishGate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-sse-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-sse', { label: 'SSE', endpoint: 'https://sse.example.test/v1', key: 'cle-sse-test-0123456789' });
  await inference.pushRoute('route-sse', {
    connectionId: 'conn-sse', model: 'sse-v1', usage: 'chat', name: 'SSE Flash',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  });
  await inference.pushChatSettings({ descriptions: { 'route-sse': 'SSE' }, defaultRouteId: 'route-sse', fallbackOrder: [] });

  chat = privateChat(db, connectionUrl, { credits, inference });
  await chat.start();

  let readCalls = 0;
  const wrappedChat = {
    ...chat,
    read: (...args) => {
      readCalls++;
      return chat.read(...args);
    },
  };

  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, wrappedChat, { credits, inference, sessionCheckIntervalMs: 50 });
  const { cookie } = await setupUserAndSession(db, app);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  const initialized = await credits.initialize({ startsOn, endsOn, envelope: 1_000 });
  assert.equal(typeof initialized, 'object');
  assert.ok('cycleId' in initialized);

  const createRes = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Bonjour SSE', requestId: randomUUID() }),
  });
  assert.equal(createRes.status, 202, await createRes.clone().text());
  const { id } = await createRes.json();

  sse = await openEventReader(app, `/api/chat/threads/${id}/events`, cookie);

  // 1. Immediate snapshot on connect
  const initial = await sse.nextEvent();
  assert.equal(initial?.event, 'snapshot');
  assert.equal(initial.data.id, id);
  assert.equal(initial.data.status, 'running');

  // 2. Release first chunk -> granular delta events (message_added + text_delta)
  chunk1Gate.release();
  const seenDeltas = [];
  for (;;) {
    const ev = await sse.nextEvent();
    assert.equal(ev?.event, 'delta', `Expected delta, got ${JSON.stringify(ev)}`);
    seenDeltas.push(ev.data);
    if (seenDeltas.some(d => d.type === 'text_delta' && d.delta.includes('Premier '))) break;
  }

  // 3. Release second chunk -> second text_delta pushed immediately
  chunk2Gate.release();
  const ev2 = await sse.nextEvent();
  assert.equal(ev2?.event, 'delta');
  assert.equal(ev2.data.type, 'text_delta');
  assert.equal(ev2.data.delta, 'fragment');

  // 4. Release finish -> final reconciled snapshot + clean close
  finishGate.release();
  const terminal = await sse.nextEvent();
  assert.equal(terminal?.event, 'snapshot');
  assert.equal(terminal.data.status, 'complete');
  assert.equal(terminal.data.messages.length, 2);
  assert.equal(terminal.data.messages[0].role, 'user');
  assert.equal(terminal.data.messages[0].text, 'Bonjour SSE');
  assert.equal(terminal.data.messages[1].role, 'assistant');
  assert.equal(terminal.data.messages[1].text, 'Premier fragment');
  assert.equal(terminal.data.messages[1].model?.id, 'route-sse');

  const eof = await sse.nextEvent();
  assert.equal(eof, null, 'SSE stream must close cleanly after terminal snapshot');
  assert.equal(readCalls, 0, '/events must use push subscription instead of polling chat.read');
});

test('SSE push restores accumulated state on reconnect and emits fallback_model and context_stage deltas', { timeout: 30_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();

  const gates = [];
  const chunk1Gate = createGate();
  const chunk2Gate = createGate();
  const finishGate = createGate();
  gates.push(chunk1Gate, chunk2Gate, finishGate);
  let chat;
  let sse1;
  let sse2;
  t.after(async () => {
    for (const g of gates) g.release();
    await sse1?.cancel().catch(() => {});
    await sse2?.cancel().catch(() => {});
    await chat?.close();
    await cleanup();
  });

  let mode = 'normal';
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      if (body.model === 'cond-model') {
        return new Response(
          [
            { id: 'gen-cond', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: '<observations>\n- Résumé condensé\n</observations>' }, finish_reason: null }] },
            { id: 'gen-cond', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } },
          ].map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n',
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }
      if (mode === 'fallback' && body.model === 'primary-v1') {
        return new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429, headers: { 'content-type': 'application/json' } });
      }
      if (mode === 'fast') {
        return new Response(
          [
            { id: 'gen-fast', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'OK' }, finish_reason: null }] },
            { id: 'gen-fast', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } },
          ].map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n',
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          req.signal?.addEventListener('abort', () => {
            for (const g of gates) g.release();
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          }, { once: true });
          const push = (payload) => {
            if (req.signal?.aborted) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          };

          await chunk1Gate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-reconn', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Un ' }, finish_reason: null }] });

          await chunk2Gate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-reconn', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: 'Deux ' }, finish_reason: null }] });

          await finishGate.promise;
          if (req.signal?.aborted) return;
          push({ id: 'gen-reconn', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: 'Trois' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 6 } });
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-sse', { label: 'SSE', endpoint: 'https://sse.example.test/v1', key: 'cle-sse-test-0123456789' });
  await inference.pushRoute('route-primary', {
    connectionId: 'conn-sse', model: 'primary-v1', usage: 'chat', name: 'Primary',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  });
  await inference.pushRoute('route-backup', {
    connectionId: 'conn-sse', model: 'backup-v1', usage: 'chat', name: 'Backup',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  });
  await inference.pushRoute('route-cond', {
    connectionId: 'conn-sse', model: 'cond-model', usage: 'condensation', name: 'Condensation',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 65_536, maxOutputTokens: 2_048,
  });
  await inference.pushChatSettings({ descriptions: { 'route-primary': 'Primary', 'route-backup': 'Backup' }, defaultRouteId: 'route-primary', fallbackOrder: ['route-backup'] });

  chat = privateChat(db, connectionUrl, { credits, inference });
  await chat.start();

  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, chat, { credits, inference });
  const { userId, cookie } = await setupUserAndSession(db, app);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 10_000 });

  // 1. Build 10 fast turns so the 11th turn triggers condensation + fallback_model
  mode = 'fast';
  const createRes = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Tour 1', requestId: randomUUID() }),
  });
  assert.equal(createRes.status, 202);
  const { id } = await createRes.json();
  const waitDone = async () => {
    for (let i = 0; i < 200; i++) {
      const view = await chat.read(userId, id);
      if (view && view.status !== 'running') return view;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.fail('Turn did not finish');
  };
  await waitDone();
  for (let i = 2; i <= 10; i++) {
    assert.equal(await chat.send(userId, id, `Tour ${i}`, { requestId: randomUUID() }), 'accepted');
    await waitDone();
  }

  // 2. 11th turn triggers condensation + 429 fallback + streaming reconnect
  mode = 'fallback';
  assert.equal(await chat.send(userId, id, 'Tour 11', { requestId: randomUUID() }), 'accepted');
  sse1 = await openEventReader(app, `/api/chat/threads/${id}/events`, cookie);
  const snap1 = await sse1.nextEvent();
  assert.equal(snap1?.event, 'snapshot');
  assert.equal(snap1.data.status, 'running');

  chunk1Gate.release();
  const deltasBeforeDisconnect = [];
  for (;;) {
    const ev = await sse1.nextEvent();
    assert.equal(ev?.event, 'delta');
    deltasBeforeDisconnect.push(ev.data);
    if (ev.data.type === 'text_delta' && ev.data.delta === 'Un ') break;
  }
  assert.ok(deltasBeforeDisconnect.some(d => d.type === 'context_stage'), 'Expected context_stage delta');
  assert.ok(deltasBeforeDisconnect.some(d => d.type === 'fallback_model' && d.fallbackModel.id === 'route-backup'), 'Expected fallback_model delta');
  await sse1.cancel();

  // Emit second chunk while disconnected
  chunk2Gate.release();
  await new Promise(r => setTimeout(r, 50));

  // Reconnect -> immediately receives full snapshot with accumulated text, fallbackModel, and context
  sse2 = await openEventReader(app, `/api/chat/threads/${id}/events`, cookie);
  const snap2 = await sse2.nextEvent();
  assert.equal(snap2?.event, 'snapshot');
  assert.equal(snap2.data.status, 'running');
  assert.equal(snap2.data.fallbackModel?.id, 'route-backup');
  assert.ok(snap2.data.context?.summary.includes('Résumé condensé'));
  assert.equal(snap2.data.messages.at(-1)?.text, 'Un Deux ');

  finishGate.release();
  const delta3 = await sse2.nextEvent();
  assert.equal(delta3?.event, 'delta');
  assert.equal(delta3.data.type, 'text_delta');
  assert.equal(delta3.data.delta, 'Trois');

  const terminal = await sse2.nextEvent();
  assert.equal(terminal?.event, 'snapshot');
  assert.equal(terminal.data.status, 'complete');
  assert.equal(terminal.data.messages.at(-1)?.text, 'Un Deux Trois');
  assert.equal(await sse2.nextEvent(), null);
});

test('discarded first-turn refusal survives across fresh privateChat instances via gaia_pending_deletion and cleans up after SSE delivery', { timeout: 30_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();
  let chat1;
  let chat2;
  let sse;
  t.after(async () => {
    await sse?.cancel().catch(() => {});
    await chat1?.close().catch(() => {});
    await chat2?.close().catch(() => {});
    await cleanup();
  });

  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      return new Response(
        JSON.stringify({ error: { code: 404, message: `No endpoints found for ${body.model}.` } }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      );
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-disc', { label: 'Disc', endpoint: 'https://disc.example.test/v1', key: 'cle-disc-test-0123456789' });
  await inference.pushRoute('route-disc', {
    connectionId: 'conn-disc', model: 'disc-v1', usage: 'chat', name: 'Disc Flash',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200,
  });
  await inference.pushChatSettings({ descriptions: { 'route-disc': 'Disc' }, defaultRouteId: 'route-disc', fallbackOrder: [] });

  chat1 = privateChat(db, connectionUrl, { credits, inference });
  await chat1.start();
  const app1 = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, chat1, { credits, inference });
  const { userId, cookie } = await setupUserAndSession(db, app1);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 1_000 });

  const draft = 'Premier brouillon écarté';
  const createRes = await app1.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: draft, requestId: randomUUID() }),
  });
  assert.equal(createRes.status, 202);
  const { id } = await createRes.json();

  // Wait for the run to discard the empty thread before restarting chat1 -> chat2.
  for (let i = 0; i < 100; i++) {
    const view = await chat1.read(userId, id, { includeDiscarded: true });
    if (view?.discarded) break;
    await new Promise(r => setTimeout(r, 20));
  }
  await chat1.close();
  chat1 = undefined;

  chat2 = privateChat(db, connectionUrl, { credits, inference });
  await chat2.start();
  const app2 = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, chat2, { credits, inference });

  assert.deepEqual(await (await app2.request('/api/chat/threads', { headers: { origin, cookie } })).json(), []);
  assert.equal((await app2.request(`/api/chat/threads/${id}`, { headers: { origin, cookie } })).status, 404);

  sse = await openEventReader(app2, `/api/chat/threads/${id}/events`, cookie);
  const ev = await sse.nextEvent();
  assert.equal(ev?.event, 'snapshot');
  assert.equal(ev.data.discarded, true);
  assert.equal(ev.data.status, 'unavailable');
  assert.equal(ev.data.draft, draft);
  assert.deepEqual(ev.data.messages, []);
  assert.equal(await sse.nextEvent(), null);
});

test('periodic session/rights revocation closes active SSE stream without polling chat.read', { timeout: 15_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();

  const gates = [];
  const firstChunkGate = createGate();
  const hangGate = createGate();
  gates.push(firstChunkGate, hangGate);
  let chat;
  let sse;
  t.after(async () => {
    for (const g of gates) g.release();
    await sse?.cancel().catch(() => {});
    await chat?.close();
    await cleanup();
  });

  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          req.signal?.addEventListener('abort', () => {
            for (const g of gates) g.release();
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          }, { once: true });
          await firstChunkGate.promise;
          if (req.signal?.aborted) return;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'gen-rev', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Début' }, finish_reason: null }] })}\n\n`));
          await hangGate.promise;
          if (req.signal?.aborted) return;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'gen-rev', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`));
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-rev', { label: 'Rev', endpoint: 'https://rev.example.test/v1', key: 'cle-rev-test-0123456789' });
  await inference.pushRoute('route-rev', {
    connectionId: 'conn-rev', model: 'rev-v1', usage: 'chat', name: 'Rev Flash',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200,
  });
  await inference.pushChatSettings({ descriptions: { 'route-rev': 'Rev' }, defaultRouteId: 'route-rev', fallbackOrder: [] });

  chat = privateChat(db, connectionUrl, { credits, inference });
  await chat.start();

  let readCalls = 0;
  const wrappedChat = {
    ...chat,
    read: (...args) => {
      readCalls++;
      return chat.read(...args);
    },
  };

  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, wrappedChat, {
    credits,
    inference,
    sessionCheckIntervalMs: 50,
  });
  const { userId, cookie } = await setupUserAndSession(db, app);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 1_000 });

  const createRes = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Test révocation', requestId: randomUUID() }),
  });
  assert.equal(createRes.status, 202);
  const { id } = await createRes.json();

  sse = await openEventReader(app, `/api/chat/threads/${id}/events`, cookie);
  const initial = await sse.nextEvent();
  assert.equal(initial?.event, 'snapshot');
  assert.equal(initial.data.status, 'running');

  firstChunkGate.release();
  for (;;) {
    const ev = await sse.nextEvent();
    assert.equal(ev?.event, 'delta');
    if (ev.data.type === 'text_delta') break;
  }

  // Revoke session in DB while run is still active (hangGate not released yet).
  await db.deleteFrom('session').where('userId', '=', userId).execute();

  // Periodic check (50ms) must interrupt and close the SSE stream promptly without reading the conversation.
  const afterRevocation = await sse.nextEvent(2_000);
  assert.equal(afterRevocation, null, 'SSE stream must close upon periodic session revocation');
  assert.equal(readCalls, 0);

  hangGate.release();
});

test('periodic membership rights revocation closes active SSE stream even when session remains valid', { timeout: 15_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();

  const gates = [];
  const firstChunkGate = createGate();
  const hangGate = createGate();
  gates.push(firstChunkGate, hangGate);
  let chat;
  let sse;
  t.after(async () => {
    for (const g of gates) g.release();
    await sse?.cancel().catch(() => {});
    await chat?.close();
    await cleanup();
  });

  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          req.signal?.addEventListener('abort', () => {
            for (const g of gates) g.release();
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          }, { once: true });
          await firstChunkGate.promise;
          if (req.signal?.aborted) return;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'gen-rights', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Début' }, finish_reason: null }] })}\n\n`));
          await hangGate.promise;
          if (req.signal?.aborted) return;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: 'gen-rights', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`));
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-rights', { label: 'Rights', endpoint: 'https://rights.example.test/v1', key: 'cle-rights-test-0123456789' });
  await inference.pushRoute('route-rights', {
    connectionId: 'conn-rights', model: 'rights-v1', usage: 'chat', name: 'Rights Flash',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200,
  });
  await inference.pushChatSettings({ descriptions: { 'route-rights': 'Rights' }, defaultRouteId: 'route-rights', fallbackOrder: [] });

  chat = privateChat(db, connectionUrl, { credits, inference });
  await chat.start();

  let readCalls = 0;
  const wrappedChat = {
    ...chat,
    read: (...args) => {
      readCalls++;
      return chat.read(...args);
    },
  };

  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, wrappedChat, {
    credits,
    inference,
    sessionCheckIntervalMs: 50,
  });
  const { userId, cookie } = await setupUserAndSession(db, app);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 1_000 });

  const createRes = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Test droits', requestId: randomUUID() }),
  });
  assert.equal(createRes.status, 202);
  const { id } = await createRes.json();

  sse = await openEventReader(app, `/api/chat/threads/${id}/events`, cookie);
  const initial = await sse.nextEvent();
  assert.equal(initial?.event, 'snapshot');
  assert.equal(initial.data.status, 'running');

  firstChunkGate.release();
  for (;;) {
    const ev = await sse.nextEvent();
    assert.equal(ev?.event, 'delta');
    if (ev.data.type === 'text_delta') break;
  }

  // Keep Better Auth session intact, but revoke workspace membership rights.
  await db.deleteFrom('gaia_member').where('user_id', '=', userId).execute();

  const afterRightsRevocation = await sse.nextEvent(2_000);
  assert.equal(afterRightsRevocation, null, 'SSE stream must close upon periodic rights revocation');
  assert.equal(readCalls, 0);

  hangGate.release();
});

test('SSE push emits status delta on stop and on concurrent credit limit interruption before terminal snapshot', { timeout: 30_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();
  const stopChunkGate = createGate();
  const stopHangGate = createGate();
  const slowChunkGate = createGate();
  const slowHangGate = createGate();
  const gates = [stopChunkGate, stopHangGate, slowChunkGate, slowHangGate];
  let chat;
  let sseStop;
  let sseLimited;
  t.after(async () => {
    for (const g of gates) g.release();
    await sseStop?.cancel().catch(() => {});
    await sseLimited?.cancel().catch(() => {});
    await chat?.close();
    await cleanup();
  });

  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      const userPrompt = JSON.stringify(body.messages);
      if (userPrompt.includes('rapide')) {
        return new Response(
          [
            { id: 'gen-fast-lim', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Fini' }, finish_reason: null }] },
            { id: 'gen-fast-lim', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 0 } },
          ].map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n',
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }
      const isStop = userPrompt.includes('arrêter');
      const chunkGate = isStop ? stopChunkGate : slowChunkGate;
      const hangGate = isStop ? stopHangGate : slowHangGate;
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          req.signal?.addEventListener('abort', () => {
            try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
          }, { once: true });
          const push = (payload) => {
            if (req.signal?.aborted) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          };
          await chunkGate.promise;
          if (req.signal?.aborted) return;
          push({ id: isStop ? 'gen-stop' : 'gen-slow', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Partiel ' }, finish_reason: null }] });
          await hangGate.promise;
          if (req.signal?.aborted) return;
          push({ id: isStop ? 'gen-stop' : 'gen-slow', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    },
  };

  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  await inference.pushConnection('conn-status', { label: 'Status', endpoint: 'https://status.example.test/v1', key: 'cle-status-test-0123456789' });
  await inference.pushRoute('route-status', {
    connectionId: 'conn-status', model: 'status-v1', usage: 'chat', name: 'Status Flash',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 1_000_000,
  });
  await inference.pushChatSettings({ descriptions: { 'route-status': 'Status' }, defaultRouteId: 'route-status', fallbackOrder: [] });

  chat = privateChat(db, connectionUrl, { credits, inference });
  await chat.start();
  const app = tenantApp(db, origin, instanceSecret, provisionSecret, undefined, chat, { credits, inference });
  const { cookie } = await setupUserAndSession(db, app);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 10 });

  // 1. User abort emits status: 'stopped' delta before terminal snapshot.
  const stopCreate = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Requête à arrêter', requestId: randomUUID() }),
  });
  assert.equal(stopCreate.status, 202);
  const { id: stopId } = await stopCreate.json();

  sseStop = await openEventReader(app, `/api/chat/threads/${stopId}/events`, cookie);
  assert.equal((await sseStop.nextEvent())?.data?.status, 'running');
  stopChunkGate.release();
  for (;;) {
    const ev = await sseStop.nextEvent();
    assert.equal(ev?.event, 'delta');
    if (ev.data.type === 'text_delta') break;
  }
  assert.equal((await app.request(`/api/agent-controller/gaia-chat/sessions/${stopId}/abort`, { method: 'POST', headers: { origin, cookie } })).status, 204);

  const stopEvents = [];
  for (;;) {
    const ev = await sseStop.nextEvent();
    if (!ev) break;
    stopEvents.push(ev);
  }
  assert.ok(
    stopEvents.some(ev => ev.event === 'delta' && ev.data.type === 'status' && ev.data.status === 'stopped'),
    `Expected status='stopped' delta before terminal snapshot, got ${JSON.stringify(stopEvents)}`,
  );
  const stopTerminal = stopEvents.at(-1);
  assert.equal(stopTerminal?.event, 'snapshot');
  assert.equal(stopTerminal.data.status, 'stopped');

  // 2. Concurrent credit exhaustion interrupts other active run and emits status: 'limited' delta.
  const slowCreate = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Requête lente', requestId: randomUUID() }),
  });
  assert.equal(slowCreate.status, 202);
  const { id: slowId } = await slowCreate.json();

  sseLimited = await openEventReader(app, `/api/chat/threads/${slowId}/events`, cookie);
  assert.equal((await sseLimited.nextEvent())?.data?.status, 'running');
  slowChunkGate.release();
  for (;;) {
    const ev = await sseLimited.nextEvent();
    assert.equal(ev?.event, 'delta');
    if (ev.data.type === 'text_delta') break;
  }

  const fastCreate = await app.request('/api/chat/threads', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Requête rapide', requestId: randomUUID() }),
  });
  assert.equal(fastCreate.status, 202);

  const limitedEvents = [];
  for (;;) {
    const ev = await sseLimited.nextEvent();
    if (!ev) break;
    limitedEvents.push(ev);
  }
  assert.ok(
    limitedEvents.some(ev => ev.event === 'delta' && ev.data.type === 'status' && ev.data.status === 'limited'),
    `Expected status='limited' delta before terminal snapshot, got ${JSON.stringify(limitedEvents)}`,
  );
  const limitedTerminal = limitedEvents.at(-1);
  assert.equal(limitedTerminal?.event, 'snapshot');
  assert.equal(limitedTerminal.data.status, 'limited');
});

test('web: continuous SSE streaming receives deltas without reopening EventSource on send and restores full state on reload', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { db, connectionUrl, cleanup } = await createTempDb();

  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const webPort = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://localhost:${webPort}`;

  // Migrate and seed with matching origin for the Next.js web server
  const turn1Chunk1 = createGate();
  const turn1Chunk2 = createGate();
  const turn1Finish = createGate();
  const turn2Chunk1 = createGate();
  const turn2Chunk2 = createGate();
  const turn2Finish = createGate();
  const allGates = [turn1Chunk1, turn1Chunk2, turn1Finish, turn2Chunk1, turn2Chunk2, turn2Finish];

  let turnCount = 0;
  const inferenceServer = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw);
    turnCount++;
    const turn = turnCount;
    const [g1, g2, g3] = turn === 1 ? [turn1Chunk1, turn1Chunk2, turn1Finish] : [turn2Chunk1, turn2Chunk2, turn2Finish];

    let closed = false;
    const onClose = () => {
      closed = true;
      g1.release();
      g2.release();
      g3.release();
    };
    req.on('close', onClose);
    res.on('close', onClose);

    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const sendChunk = (choices, usage) => {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify({ id: `gen-web-${turn}`, object: 'chat.completion.chunk', created: 1, model: input.model, choices, ...(usage ? { usage } : {}) })}\n\n`);
    };

    await g1.promise;
    if (closed) return;
    sendChunk([{ index: 0, delta: { role: 'assistant', content: turn === 1 ? 'Premier ' : 'Suite ' }, finish_reason: null }]);

    await g2.promise;
    if (closed) return;
    sendChunk([{ index: 0, delta: { content: turn === 1 ? 'deuxième ' : 'en cours' }, finish_reason: null }]);

    await g3.promise;
    if (closed) return;
    sendChunk([{ index: 0, delta: { content: turn === 1 ? 'fin' : ' terminée' }, finish_reason: 'stop' }], { prompt_tokens: 5, completion_tokens: 5 });
    if (!closed && !res.writableEnded) res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => inferenceServer.listen(0, '127.0.0.1', resolve));
  const inferenceOrigin = `http://127.0.0.1:${inferenceServer.address().port}`;

  let backendChild;
  let backendClosed;
  let webChild;
  let browser;
  t.after(async () => {
    for (const g of allGates) g.release();
    await browser?.close().catch(() => {});
    if (webChild?.pid) {
      try { process.kill(-webChild.pid, 'SIGTERM'); } catch {}
    }
    if (backendChild && backendChild.exitCode === null && backendChild.signalCode === null) {
      backendChild.kill('SIGTERM');
    }
    await backendClosed?.catch(() => {});
    inferenceServer.closeAllConnections();
    inferenceServer.close();
    await cleanup();
  });

  // Start real backend process on loopback
  backendChild = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: connectionUrl,
      BETTER_AUTH_SECRET: instanceSecret,
      PROVISION_SECRET: provisionSecret,
      GAIA_INFERENCE_TEST_ORIGINS: inferenceOrigin,
    },
  });
  backendClosed = new Promise(resolve => backendChild.once('close', resolve));
  const backendPort = await new Promise((resolve, reject) => {
    let logs = '';
    backendChild.stderr.on('data', chunk => { logs += chunk; });
    backendChild.stdout.on('data', chunk => {
      logs += chunk;
      const match = /Gaia backend listening on port (\d+)/.exec(logs);
      if (match) resolve(Number(match[1]));
    });
    backendChild.once('error', reject);
    backendChild.once('close', code => reject(new Error(`Backend exited (${code}): ${logs}`)));
  });

  const api = async (path, body, method = body === undefined ? 'GET' : 'POST', extraHeaders = {}) =>
    fetch(`http://127.0.0.1:${backendPort}${path}`, {
      method,
      headers: {
        origin,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const prov = await api('/api/provision', { name: 'Web SSE', logoUrl: '', color: '#315c49', email: 'web-sse@example.test' }, 'POST', { authorization: `Bearer ${provisionSecret}` });
  assert.ok(prov.ok, await prov.clone().text());
  const token = new URLSearchParams(new URL((await prov.json()).invitationUrl).hash.slice(1)).get('token');
  const password = 'Web-sse-passphrase-2026';
  assert.equal((await api('/api/invitations/accept', { token, password })).status, 204);
  const signIn = await api('/api/auth/sign-in/email', { email: 'web-sse@example.test', password });
  assert.equal(signIn.status, 200);
  const cookie = signIn.headers.getSetCookie().map(v => v.split(';')[0]).join('; ');

  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  assert.equal((await api('/api/credits/initialize', { startsOn, endsOn, envelope: 1_000 }, 'POST', { authorization: `Bearer ${provisionSecret}` })).status, 200);
  assert.equal((await api('/api/inference/connections/conn-web', { label: 'Web', endpoint: `${inferenceOrigin}/v1`, key: 'cle-web-sse-0123456789' }, 'PUT', { authorization: `Bearer ${provisionSecret}` })).status, 200);
  assert.equal((await api('/api/inference/routes/route-web', {
    connectionId: 'conn-web', model: 'web-v1', usage: 'chat', name: 'Web Flash',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  }, 'PUT', { authorization: `Bearer ${provisionSecret}` })).status, 200);
  assert.equal((await api('/api/inference/chat-catalogue', { descriptions: { 'route-web': 'Web' }, defaultRouteId: 'route-web', fallbackOrder: [] }, 'PUT', { authorization: `Bearer ${provisionSecret}` })).status, 200);

  webChild = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(webPort)], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${backendPort}` },
  });
  let webLogs = '';
  webChild.stdout.on('data', chunk => { webLogs += chunk; });
  webChild.stderr.on('data', chunk => { webLogs += chunk; });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (webChild.exitCode !== null) assert.fail(webLogs);
    await new Promise(r => setTimeout(r, 100));
  }

  const { chromium } = await import('playwright');
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext();
  await context.addCookies(cookie.split('; ').map(pair => ({
    name: pair.slice(0, pair.indexOf('=')),
    value: pair.slice(pair.indexOf('=') + 1),
    url: origin,
  })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.addInitScript(() => {
    const NativeEventSource = window.EventSource;
    window.__gaiaEventSourceOpens = [];
    window.EventSource = Object.assign(function EventSource(url, init) {
      window.__gaiaEventSourceOpens.push(String(url));
      return new NativeEventSource(url, init);
    }, NativeEventSource);
  });

  await page.goto(origin);
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();

  const textbox = page.getByRole('textbox', { name: 'Votre message' });
  await textbox.fill('Premier tour streaming');
  await page.getByRole('button', { name: 'Envoyer' }).click();

  const log = page.getByRole('log');
  await page.getByRole('button', { name: 'Arrêter' }).waitFor();
  assert.equal(await page.evaluate(() => window.__gaiaEventSourceOpens.length), 1);

  turn1Chunk1.release();
  await log.getByText('Premier').waitFor();
  turn1Chunk2.release();
  await log.getByText('Premier deuxième').waitFor();
  assert.equal(await page.evaluate(() => window.__gaiaEventSourceOpens.length), 1, 'EventSource must not close/reopen when pending resets');

  turn1Finish.release();
  await log.getByText('Premier deuxième fin', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Envoyer' }).waitFor();
  assert.equal(await page.evaluate(() => window.__gaiaEventSourceOpens.length), 1);

  // Follow-up send: opens EventSource exactly once for the new turn (no double-open on pending true->false)
  await textbox.fill('Deuxième tour streaming');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('button', { name: 'Arrêter' }).waitFor();

  turn2Chunk1.release();
  await log.getByText('Suite').waitFor();
  turn2Chunk2.release();
  await log.getByText('Suite en cours').waitFor();
  assert.equal(await page.evaluate(() => window.__gaiaEventSourceOpens.length), 2, 'Follow-up turn must open EventSource once without pending churn');

  // Reload mid-stream -> immediately restores full state (turn 1 + turn 2 partial + running state)
  await page.reload();
  await log.getByText('Premier deuxième fin', { exact: true }).waitFor();
  await log.getByText('Suite en cours').waitFor();
  await page.getByRole('button', { name: 'Arrêter' }).waitFor();

  turn2Finish.release();
  await log.getByText('Suite en cours terminée', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Envoyer' }).waitFor();
});
