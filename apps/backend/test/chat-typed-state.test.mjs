import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { privateChat } from '../dist/chat.js';
import { creditsStore } from '../dist/credits.js';
import { inferenceStore } from '../dist/inference.js';
import { migrate } from '../dist/migrate.js';
import { tenantStore } from '../dist/store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'https://typed-state.example.test';
const instanceSecret = 'typed-state-auth-secret-32-chars!!';

async function createTempDb(t) {
  assert.ok(databaseUrl, 'Set TEST_DATABASE_URL to run chat typed state tests');
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on('error', () => {});
  const dbName = `gaia_chatstate_${randomUUID().replaceAll('-', '')}`;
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
  return { db, connectionUrl: connection.href };
}

test('fresh migrate creates all typed gaia_chat tables deterministically and is idempotent with pre-existing legacy chat tables', { skip: !databaseUrl }, async t => {
  const { db } = await createTempDb(t);

  // Simulate an existing pre-#304 database that already has gaia_pending_deletion and gaia_thread_request.
  await sql`create schema if not exists gaia_chat`.execute(db);
  await sql`create table gaia_chat.gaia_pending_deletion (id text primary key, user_id text not null)`.execute(db);
  await sql`create table gaia_chat.gaia_thread_request (user_id text not null, request_id text not null, thread_id text not null, primary key (user_id, request_id))`.execute(db);

  await migrate(db, origin, instanceSecret);
  // Running migrate a second time must be idempotent.
  await migrate(db, origin, instanceSecret);

  const tables = (await sql`
    select table_name from information_schema.tables
    where table_schema = 'gaia_chat' and table_name like 'gaia_%'
    order by table_name
  `.execute(db)).rows.map(r => r.table_name);

  assert.deepEqual(tables, [
    'gaia_conversation',
    'gaia_pending_deletion',
    'gaia_thread_request',
    'gaia_variant',
  ]);

  const convColumns = (await sql`
    select column_name, data_type from information_schema.columns
    where table_schema = 'gaia_chat' and table_name = 'gaia_conversation'
    order by ordinal_position
  `.execute(db)).rows;
  assert.deepEqual(convColumns.map(c => c.column_name), [
    'id',
    'user_id',
    'active_variant_id',
    'variant_ids',
    'preferred_model',
    'accepted_request_ids',
    'user_memory_enabled',
    'created_at',
    'updated_at',
  ]);
  assert.equal(convColumns.find(c => c.column_name === 'variant_ids')?.data_type, 'ARRAY');
  assert.equal(convColumns.find(c => c.column_name === 'accepted_request_ids')?.data_type, 'ARRAY');
  assert.equal(convColumns.find(c => c.column_name === 'user_memory_enabled')?.data_type, 'boolean');

  const varColumns = (await sql`
    select column_name, data_type from information_schema.columns
    where table_schema = 'gaia_chat' and table_name = 'gaia_variant'
    order by ordinal_position
  `.execute(db)).rows;
  assert.deepEqual(varColumns.map(c => c.column_name), [
    'id',
    'conversation_id',
    'run_status',
    'rejected_draft',
    'fallback_model',
    'unattached_contexts',
    'last_generation_id',
    'condensation_summary',
    'condensation_cursor_message_id',
    'created_at',
    'updated_at',
  ]);
  assert.equal(varColumns.find(c => c.column_name === 'fallback_model')?.data_type, 'jsonb');
  assert.equal(varColumns.find(c => c.column_name === 'unattached_contexts')?.data_type, 'jsonb');
});

const FORBIDDEN_THREAD_METADATA_KEYS = [
  'gaiaConversationState',
  'gaiaPreferredModel',
  'gaiaRunStatus',
  'gaiaRejectedDraft',
  'gaiaFallbackModel',
  'gaiaUnattachedContexts',
  'gaiaLastGenerationId',
  'gaiaCondensationCheckpoint',
  'gaiaConversationId',
];

