import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createMastraAdapter, translateMastraEvent } from '../dist/mastra-adapter.js';

test('translateMastraEvent translates generation, progressive tool, and approval/suspension events into typed adapter events', () => {
  const userStart = translateMastraEvent({
    type: 'message_start',
    message: {
      id: 'msg-u1',
      role: 'signal',
      threadId: 'thread-1',
      createdAt: new Date(),
      content: { format: 2, parts: [], metadata: { signal: { type: 'user', contents: 'Bonjour' } } },
    },
  });
  assert.equal(userStart?.type, 'message_start');
  assert.equal(userStart.message.id, 'msg-u1');
  assert.equal(userStart.message.role, 'user');
  assert.equal(userStart.message.text, 'Bonjour');
  assert.equal(userStart.message.isVisible, true);

  const assistantStart = translateMastraEvent({
    type: 'message_start',
    message: {
      id: 'msg-a1',
      role: 'assistant',
      threadId: 'thread-1',
      createdAt: new Date(),
      content: { format: 2, parts: [{ type: 'text', text: 'Salut' }] },
    },
  });
  assert.equal(assistantStart?.type, 'message_start');
  assert.equal(assistantStart.message.role, 'assistant');
  assert.equal(assistantStart.message.text, 'Salut');

  assert.deepEqual(
    translateMastraEvent({ type: 'message_update', id: 'msg-a1', event: { type: 'text-delta', delta: ' monde' } }),
    { type: 'text_delta', messageId: 'msg-a1', delta: ' monde' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'message_update', id: 'msg-a1', event: { type: 'reasoning-delta', index: 0, delta: 'réflexion' } }),
    { type: 'reasoning_delta', messageId: 'msg-a1', index: 0, delta: 'réflexion' },
  );
  assert.deepEqual(
    translateMastraEvent({
      type: 'usage_update',
      usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
      total: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
    }),
    {
      type: 'usage_update',
      usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
      total: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
    },
  );

  const err = new Error('boom');
  assert.deepEqual(
    translateMastraEvent({ type: 'error', error: err, finishReason: 'error', errorType: 'network', retryable: true, retryAttempt: 1, maxRetries: 2 }),
    { type: 'error', error: err, finishReason: 'error', errorType: 'network', retryable: true, retryAttempt: 1, maxRetries: 2 },
  );

  // Progressive tool streaming events
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_input_start', threadId: 'thread-1', toolCallId: 'tc-1', toolName: 'search_drive', title: 'Recherche Drive', messageId: 'msg-a1' }),
    { type: 'tool_input_start', threadId: 'thread-1', toolCallId: 'tc-1', toolName: 'search_drive', title: 'Recherche Drive', messageId: 'msg-a1' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_input_delta', threadId: 'thread-1', toolCallId: 'tc-1', argsTextDelta: '{"q":', toolName: 'search_drive', messageId: 'msg-a1' }),
    { type: 'tool_input_delta', threadId: 'thread-1', toolCallId: 'tc-1', argsTextDelta: '{"q":', toolName: 'search_drive', messageId: 'msg-a1' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_input_end', threadId: 'thread-1', toolCallId: 'tc-1', messageId: 'msg-a1' }),
    { type: 'tool_input_end', threadId: 'thread-1', toolCallId: 'tc-1', messageId: 'msg-a1' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_start', threadId: 'thread-1', toolCallId: 'tc-1', toolName: 'search_drive', args: { q: 'contrat' }, title: 'Recherche Drive' }),
    { type: 'tool_start', threadId: 'thread-1', toolCallId: 'tc-1', toolName: 'search_drive', args: { q: 'contrat' }, title: 'Recherche Drive' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_update', threadId: 'thread-1', toolCallId: 'tc-1', partialResult: { hits: 2 } }),
    { type: 'tool_update', threadId: 'thread-1', toolCallId: 'tc-1', partialResult: { hits: 2 } },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_end', threadId: 'thread-1', toolCallId: 'tc-1', result: { hits: 3 }, isError: false, denied: false }),
    { type: 'tool_end', threadId: 'thread-1', toolCallId: 'tc-1', result: { hits: 3 }, isError: false, denied: false },
  );

  // Approval & suspension events
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_approval_required', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft', args: { to: 'a@b.ch' } }),
    { type: 'tool_approval_required', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft', args: { to: 'a@b.ch' } },
  );
  assert.deepEqual(
    translateMastraEvent({
      type: 'tool_suspended', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft',
      args: { to: 'a@b.ch' }, suspendPayload: { confirm: true }, resumeSchema: 'confirm', resourceId: 'u1', runId: 'r1',
    }),
    {
      type: 'tool_suspended', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft',
      args: { to: 'a@b.ch' }, suspendPayload: { confirm: true }, resumeSchema: 'confirm', resourceId: 'u1', runId: 'r1',
    },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'tool_suspension_cancelled', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft', reason: 'user_denied', resourceId: 'u1', runId: 'r1' }),
    { type: 'tool_suspension_cancelled', threadId: 'thread-1', toolCallId: 'tc-2', toolName: 'create_draft', reason: 'user_denied', resourceId: 'u1', runId: 'r1' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'agent_end', reason: 'suspended', abortReason: undefined }),
    { type: 'agent_end', reason: 'suspended' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'agent_end', reason: 'complete' }),
    { type: 'agent_end', reason: 'complete' },
  );
  assert.deepEqual(
    translateMastraEvent({ type: 'agent_end', reason: 'aborted', abortReason: 'user' }),
    { type: 'agent_end', reason: 'aborted', abortReason: 'user' },
  );

  // Unrelated controller events are ignored cleanly.
  assert.equal(translateMastraEvent({ type: 'mode_changed', modeId: 'chat', previousModeId: 'chat' }), undefined);
});

test('createMastraAdapter is exported and handles null/empty purgeThreads cleanly', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  pool.on('error', () => {});
  const dbName = `gaia_adapter_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${dbName}`);
  const conn = new URL(process.env.TEST_DATABASE_URL);
  conn.pathname = `/${dbName}`;
  const adapter = createMastraAdapter({
    databaseUrl: conn.href,
    instructions: 'Tu es Gaia.',
  });
  t.after(async () => {
    await adapter.close();
    await pool.query(`drop database ${dbName} with (force)`);
    await pool.end();
  });
  await adapter.init();
  await adapter.purgeThreads([]);
  assert.deepEqual(await adapter.listThreads('user-1'), []);

  // Terminating idle backend connections on the Mastra pool must not crash the process.
  await pool.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [dbName]);
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      'select count(*)::int as count from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()',
      [dbName],
    );
    if (rows[0].count === 0) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  // Allow Node's socket error/close event to evict the terminated idle client from pg-pool.
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(await adapter.listThreads('user-1'), []);
});
