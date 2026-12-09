// The inference calls of this instance are resolved from the configuration the supplier console pushed
// (ticket #211): the endpoint, the decrypted key and the model id of a stored route, never from a deployment
// constant, and the model a generic OpenAI-compatible service reports must be the exact model the route names.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer inference-fixture-provision-secret';
const origin = 'https://inference.example.test';
const keys = { a1: 'cle-de-test-A-1-0123456789', b1: 'cle-de-test-B-1-0123456789' };

async function tenant(t, { inferenceUrl, testOrigins }) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_inference_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test', PORT: '0',
      PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'inference-fixture-auth-secret-long',
      PROVISION_SECRET: authorization.slice(7), GAIA_TEST_INFERENCE_URL: inferenceUrl, GAIA_DEV_OPENROUTER_KEY: '',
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
  const email = 'inference@example.test', password = 'Inference-fiction-2026';
  const invite = await request('/api/provision', { auth: true, body: { email, name: 'Fiction', logoUrl: '', color: '#315c49' } });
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
  assert.equal((await request('/api/admin/credits/allocations', { method: 'PUT', cookie, body: { cycleId, reason: 'Fiction', allocations: [{ memberId: members[0].id, previousBudget: 0, budget: 100 }] } })).status, 200);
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

// A synthetic OpenAI-compatible service on this machine: it records what it is asked, and with which
// authorization, and reports the model it was asked for unless `reportedModel` says otherwise.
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
    event([], { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
    outgoing.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, received };
}

test('a chat call is resolved from the stored route: its endpoint, its key and its exact model id', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const service = await syntheticService(t);
  const other = await syntheticService(t);
  const substituted = await syntheticService(t, { reportedModel: 'beta-v4' });
  // The development endpoint of this instance: a stored route must never send anything there.
  const development = await syntheticService(t);
  const request = await tenant(t, { inferenceUrl: `${development.origin}/v1`, testOrigins: [service, other, substituted, development].map(({ origin }) => origin).join(',') });
  const cookie = await login(request);
  const connectionId = 'connexion-a-cle-1', routeId = 'development-flash';
  const pushed = await request(`/api/inference/connections/${connectionId}`, { auth: true, method: 'PUT', body: { label: 'A/clé 1', endpoint: `${service.origin}/v1`, key: keys.a1 } });
  assert.equal(pushed.status, 200);
  const routed = await request(`/api/inference/routes/${routeId}`, { auth: true, method: 'PUT', body: { connectionId, model: 'alpha-v2', usage: 'chat', name: 'Alpha', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 } });
  assert.equal(routed.status, 200);

  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Premier texte fictif' } })).status, 202);
  const view = await finished(request, cookie, id);
  assert.equal(view.status, 'complete', JSON.stringify(view));

  // The call went to the declared endpoint of the connection, with the key of that connection, and asked for
  // the model id the stored route names; a generic service is not sent gateway-specific pinning.
  assert.equal(service.received.length, 1);
  assert.equal(service.received[0].url, '/v1/chat/completions');
  assert.equal(service.received[0].authorization, `Bearer ${keys.a1}`);
  assert.equal(service.received[0].body.model, 'alpha-v2');
  assert.equal(Object.hasOwn(service.received[0].body, 'provider'), false);
  assert.equal(development.received.length, 0, 'the key is never sent to another address');
  assert.equal(view.messages.at(-1).model.model, 'alpha-v2', 'the model actually called is traced');
  assert.equal(view.messages.at(-1).model.connectionId, connectionId);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 7);

  // The route may be pointed at another connection of the space; its key and endpoint then apply.
  assert.equal((await request('/api/inference/connections/connexion-b-cle-1', { auth: true, method: 'PUT', body: { label: 'B/clé 1', endpoint: `${other.origin}/v1`, key: keys.b1 } })).status, 200);
  assert.equal((await request(`/api/inference/routes/${routeId}`, { auth: true, method: 'PUT', body: { connectionId: 'connexion-b-cle-1', model: 'beta-v3', usage: 'chat', name: 'Beta', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 } })).status, 200);
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Deuxième texte fictif' } })).status, 202);
  const second = await finished(request, cookie, id);
  assert.equal(second.status, 'complete', JSON.stringify(second));
  assert.equal(other.received.length, 1);
  assert.equal(other.received[0].authorization, `Bearer ${keys.b1}`);
  assert.equal(other.received[0].body.model, 'beta-v3');
  assert.equal(service.received.length, 1, 'the first connection is not asked again');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 14);

  // A service that reports another model is never silently accepted: the answer is refused, with no second
  // attempt and nothing charged for it.
  assert.equal((await request('/api/inference/connections/connexion-c-cle-1', { auth: true, method: 'PUT', body: { label: 'C/clé 1', endpoint: `${substituted.origin}/v1`, key: keys.a1 } })).status, 200);
  assert.equal((await request(`/api/inference/routes/${routeId}`, { auth: true, method: 'PUT', body: { connectionId: 'connexion-c-cle-1', model: 'beta-v3', usage: 'chat', name: 'Beta', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 } })).status, 200);
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Troisième texte fictif' } })).status, 202);
  const refused = await finished(request, cookie, id);
  assert.equal(refused.status, 'error', JSON.stringify(refused));
  assert.equal(substituted.received.length, 1, 'no second attempt after an unapproved reported model');
  assert.equal(substituted.received[0].body.model, 'beta-v3');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 14, 'a substituted answer is not charged');
  assert.equal(other.received.length, 1, 'no fallback to another connection');
});