function sseResponse(events) {
  const payload = events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(payload, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

test('chat.start() performs zero lazy DDL on gaia_chat tables', { skip: !databaseUrl }, async t => {
  const { db, connectionUrl } = await createTempDb(t);
  const credits = creditsStore(db);
  const inference = inferenceStore(db, instanceSecret, { credits });
  const chat = privateChat(db, connectionUrl, { credits, inference });
  t.after(async () => {
    await chat.close();
  });

  // Without migrate(), chat.start() must fail rather than lazily creating gaia_pending_deletion or gaia_thread_request.
  await assert.rejects(() => chat.start(), /gaia_pending_deletion/);
});

test('typed gaia_conversation / gaia_variant tables store all state with zero untyped Mastra thread settings, and onTurnComplete + abortUser work cleanly', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const { db, connectionUrl } = await createTempDb(t);
  await migrate(db, origin, instanceSecret);

  let releaseSlowStream;
  const slowStreamGate = new Promise(resolve => { releaseSlowStream = resolve; });
  let slowChunksStarted = 0;
  let markSlowStarted;
  const twoSlowStarted = new Promise(resolve => { markSlowStarted = resolve; });

  let mode = 'normal';
  const transport = {
    async send(req) {
      const body = JSON.parse(req.body);
      if (body.model === 'cond-model') {
        return sseResponse([
          { id: 'gen-cond-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: '<observations>\n- CONDENSED-TYPED\n</observations>' }, finish_reason: null }] },
          { id: 'gen-cond-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        ]);
      }
      if (mode === 'fallback') {
        if (body.model === 'primary-model') {
          return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429, headers: { 'content-type': 'application/json' } });
        }
        return sseResponse([
          { id: 'gen-fb-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Réponse secours' }, finish_reason: null }] },
          { id: 'gen-fb-1', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
        ]);
      }
      if (mode === 'unavailable') {
        return new Response(
          JSON.stringify({ error: { code: 404, message: `No endpoints found for ${body.model}.` } }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        );
      }
      if (mode === 'slow') {
        const encoder = new TextEncoder();
        const isUserB = JSON.stringify(body.messages).includes('USER-B-STAY');
        const stream = new ReadableStream({
          async start(controller) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: `gen-slow-${Date.now()}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Début ' }, finish_reason: null }] })}\n\n`));
            if (!isUserB) {
              slowChunksStarted++;
              if (slowChunksStarted === 2) markSlowStarted();
            }
            if (req.signal) {
              req.signal.addEventListener('abort', () => {
                try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {}
              }, { once: true });
            }
            await slowStreamGate;
            if (req.signal?.aborted) return;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: `gen-slow-end`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { content: 'Fin' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } })}\n\n`));
            controller.enqueue(encoder.encode('data: [DONE]\n\n'));
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return sseResponse([
        { id: `gen-chat-${Date.now()}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Réponse normale' }, finish_reason: null }] },
        { id: `gen-chat-${Date.now()}`, object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
      ]);
    },
  };

  const store = tenantStore(db, origin, instanceSecret);
  const firstInvite = await store.provision({ name: 'Typed', logoUrl: '', color: '#315c49', email: 'alice@example.test' });
  const firstToken = new URLSearchParams(new URL(firstInvite.invitationUrl).hash.slice(1)).get('token');
  const userA = await store.accept(firstToken, 'Alice-passphrase-2026');
  assert.equal(typeof userA, 'string');

  const secondInvite = await store.createInvitation(userA, { email: 'bob@example.test', role: 'member', designer: false });
  assert.equal(typeof secondInvite, 'object');
  const secondToken = new URLSearchParams(new URL(secondInvite.invitationUrl).hash.slice(1)).get('token');
  const userB = await store.accept(secondToken, 'Bob-passphrase-2026');
  assert.equal(typeof userB, 'string');

  const credits = creditsStore(db);
  const today = new Date();
  const startsOn = today.toISOString().slice(0, 10);
  const endsOn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate())).toISOString().slice(0, 10);
  await credits.initialize({ startsOn, endsOn, envelope: 10_000 });

  const inference = inferenceStore(db, instanceSecret, { credits, transport });
  assert.equal(typeof await inference.pushConnection('conn-typed-1', { label: 'C1', endpoint: 'https://typed.example.test/v1', key: 'cle-de-test-typed-0123456789' }), 'object');
  assert.equal(typeof await inference.pushRoute('route-primary', {
    connectionId: 'conn-typed-1', model: 'primary-model', usage: 'chat', name: 'Primary',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  }), 'object');
  assert.equal(typeof await inference.pushRoute('route-backup', {
    connectionId: 'conn-typed-1', model: 'backup-model', usage: 'chat', name: 'Backup',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 128_000, maxOutputTokens: 4_096,
  }), 'object');
  assert.equal(typeof await inference.pushRoute('route-cond', {
    connectionId: 'conn-typed-1', model: 'cond-model', usage: 'condensation', name: 'Condensation',
    inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, contextWindow: 65_536, maxOutputTokens: 2_048,
  }), 'object');
  assert.equal(typeof await inference.pushChatSettings({
    descriptions: { 'route-primary': 'Primary', 'route-backup': 'Backup' },
    defaultRouteId: 'route-primary',
    fallbackOrder: ['route-backup'],
  }), 'object');

  const chat = privateChat(db, connectionUrl, { credits, inference });
  t.after(async () => {
    await chat.close();
  });
  await chat.start();

  const turnEvents = [];
  const offHook = chat.onTurnComplete(event => { turnEvents.push(event); });

  const waitDone = async (userId, id) => {
    for (let i = 0; i < 200; i++) {
      const view = await chat.read(userId, id);
      if (view && view.status !== 'running') return view;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.fail('Chat run did not finish');
  };

  // 1. Create conversation and complete 11 turns to trigger condensation checkpoint + onTurnComplete hook.
  const req1 = randomUUID();
  const created = await chat.createAndSend(userA, 'Tour 1', { requestId: req1 });
  assert.equal(created.status, 'accepted');
  const convId = created.id;
  await waitDone(userA, convId);

  assert.equal(turnEvents.length, 1);
  assert.equal(turnEvents[0].conversationId, convId);
  assert.equal(turnEvents[0].variantId, convId);
  assert.equal(turnEvents[0].userId, userA);
  assert.equal(turnEvents[0].status, 'complete');
  assert.equal(turnEvents[0].userMemoryEnabled, true);
  assert.equal(turnEvents[0].discarded, false);
  assert.equal(turnEvents[0].userMessage?.text, 'Tour 1');
  assert.equal(turnEvents[0].assistantMessage?.text, 'Réponse normale');

  for (let i = 2; i <= 11; i++) {
    assert.equal(await chat.send(userA, convId, `Tour ${i}`, { requestId: randomUUID() }), 'accepted');
    await waitDone(userA, convId);
  }

  // 2. Fallback turn records fallback_model & last_generation_id in gaia_variant.
  mode = 'fallback';
  assert.equal(await chat.send(userA, convId, 'Tour 12 secours', { requestId: randomUUID() }), 'accepted');
  const fbView = await waitDone(userA, convId);
  assert.equal(fbView.status, 'complete');
  assert.equal(fbView.fallbackModel?.id, 'route-backup');

  // 3. Branch and hit unavailable refusal to verify rejected_draft & variant_ids in typed tables.
  mode = 'unavailable';
  const lastUserMsg = fbView.messages.filter(m => m.role === 'user').at(-1);
  assert.equal(await chat.send(userA, convId, 'Brouillon refusé', { editId: lastUserMsg.id, requestId: randomUUID() }), 'accepted');
  const errView = await waitDone(userA, convId);
  assert.equal(errView.status, 'unavailable');
  assert.equal(errView.draft, 'Brouillon refusé');

  // Verify typed tables in PostgreSQL.
  const convRow = (await sql`select * from gaia_chat.gaia_conversation where id = ${convId}`.execute(db)).rows[0];
  assert.ok(convRow);
  assert.equal(convRow.user_id, userA);
  assert.equal(convRow.active_variant_id, errView.variantId);
  assert.deepEqual(convRow.variant_ids, [convId, errView.variantId]);
  assert.equal(convRow.preferred_model, 'route-primary');
  assert.equal(convRow.user_memory_enabled, true);
  assert.ok(convRow.accepted_request_ids.includes(req1));

  const rootVar = (await sql`select * from gaia_chat.gaia_variant where id = ${convId}`.execute(db)).rows[0];
  assert.equal(rootVar.run_status, 'complete');
  assert.equal(rootVar.fallback_model?.id, 'route-backup');
  assert.equal(rootVar.last_generation_id, 'gen-fb-1');
  assert.match(rootVar.condensation_summary ?? '', /CONDENSED-TYPED/);
  assert.ok(rootVar.condensation_cursor_message_id);

  const branchVar = (await sql`select * from gaia_chat.gaia_variant where id = ${errView.variantId}`.execute(db)).rows[0];
  assert.equal(branchVar.run_status, 'unavailable');
  assert.equal(branchVar.rejected_draft, 'Brouillon refusé');

  // Verify zero forbidden untyped settings keys in mastra_threads.metadata.
  const threadRows = (await sql`select id, metadata from gaia_chat.mastra_threads`.execute(db)).rows;
  assert.ok(threadRows.length >= 2);
  for (const row of threadRows) {
    const metadata = row.metadata ?? {};
    for (const forbiddenKey of FORBIDDEN_THREAD_METADATA_KEYS) {
      assert.equal(forbiddenKey in metadata, false, `Unexpected key ${forbiddenKey} in mastra_threads.metadata for ${row.id}`);
    }
  }

  offHook();

  // 4. abortUser(userA) immediately stops all active runs of userA while leaving userB untouched.
  mode = 'slow';
  const a1 = await chat.createAndSend(userA, 'USER-A-RUN-1');
  const a2 = await chat.createAndSend(userA, 'USER-A-RUN-2');
  const b1 = await chat.createAndSend(userB, 'USER-B-STAY');
  assert.equal(a1.status, 'accepted');
  assert.equal(a2.status, 'accepted');
  assert.equal(b1.status, 'accepted');

  await twoSlowStarted;
  await chat.abortUser(userA);

  const a1View = await chat.read(userA, a1.id);
  const a2View = await chat.read(userA, a2.id);
  assert.equal(a1View?.status, 'stopped');
  assert.equal(a2View?.status, 'stopped');

  releaseSlowStream();
  const b1View = await waitDone(userB, b1.id);
  assert.equal(b1View.status, 'complete');
});

