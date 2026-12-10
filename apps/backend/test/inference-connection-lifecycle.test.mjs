// Key rotation and emergency disable of an inference connection on a tenant instance (ticket #218).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer inference-lifecycle-provision-secret';
const origin = 'https://lifecycle.example.test';
const keys = {
  a1: 'cle-de-test-A-1-0123456789',
  b1: 'cle-de-test-B-1-0123456789',
  b1Rotated: 'cle-de-test-B-1-rotated-0123456789',
};

async function createDatabase(t) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_lifecycle_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  t.after(async () => {
    await pool.query(`drop database ${database} with (force)`);
    await pool.end();
  });
  return connection.href;
}

async function startServer(t, dbHref, { inferenceUrl, testOrigins }) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: '0',
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: dbHref,
      BETTER_AUTH_SECRET: 'lifecycle-fixture-auth-secret-long',
      PROVISION_SECRET: authorization.slice(7),
      GAIA_TEST_INFERENCE_URL: inferenceUrl,
      GAIA_DEV_OPENROUTER_KEY: '',
      GAIA_INFERENCE_TEST_ORIGINS: testOrigins,
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  let active = true;
  t.after(async () => {
    if (active) {
      child.kill();
      await closed;
    }
  });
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
  const request = (path, { body, auth, cookie, method = body ? 'POST' : 'GET' } = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      signal: AbortSignal.timeout(10_000),
      headers: {
        origin,
        ...(auth ? { authorization } : {}),
        ...(cookie ? { cookie } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const stop = async () => {
    if (!active) return;
    active = false;
    child.kill();
    await closed;
  };
  return { request, stop, output: () => stdout + stderr };
}

async function login(request) {
  const email = 'lifecycle@example.test', password = 'Lifecycle-fiction-2026';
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
  const { cycleId } = await (await request('/api/credits/initialize', { auth: true, body: { startsOn, endsOn, envelope: 100 } })).json();
  assert.equal((await request('/api/admin/credits/allocations', {
    method: 'PUT', cookie,
    body: { cycleId, reason: 'Lifecycle', allocations: [{ memberId: members[0].id, previousBudget: 0, budget: 100 }] },
  })).status, 200);
  return cookie;
}

async function finished(request, cookie, id) {
  for (let i = 0; i < 200; i++) {
    const result = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  assert.fail('Generation did not finish');
}

// Synthetic OpenAI-compatible service that can hold responses open on demand and detect client aborts.
async function controllableService(t, { status = 200 } = {}) {
  const received = [];
  const held = [];
  const server = createServer(async (incoming, outgoing) => {
    let text = '';
    for await (const chunk of incoming) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    const entry = { url: incoming.url, authorization: incoming.headers.authorization, model: body?.model, aborted: false };
    received.push(entry);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    outgoing.on('close', () => {
      if (!outgoing.writableEnded) {
        entry.aborted = true;
        release();
      }
    });
    if (body?.messages?.some(m => typeof m.content === 'string' && m.content.includes('HOLD'))) {
      held.push({ release, entry });
      await gate;
      if (entry.aborted) return;
    }
    if (status >= 400) {
      outgoing.writeHead(status, { 'content-type': 'application/json' });
      outgoing.end(JSON.stringify({ error: { message: 'upstream unavailable' } }));
      return;
    }
    const model = body?.model ?? 'unknown';
    outgoing.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (choices, usage) => outgoing.write(`data: ${JSON.stringify({ id: `fixture-${received.length}`, object: 'chat.completion.chunk', created: 1, model, choices, usage })}\n\n`);
    event([{ index: 0, delta: { role: 'assistant', content: 'Réponse synthétique.' }, finish_reason: null }]);
    event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    event([], { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
    outgoing.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    received,
    async waitHeld(count = 1) {
      for (let i = 0; i < 200; i++) {
        if (held.length >= count) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.fail(`Expected ${count} held request(s), got ${held.length}`);
    },
    releaseAll() {
      while (held.length) held.shift().release();
    },
  };
}

test('key rotation keeps routes approved and in-flight calls un-replayed; emergency disable aborts only its connection and persists', { skip: !databaseUrl }, async t => {
  const serviceA = await controllableService(t);
  const serviceB = await controllableService(t);
  const dbHref = await createDatabase(t);
  let server = await startServer(t, dbHref, {
    inferenceUrl: `${serviceA.origin}/v1`,
    testOrigins: `${serviceA.origin},${serviceB.origin}`,
  });
  const cookie = await login(server.request);

  const connA = 'conn_alpes_a1';
  const connB = 'conn_alpes_b1';
  const routeA = 'route_alpes_a1';
  const routeB = 'route_alpes_b1';

  assert.equal((await server.request(`/api/inference/connections/${connA}`, {
    method: 'PUT', auth: true, body: { label: 'A/clé 1', endpoint: `${serviceA.origin}/v1`, key: keys.a1 },
  })).status, 200);
  assert.equal((await server.request(`/api/inference/connections/${connB}`, {
    method: 'PUT', auth: true, body: { label: 'B/clé 1', endpoint: `${serviceB.origin}/v1`, key: keys.b1 },
  })).status, 200);

  assert.equal((await server.request(`/api/inference/routes/${routeA}`, {
    method: 'PUT', auth: true,
    body: { connectionId: connA, model: 'alpha-v2', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, approve: true, approvedBy: 'op@example.test' },
  })).status, 200);
  const initialRouteB = await (await server.request(`/api/inference/routes/${routeB}`, {
    method: 'PUT', auth: true,
    body: { connectionId: connB, model: 'flash-v4', usage: 'chat', name: 'Flash', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, approve: true, approvedBy: 'op@example.test' },
  })).json();

  const sendChat = (threadId, message, model) => server.request(`/api/agent-controller/gaia-chat/sessions/${threadId}/messages`, {
    method: 'POST', cookie, body: { message, model },
  });
  const threadRotate = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  assert.equal((await sendChat(threadRotate.id, 'HOLD avant rotation', routeB)).status, 202);
  await serviceB.waitHeld(1);

  const rotatedRes = await server.request(`/api/inference/connections/${connB}`, {
    method: 'PUT', auth: true, body: { label: 'B/clé 1', endpoint: `${serviceB.origin}/v1`, key: keys.b1Rotated },
  });
  assert.equal(rotatedRes.status, 200);
  const rotatedBody = await rotatedRes.json();
  assert.equal(rotatedBody.id, connB);
  assert.equal('key' in rotatedBody, false, 'key is never returned');

  // Route B kept its revision & approval without re-approval.
  const routeBAfter = await (await server.request(`/api/inference/routes/${routeB}`, { auth: true })).json();
  assert.equal(routeBAfter.revision, initialRouteB.revision);
  assert.equal(routeBAfter.approvedBy, initialRouteB.approvedBy);
  assert.equal(routeBAfter.approvedAt, initialRouteB.approvedAt);

  // Release the in-flight call: it finishes with the OLD key and is not replayed.
  serviceB.releaseAll();
  const afterHold = await finished(server.request, cookie, threadRotate.id);
  assert.equal(afterHold.status, 'complete');
  assert.equal(serviceB.received.length, 1);
  assert.equal(serviceB.received[0].authorization, `Bearer ${keys.b1}`);

  // Next call on connB uses the NEW key without re-approving the route.
  const threadNext = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  assert.equal((await sendChat(threadNext.id, 'Après rotation', routeB)).status, 202);
  assert.equal((await finished(server.request, cookie, threadNext.id)).status, 'complete');
  assert.equal(serviceB.received.length, 2);
  assert.equal(serviceB.received[1].authorization, `Bearer ${keys.b1Rotated}`);

  // 2. Emergency disable on connB while one call on connA and one call on connB are both in-flight.
  const threadA = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  const threadB = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  assert.equal((await sendChat(threadA.id, 'HOLD sur A', routeA)).status, 202);
  assert.equal((await sendChat(threadB.id, 'HOLD sur B', routeB)).status, 202);
  await Promise.all([serviceA.waitHeld(1), serviceB.waitHeld(1)]);

  const disableRes = await server.request(`/api/inference/connections/${connB}/disable`, { method: 'POST', auth: true });
  assert.equal(disableRes.status, 200);
  const disabled = await disableRes.json();
  assert.equal(disabled.id, connB);
  assert.ok(disabled.disabledAt);
  assert.equal(disabled.aborted, 1);

  // In-flight call on connB is aborted; in-flight call on connA is released and completes normally.
  const resultB = await finished(server.request, cookie, threadB.id);
  assert.equal(resultB.status, 'stopped');
  assert.equal(serviceB.received[2].aborted, true);

  serviceA.releaseAll();
  const resultA = await finished(server.request, cookie, threadA.id);
  assert.equal(resultA.status, 'complete');

  // New call on disabled connB is blocked before any outbound request.
  const receivedBCount = serviceB.received.length;
  const threadBlocked = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  const blockedRes = await sendChat(threadBlocked.id, 'Nouveau sur B désactivée', routeB);
  assert.equal(blockedRes.status, 503);
  assert.equal(serviceB.received.length, receivedBCount, 'no outbound request sent for disabled connection');

  // New call on connA continues to succeed.
  const threadA2 = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  assert.equal((await sendChat(threadA2.id, 'Nouveau sur A active', routeA)).status, 202);
  assert.equal((await finished(server.request, cookie, threadA2.id)).status, 'complete');

  // 3. Restart server: disabled state persists across restarts.
  await server.stop();
  server = await startServer(t, dbHref, {
    inferenceUrl: `${serviceA.origin}/v1`,
    testOrigins: `${serviceA.origin},${serviceB.origin}`,
  });
  const persisted = await (await server.request(`/api/inference/connections/${connB}`, { auth: true })).json();
  assert.ok(persisted.disabledAt);
  const blockedAfterRestart = await sendChat(threadBlocked.id, 'Après redémarrage', routeB);
  assert.equal(blockedAfterRestart.status, 503);
  assert.equal(serviceB.received.length, receivedBCount);
  const logs = server.output();
  for (const secretKey of Object.values(keys)) {
    assert.equal(logs.includes(secretKey), false, 'no key ever appears in logs');
  }
});

test('conversational fallback skips disabled reserve connection and succeeds on next enabled reserve', { skip: !databaseUrl }, async t => {
  const servicePrimary = await controllableService(t, { status: 503 });
  const serviceDisabled = await controllableService(t);
  const serviceBackup = await controllableService(t);
  const dbHref = await createDatabase(t);
  const server = await startServer(t, dbHref, {
    inferenceUrl: `${servicePrimary.origin}/v1`,
    testOrigins: `${servicePrimary.origin},${serviceDisabled.origin},${serviceBackup.origin}`,
  });
  const cookie = await login(server.request);

  const connections = [
    ['conn_primary', 'P/clé 1', servicePrimary.origin, keys.a1],
    ['conn_disabled', 'D/clé 1', serviceDisabled.origin, keys.b1],
    ['conn_backup', 'S/clé 1', serviceBackup.origin, keys.b1Rotated],
  ];
  for (const [id, label, originUrl, key] of connections) {
    assert.equal((await server.request(`/api/inference/connections/${id}`, {
      method: 'PUT', auth: true, body: { label, endpoint: `${originUrl}/v1`, key },
    })).status, 200);
  }

  const routes = [
    ['route_primary', 'conn_primary', 'primary-v1', 'Primary'],
    ['route_disabled', 'conn_disabled', 'disabled-v1', 'Disabled Reserve'],
    ['route_backup', 'conn_backup', 'backup-v1', 'Backup Reserve'],
  ];
  for (const [id, connectionId, model, name] of routes) {
    assert.equal((await server.request(`/api/inference/routes/${id}`, {
      method: 'PUT', auth: true,
      body: { connectionId, model, usage: 'chat', name, inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, approve: true, approvedBy: 'op@example.test' },
    })).status, 200);
  }

  assert.equal((await server.request('/api/inference/chat-catalogue', {
    method: 'PUT', auth: true,
    body: {
      descriptions: { route_primary: 'Primary', route_disabled: 'Disabled', route_backup: 'Backup' },
      defaultRouteId: 'route_primary',
      fallbackOrder: ['route_disabled', 'route_backup'],
    },
  })).status, 200);

  assert.equal((await server.request('/api/inference/connections/conn_disabled/disable', { method: 'POST', auth: true })).status, 200);

  const thread = await (await server.request('/api/chat/threads', { method: 'POST', cookie, body: {} })).json();
  const sent = await server.request(`/api/agent-controller/gaia-chat/sessions/${thread.id}/messages`, {
    method: 'POST', cookie, body: { message: 'Repli après connexion désactivée', model: 'route_primary' },
  });
  assert.equal(sent.status, 202);
  const result = await finished(server.request, cookie, thread.id);
  assert.equal(result.status, 'complete');
  assert.equal(servicePrimary.received.length, 1);
  assert.equal(serviceDisabled.received.length, 0);
  assert.equal(serviceBackup.received.length, 1);
  assert.equal(result.fallbackModel?.id, 'route_backup');
});
