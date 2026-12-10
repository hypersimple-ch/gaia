// Explicit approval & optimistic concurrency on assignment changes (ticket #217):
// - Updating an assignment records revision, approvedBy, and approvedAt without touching other routes or chat settings.
// - A stale expectedRevision is refused (409 revision_conflict) so concurrent edits never silently overwrite.
// - Subsequent calls on the updated assignment use the new model and tariffs, while past responses, model_attempt traces,
//   and credit debits remain immutable.
// - Rotating a connection key (#218) leaves route revision and approval metadata untouched.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer approval-fixture-provision-secret';
const origin = 'https://approval.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', a1Rotated: 'cle-de-test-A-1-rotated-99', a2: 'cle-de-test-A-2-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { testOrigins }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_approve_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'approval-fixture-auth-secret-long',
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
    method, signal: AbortSignal.timeout(10_000),
    headers: { origin, ...(auth ? { authorization } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { request, pool, connectionString: connection.href };
}

async function login(request) {
  const email = 'approve@example.test', password = 'Approve-fiction-2026';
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
  for (let i = 0; i < 200; i++) {
    const result = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Generation did not finish');
}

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
    event([{ index: 0, delta: { role: 'assistant', content: `Réponse de ${model}` }, finish_reason: null }]);
    event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    event([], { prompt_tokens: 1_000_000, completion_tokens: 0, total_tokens: 1_000_000 });
    outgoing.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, received };
}