test('public-only restore recreates gaia_chat schema, tables, and tombstone columns when gaia_schema_feature_migration already lists them', { skip: !databaseUrl }, async t => {
  const { db } = await createTempDb(t);
  await migrate(db, origin, instanceSecret);

  // Simulate restoring a --schema=public dump where gaia_chat was excluded while
  // public.gaia_schema_feature_migration retains all feature migration rows.
  await sql`drop schema gaia_chat cascade`.execute(db);
  await migrate(db, origin, instanceSecret);

  const tables = (await sql`
    select table_name from information_schema.tables
    where table_schema = 'gaia_chat'
    order by table_name
  `.execute(db)).rows.map(r => r.table_name);
  assert.deepEqual(tables, [
    'gaia_conversation',
    'gaia_pending_deletion',
    'gaia_thread_request',
    'gaia_variant',
    'model_attempt',
  ]);

  const tombstoneCols = (await sql`
    select column_name from information_schema.columns
    where table_schema = 'gaia_chat' and table_name = 'gaia_pending_deletion'
    order by ordinal_position
  `.execute(db)).rows.map(r => r.column_name);
  assert.deepEqual(tombstoneCols, [
    'id',
    'user_id',
    'discarded_status',
    'discarded_draft',
    'discarded_at',
  ]);
});