test('explicitly approved assignment change applies only to future calls, preserves history, other routes, and survives key rotation', { timeout: 90_000, skip: !databaseUrl }, async (t) => {
  const serviceA = await syntheticService(t);
  const serviceB = await syntheticService(t);
  const { request, connectionString } = await tenant(t, { testOrigins: `${serviceA.origin},${serviceB.origin}` });
  const db = new pg.Pool({ connectionString });
  const cookie = await login(request);

  assert.equal((await request('/api/inference/connections/conn-a-1', { auth: true, method: 'PUT', body: { label: 'A/clé 1', endpoint: `${serviceA.origin}/v1`, key: keys.a1 } })).status, 200);
  assert.equal((await request('/api/inference/connections/conn-a-2', { auth: true, method: 'PUT', body: { label: 'A/clé 2', endpoint: `${serviceA.origin}/v1`, key: keys.a2 } })).status, 200);
  assert.equal((await request('/api/inference/connections/conn-b-1', { auth: true, method: 'PUT', body: { label: 'B/clé 1', endpoint: `${serviceB.origin}/v1`, key: keys.b1 } })).status, 200);

  const goodRes = await request('/api/inference/routes/route-good', {
    auth: true, method: 'PUT',
    body: { connectionId: 'conn-a-1', model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500 },
  });
  assert.equal(goodRes.status, 200);
  const goodInitial = await goodRes.json();
  assert.ok(typeof goodInitial.revision === 'string' && goodInitial.revision.length > 0, 'route must expose revision');

  const fastRes = await request('/api/inference/routes/route-fast', {
    auth: true, method: 'PUT',
    body: { connectionId: 'conn-b-1', model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200 },
  });
  assert.equal(fastRes.status, 200);
  const fastInitial = await fastRes.json();

  const memoRes = await request('/api/inference/routes/route-memo', {
    auth: true, method: 'PUT',
    body: { connectionId: 'conn-a-2', model: 'memo-v1', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900 },
  });
  assert.equal(memoRes.status, 200);
  const memoInitial = await memoRes.json();

  assert.equal((await request('/api/inference/chat-catalogue', {
    auth: true, method: 'PUT',
    body: { descriptions: { 'route-good': 'Soigné', 'route-fast': 'Rapide' }, defaultRouteId: 'route-good', fallbackOrder: ['route-fast'] },
  })).status, 200);

  // 1. Produce an initial response with Good (beta-v3 at 500/1500).
  const { id: threadId } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${threadId}/messages`, { cookie, body: { message: 'Premier appel', model: 'route-good' } })).status, 202);
  const firstRun = await finished(request, cookie, threadId);
  assert.equal(firstRun.status, 'complete');
  const firstAssistant = firstRun.messages.findLast(m => m.role === 'assistant');
  assert.equal(firstAssistant.model.model, 'beta-v3');
  assert.equal(firstAssistant.model.inputCreditsPerMillion, 500);

  // 2. Stale expectedRevision is refused (409 revision_conflict).
  const staleRes = await request('/api/inference/routes/route-good', {
    auth: true, method: 'PUT',
    body: {
      connectionId: 'conn-a-1', model: 'alpha-v2', usage: 'chat', name: 'Good',
      inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
      approve: true, approvedBy: 'supplier@example.test', expectedRevision: 'stale-revision',
    },
  });
  assert.equal(staleRes.status, 409);
  assert.equal((await staleRes.json()).error, 'revision_conflict');

  // 3. Explicit approval with matching expectedRevision succeeds and records approval metadata.
  const approvedRes = await request('/api/inference/routes/route-good', {
    auth: true, method: 'PUT',
    body: {
      connectionId: 'conn-a-1', model: 'alpha-v2', usage: 'chat', name: 'Good',
      inputCreditsPerMillion: 200, outputCreditsPerMillion: 600,
      approve: true, approvedBy: 'supplier@example.test', expectedRevision: goodInitial.revision,
    },
  });
  assert.equal(approvedRes.status, 200);
  const goodUpdated = await approvedRes.json();
  assert.equal(goodUpdated.model, 'alpha-v2');
  assert.equal(goodUpdated.inputCreditsPerMillion, 200);
  assert.equal(goodUpdated.outputCreditsPerMillion, 600);
  assert.equal(goodUpdated.approvedBy, 'supplier@example.test');
  assert.ok(typeof goodUpdated.approvedAt === 'string' && goodUpdated.approvedAt.length > 0);
  assert.notEqual(goodUpdated.revision, goodInitial.revision);

  // 4. Subsequent call on Good hits alpha-v2 at 200/600 tariffs.
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${threadId}/messages`, { cookie, body: { message: 'Deuxième appel', model: 'route-good' } })).status, 202);
  const secondRun = await finished(request, cookie, threadId);
  assert.equal(secondRun.status, 'complete');
  const assistants = secondRun.messages.filter(m => m.role === 'assistant');
  assert.equal(assistants.length, 2);
  // Past response remains completely unchanged!
  assert.equal(assistants[0].model.model, 'beta-v3');
  assert.equal(assistants[0].model.inputCreditsPerMillion, 500);
  // New response uses alpha-v2 at 200/600!
  assert.equal(assistants[1].model.model, 'alpha-v2');
  assert.equal(assistants[1].model.inputCreditsPerMillion, 200);

  // 5. Verify credit ledger & model_attempt traces: 500 for first call, 200 for second call.
  const usageRows = (await db.query('select model, weighted_microcredits, charged_microcredits from gaia_credit_usage order by occurred_at')).rows;
  assert.equal(usageRows.length, 2);
  assert.match(usageRows[0].model, /beta-v3/);
  assert.equal(Number(usageRows[0].weighted_microcredits), 500_000_000);
  assert.match(usageRows[1].model, /alpha-v2/);
  assert.equal(Number(usageRows[1].weighted_microcredits), 200_000_000);

  const attemptRows = (await db.query('select trace from gaia_chat.model_attempt order by occurred_at')).rows;
  assert.equal(attemptRows.length, 2);
  assert.equal(attemptRows[0].trace.model, 'beta-v3');
  assert.equal(attemptRows[0].trace.inputCreditsPerMillion, 500);
  assert.equal(attemptRows[1].trace.model, 'alpha-v2');
  assert.equal(attemptRows[1].trace.inputCreditsPerMillion, 200);

  await db.end();
  // 6. Fast, mémoire, and chat settings remain completely untouched.
  const fastAfter = await (await request('/api/inference/routes/route-fast', { auth: true })).json();
  const memoAfter = await (await request('/api/inference/routes/route-memo', { auth: true })).json();
  assert.deepEqual(fastAfter, fastInitial);
  assert.deepEqual(memoAfter, memoInitial);
  const settingsAfter = await (await request('/api/inference/chat-catalogue', { auth: true })).json();
  assert.deepEqual(settingsAfter, { descriptions: { 'route-good': 'Soigné', 'route-fast': 'Rapide' }, defaultRouteId: 'route-good', fallbackOrder: ['route-fast'] });

  // 7. Rotating connection key (#218) does NOT alter route revision or approval metadata.
  assert.equal((await request('/api/inference/connections/conn-a-1', { auth: true, method: 'PUT', body: { label: 'A/clé 1', endpoint: `${serviceA.origin}/v1`, key: keys.a1Rotated } })).status, 200);
  const goodAfterRotation = await (await request('/api/inference/routes/route-good', { auth: true })).json();
  assert.equal(goodAfterRotation.revision, goodUpdated.revision);
  assert.equal(goodAfterRotation.approvedBy, 'supplier@example.test');
  assert.equal(goodAfterRotation.approvedAt, goodUpdated.approvedAt);
});
