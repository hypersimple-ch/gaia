import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { fundFirstMember } from './credit-setup.mjs';
import { accountMenuOf } from '../../../scripts/recette-account-menu.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer catalogue-fixture-provision-secret';
const origin = 'https://catalogue.example.test';
const connectionKey = 'cle-fixture-catalogue-0123456789';

async function tenant(t, environment, testOrigins = '', publicOrigin = origin) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_catalogue_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  let child, closed, port;
  async function start() {
    child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
      stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: environment, PORT: '0',
        PUBLIC_ORIGIN: publicOrigin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'catalogue-fixture-auth-secret-long',
        PROVISION_SECRET: authorization.slice(7), GAIA_INFERENCE_TEST_ORIGINS: testOrigins,
      },
    });
    closed = new Promise(resolve => child.once('close', resolve));
    port = await new Promise((resolve, reject) => {
      let stdout = '', stderr = '';
      child.stderr.on('data', data => { stderr += data; });
      child.stdout.on('data', data => {
        stdout += data;
        const match = /^Gaia backend listening on port (\d+)$/m.exec(stdout);
        if (match) resolve(Number(match[1]));
      });
      child.once('close', code => reject(new Error(`${code}: ${stderr || stdout}`)));
    });
  }
  t.after(async () => { child.kill(); await closed; await pool.query(`drop database ${database} with (force)`); await pool.end(); });
  await start();
  const request = async (path, { body, auth, cookie, method = body ? 'POST' : 'GET' } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal: AbortSignal.timeout(10_000), headers: { origin: publicOrigin, ...(auth ? { authorization } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  Object.defineProperty(request, 'port', { get: () => port });
  request.restart = async () => { child.kill('SIGKILL'); await closed; await start(); };
  request.expireCycle = async (cycleId, startsOn) => {
    const tenantPool = new pg.Pool({ connectionString: connection.href });
    try { await tenantPool.query('UPDATE gaia_credit_cycle SET starts_on = $2::date - 28, ends_on = $2::date WHERE id = $1', [cycleId, startsOn]); }
    finally { await tenantPool.end(); }
  };
  request.query = async (sqlText, parameters = []) => {
    const tenantPool = new pg.Pool({ connectionString: connection.href });
    try { return (await tenantPool.query(sqlText, parameters)).rows; }
    finally { await tenantPool.end(); }
  };
  return request;
}

const email = 'catalogue@example.test', password = 'Catalogues-fiction-2026';
const sessionOf = response => response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');

async function login(request) {
  const invite = await request('/api/provision', { auth: true, body: { email, name: 'Fiction', color: '#315c49' } });
  assert.equal(invite.status, 200);
  const token = new URLSearchParams(new URL((await invite.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { body: { token, password } })).status, 204);
  const session = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(session.status, 200);
  const cookie = sessionOf(session);
  await fundFirstMember(request, cookie, { envelope: 100 });
  return cookie;
}

async function finished(request, cookie, id) {
  for (let i = 0; i < 100; i++) {
    const result = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail('Generation did not finish');
}

async function pushConnection(request, id, label, endpoint, key = connectionKey) {
  const response = await request(`/api/inference/connections/${id}`, { auth: true, method: 'PUT', body: { label, endpoint, key } });
  assert.equal(response.status, 200);
  return response.json();
}

async function pushRoute(request, id, body) {
  const response = await request(`/api/inference/routes/${id}`, { auth: true, method: 'PUT', body });
  assert.equal(response.status, 200);
  return response.json();
}

async function pushChatCatalogue(request, value) {
  const response = await request('/api/inference/chat-catalogue', { auth: true, method: 'PUT', body: value });
  assert.equal(response.status, 200);
  return response.json();
}

async function configureFlash(request, serviceOrigin, { name = 'Gaia Flash', description = 'Rédaction, traduction et synthèse rapide.', condensation = false } = {}) {
  await pushConnection(request, 'conn-fixture', 'Service/clé 1', `${serviceOrigin}/v1`);
  await pushRoute(request, 'route-flash', {
    connectionId: 'conn-fixture', model: 'deepseek/deepseek-v4.1-flash-20260910', usage: 'chat', name,
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000, approve: true, approvedBy: 'supplier@example.test',
  });
  await pushChatCatalogue(request, { descriptions: { 'route-flash': description }, defaultRouteId: 'route-flash', fallbackOrder: ['route-flash'] });
  if (condensation) {
    await pushRoute(request, 'route-condensation', {
      connectionId: 'conn-fixture', model: 'qwen/qwen3.8-flash-20260826', usage: 'condensation', name: 'Condensation du contexte',
      inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
    });
  }
}

async function fakeInference(t, badCall, controls = {}) {
  const calls = [];
  const fixture = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const input = JSON.parse(text);
    calls.push(input);
    const callNumber = calls.length;
    const auxiliary = input.model === 'qwen/qwen3.8-flash-20260826';
    if (controls.refuseCalls?.has(calls.length) || auxiliary && controls.auxiliaryMode === 'refuse') {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 404, message: `No endpoints found for ${input.model}.` } }));
    }
    if (auxiliary && controls.auxiliaryMode === 'hold') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      return;
    }
    if (input.stream !== true) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: `fixture-${calls.length}`, object: 'chat.completion', created: 1, model: auxiliary && controls.auxiliaryMode === 'foreign' ? 'qwen/qwen3.8-flash-other' : input.model,
        choices: [{ index: 0, message: { role: 'assistant', content: '<observations>\n- Synthèse fictive : dossier BLEU-42.\n</observations>' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const model = calls.length === badCall || auxiliary && controls.auxiliaryMode === 'foreign' ? 'unapproved-version' : input.model;
    const event = (choices, usage) => res.write(`data: ${JSON.stringify({ id: `fixture-${callNumber}`, object: 'chat.completion.chunk', created: 1, model, choices, usage })}\n\n`);
    const reply = auxiliary
      ? '<observations>\n- Synthèse fictive : dossier BLEU-42.\n</observations>'
      : controls.replyForCall?.(callNumber) ?? `Fiction ${calls.length}`;
    event([{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }]);
    if (auxiliary && controls.auxiliaryMode === 'hold-after-usage') {
      event([], { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
      return;
    }
    const finish = () => {
      event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
      const usage = controls.exhaustCalls?.has(callNumber) ? { prompt_tokens: 100, completion_tokens: 0, total_tokens: 100 } : { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 };
      event([], usage);
      res.end('data: [DONE]\n\n');
    };
    if (controls.holdCalls?.has(callNumber)) controls.holdCalls.set(callNumber, finish);
    else finish();
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => fixture.close());
  return { calls, origin: `http://127.0.0.1:${fixture.address().port}` };
}

test('an exhausted expired cycle cannot interrupt a concurrent funded conversation in the renewed cycle', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const controls = { holdCalls: new Map([[1, null], [2, null]]), exhaustCalls: new Set([1]) };
  const { origin: serviceOrigin } = await fakeInference(t, undefined, controls);
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  await configureFlash(request, serviceOrigin);
  const admin = async () => (await request('/api/admin/credits', { cookie })).json();
  const initial = await admin();
  const start = async (message) => {
    const res = await request('/api/chat/threads', { cookie, body: { message } });
    assert.equal(res.status, 202, await res.clone().text());
    return (await res.json()).id;
  };
  async function held(call) {
    for (let i = 0; i < 100 && !controls.holdCalls.get(call); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(typeof controls.holdCalls.get(call), 'function');
  }
  const oldId = await start('Ancien cycle');
  await held(1);
  await request.expireCycle(initial.cycle.id, initial.cycle.startsOn);
  const renewed = await admin();
  assert.notEqual(renewed.cycle.id, initial.cycle.id);
  assert.equal(renewed.cycle.consumed, 0);
  const newId = await start('Nouveau cycle');
  await held(2);
  controls.holdCalls.get(1)();
  assert.equal((await finished(request, cookie, oldId)).status, 'limited');
  assert.equal((await (await request(`/api/chat/threads/${newId}`, { cookie })).json()).status, 'running');
  controls.holdCalls.get(2)();
  assert.equal((await finished(request, cookie, newId)).status, 'complete');
  assert.equal((await admin()).cycle.consumed, 7);
});

test('approved conversational fallback uses the actual route and preserves the preferred name after certified refusal', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const calls = [];
  const fixture = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    calls.push(body);
    if ([1, 5, 6, 8, 10].includes(calls.length)) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 404, message: `No endpoints found for ${body.model}.` } }));
    }
    if (calls.length === 3) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 404, message: `No endpoints found for ${body.model}.`, usage: { prompt_tokens: 3 } } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (calls.length === 9) {
      res.flushHeaders();
      return;
    }
    const event = (choices, usage) => res.write(`data: ${JSON.stringify({ id: 'fallback-fixture', object: 'chat.completion.chunk', created: 1, model: body.model, choices, usage })}\n\n`);
    event([{ index: 0, delta: { role: 'assistant', content: 'Secours fictif' }, finish_reason: null }]);
    if (calls.length === 4) {
      return setTimeout(() => res.destroy(), 50);
    }
    event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    event([], calls.length === 11 ? { prompt_tokens: 60, completion_tokens: 30, total_tokens: 90 } : { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => fixture.close());
  const serviceOrigin = `http://127.0.0.1:${fixture.address().port}`;
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  await pushConnection(request, 'conn-fixture', 'Service/clé 1', `${serviceOrigin}/v1`);
  await pushRoute(request, 'route-flash', { connectionId: 'conn-fixture', model: 'deepseek/deepseek-v4.1-flash-20260910', usage: 'chat', name: 'Gaia Flash', inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000 });
  await pushRoute(request, 'route-secours', { connectionId: 'conn-fixture', model: 'fixture/alternate-20261204', usage: 'chat', name: 'Secours', inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000 });
  await pushRoute(request, 'route-reserve', { connectionId: 'conn-fixture', model: 'fixture/reserve-20261204', usage: 'chat', name: 'Réserve', inputCreditsPerMillion: 3_000_000, outputCreditsPerMillion: 6_000_000 });
  assert.equal((await request('/api/inference/chat-catalogue', { auth: true, method: 'PUT', body: { fallbackOrder: ['route-inconnue'] } })).status, 400);
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Rédaction rapide.', 'route-secours': 'Fiction', 'route-reserve': 'Fiction' },
    defaultRouteId: 'route-flash', fallbackOrder: ['route-flash', 'route-secours', 'route-reserve'],
  });
  const preferred = (await (await request('/api/chat/models', { cookie })).json()).models.find(item => item.default);
  const created = await request('/api/chat/threads', { cookie, body: { message: 'Fiction de secours', model: preferred.id } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const result = await finished(request, cookie, id);
  assert.equal(result.status, 'complete', JSON.stringify(result));
  assert.equal(result.preferredModel, preferred.id);
  assert.equal(result.messages.find(message => message.role === 'assistant').model.name, 'Secours');
  assert.equal(result.messages.find(message => message.role === 'assistant').fallback, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].model, 'fixture/alternate-20261204');
  assert.equal(Object.hasOwn(calls[1], 'provider'), false);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 14);
  const alternate = (await (await request('/api/chat/models', { cookie })).json()).models.find(item => item.name === 'Secours');
  const send = (message, model = preferred.id) => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message, model } });
  for (const message of ['Issue inconnue', 'Résultat partiel']) {
    assert.equal((await send(message)).status, 202);
    assert.equal((await finished(request, cookie, id)).status, 'error');
  }
  assert.equal(calls.length, 4, 'no fallback on ambiguous or partial outcomes');
  assert.equal((await send('Brouillon à garder', alternate.id)).status, 202);
  const unavailable = await finished(request, cookie, id);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.draft, 'Brouillon à garder');
  assert.ok(!unavailable.messages.some(message => message.text === unavailable.draft), JSON.stringify(unavailable.messages));
  assert.equal(unavailable.preferredModel, preferred.id);
  assert.equal(calls.length, 6, 'both approved distinct routes refused; no third attempt');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 14);
  await request.restart();
  assert.equal((await finished(request, cookie, id)).draft, unavailable.draft);
  assert.ok(!(await finished(request, cookie, id)).messages.some(message => message.text === unavailable.draft));
  assert.equal((await send('Incompatible', 'unknown-route-id')).status, 503);
  assert.equal(calls.length, 6, 'unknown preference must not trigger an automatic paid call');
  await request.query('DELETE FROM gaia_inference_route WHERE id = $1', [alternate.id]);
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Rédaction rapide.', 'route-reserve': 'Fiction' },
    defaultRouteId: 'route-flash', fallbackOrder: ['route-reserve', 'route-flash'],
  });
  assert.equal((await send('Choix retiré', alternate.id)).status, 202);
  const preflight = await finished(request, cookie, id);
  assert.equal(preflight.status, 'complete');
  assert.equal(preflight.preferredModel, alternate.id);
  assert.equal(preflight.messages.at(-1).model.name, 'Réserve');
  assert.equal(preflight.messages.at(-1).fallback, true);
  assert.equal(calls.length, 7, 'known withdrawn preference uses only the first eligible approved route');
  assert.doesNotMatch(JSON.stringify(calls[6].messages), /Brouillon à garder|Incompatible/);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 35);
  await pushRoute(request, 'route-secours', { connectionId: 'conn-fixture', model: 'fixture/alternate-20261204', usage: 'chat', name: 'Secours', inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000 });
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Rédaction rapide.', 'route-secours': 'Fiction', 'route-reserve': 'Fiction' },
    defaultRouteId: 'route-flash', fallbackOrder: ['route-flash', 'route-secours', 'route-reserve'],
  });
  const doomedCreated = await request('/api/chat/threads', { cookie, body: { message: 'Suppression pendant secours', model: preferred.id } });
  assert.equal(doomedCreated.status, 202, await doomedCreated.clone().text());
  const { id: doomed } = await doomedCreated.json();
  for (let i = 0; calls.length < 9 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(calls.length, 9);
  assert.equal((await request(`/api/chat/threads/${doomed}`, { cookie, method: 'DELETE' })).status, 204);
  assert.equal((await request(`/api/chat/threads/${doomed}`, { cookie })).status, 404);
  await request.restart();
  assert.equal((await request(`/api/chat/threads/${doomed}`, { cookie })).status, 404);
  assert.equal(calls.length, 9, 'deletion aborts the active fallback and cannot replay it');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 35);
  assert.equal((await send('Plafond fictif')).status, 202);
  const capped = await finished(request, cookie, id);
  assert.equal(capped.status, 'limited');
  assert.equal(capped.messages.at(-1).model.name, 'Secours');
  assert.equal(capped.preferredModel, preferred.id);
  assert.equal(calls.length, 11);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 100);
});

test('native condensation uses a separate approved and billed route without erasing history', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const controls = {};
  const { calls, origin: serviceOrigin } = await fakeInference(t, undefined, controls);
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  await configureFlash(request, serviceOrigin);
  let id;
  const send = message => id
    ? request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message } })
    : request('/api/chat/threads', { cookie, body: { message } });
  for (let turn = 1; turn <= 10; turn++) {
    const sent = await send(`Échange fictif ${turn}${turn === 1 ? ' BLEU-42' : ''}`);
    assert.equal(sent.status, 202, await sent.clone().text());
    if (!id) id = (await sent.json()).id;
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  const before = await finished(request, cookie, id);
  assert.equal(before.messages.length, 20);
  assert.equal((await send('Synthèse finale')).status, 503);
  const incompatible = await finished(request, cookie, id);
  assert.equal(incompatible.status, 'context_incompatible');
  assert.equal(incompatible.draft, 'Synthèse finale');
  assert.equal(calls.length, 10);
  await pushRoute(request, 'route-condensation', {
    connectionId: 'conn-fixture', model: 'qwen/qwen3.8-flash-20260826', usage: 'condensation', name: 'Condensation du contexte',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
  });
  assert.equal((await send('Synthèse finale')).status, 202);
  const after = await finished(request, cookie, id);
  assert.equal(after.status, 'complete', JSON.stringify(after));
  assert.deepEqual(after.messages.slice(0, 20), before.messages);
  assert.equal(calls.length, 12);
  assert.equal(calls[10].model, 'qwen/qwen3.8-flash-20260826');
  assert.equal(Object.hasOwn(calls[10], 'provider'), false);
  assert.equal(calls[10].max_tokens, 4096);
  assert.match(JSON.stringify(calls[10].messages), /Échange fictif 1 BLEU-42/);
  assert.equal(calls[11].model, 'deepseek/deepseek-v4.1-flash-20260910');
  assert.equal(calls[11].max_tokens, 4096);
  assert.match(JSON.stringify(calls[11].messages), /Synthèse fictive : dossier BLEU-42/);
  assert.doesNotMatch(JSON.stringify(calls[11].messages), /Échange fictif 1 BLEU-42/);
  assert.match(JSON.stringify(calls[11].messages), /Échange fictif 10/);
  assert.match(JSON.stringify(calls[11].messages), /Synthèse finale/);
  assert.match(after.messages.at(-1).context.summary, /BLEU-42/);
  assert.equal(after.messages.at(-1).context.model.model, 'qwen/qwen3.8-flash-20260826');
  assert.equal(Object.hasOwn(after.messages.at(-1).context.model, 'maxPrice'), false);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 84);
  await request.restart();
  assert.deepEqual((await finished(request, cookie, id)).messages, after.messages);
  assert.equal(calls.length, 12, 'no replay of condensation after restart');
  const earlier = before.messages.find(message => message.text === 'Échange fictif 2');
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie,
    body: { message: 'Variante sans condensation', editId: earlier.id, variantId: id } })).status, 202);
  const branch = await finished(request, cookie, id);
  assert.equal(branch.status, 'complete');
  assert.notEqual(branch.variantId, id);
  assert.doesNotMatch(JSON.stringify(calls[12].messages), /Synthèse fictive : dossier BLEU-42/);
  assert.equal((await request(`/api/chat/threads/${id}/variants/${id}/select`, { cookie, body: {} })).status, 204);
  assert.deepEqual((await finished(request, cookie, id)).messages, after.messages);
  const independentCreated = await request('/api/chat/threads', { cookie, body: { message: 'Conversation indépendante' } });
  assert.equal(independentCreated.status, 202, await independentCreated.clone().text());
  const { id: independent } = await independentCreated.json();
  assert.equal((await finished(request, cookie, independent)).status, 'complete');
  assert.doesNotMatch(JSON.stringify(calls[13].messages), /BLEU-42/);
  // Turn 12 on the condensed conversation reuses the variant's checkpoint without re-running condensation.
  assert.equal((await send('Suite sans re-condensation')).status, 202);
  const reused = await finished(request, cookie, id);
  assert.equal(reused.status, 'limited');
  assert.equal(calls.length, 15, 'turn 12 reuses the condensation checkpoint and calls chat directly');
  assert.equal(calls[14].model, 'deepseek/deepseek-v4.1-flash-20260910');
  assert.match(JSON.stringify(calls[14].messages), /Synthèse fictive : dossier BLEU-42/);
  assert.doesNotMatch(JSON.stringify(calls[14].messages), /Échange fictif 1 BLEU-42/);
});

test('condensation refusal and deletion during condensation never invoke conversational fallback', { timeout: 120_000, skip: !databaseUrl }, async t => {
  const controls = {};
  const { calls, origin: serviceOrigin } = await fakeInference(t, undefined, controls);
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  await configureFlash(request, serviceOrigin, { condensation: true });
  let id;
  const send = message => id
    ? request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message } })
    : request('/api/chat/threads', { cookie, body: { message } });
  for (let turn = 1; turn <= 10; turn++) {
    const sent = await send(`Échange fictif ${turn}${turn === 1 ? ' BLEU-42' : ''}`);
    assert.equal(sent.status, 202, await sent.clone().text());
    if (!id) id = (await sent.json()).id;
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  controls.auxiliaryMode = 'refuse';
  assert.equal((await send('Condensation refusée')).status, 202);
  const refused = await finished(request, cookie, id);
  assert.equal(refused.status, 'error');
  assert.equal(refused.draft, 'Condensation refusée');
  assert.equal(calls.length, 11, 'no fallback or conversational call after auxiliary refusal');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 70);
  controls.auxiliaryMode = 'hold';
  assert.equal((await send('Suppression pendant condensation')).status, 202);
  for (let i = 0; calls.length < 12 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(calls.length, 12);
  assert.equal((await request(`/api/chat/threads/${id}`, { cookie, method: 'DELETE' })).status, 204);
  assert.equal((await request(`/api/chat/threads/${id}`, { cookie })).status, 404);
  await request.restart();
  assert.equal((await request(`/api/chat/threads/${id}`, { cookie })).status, 404);
  assert.equal(calls.length, 12, 'deletion aborts and joins auxiliary generation without a conversational call');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 70);
});

test('condensation stop, receipt refusal and renewal settle the authorizing step only', { timeout: 90_000, skip: !databaseUrl }, async t => {
  const controls = {};
  const { calls, origin: serviceOrigin } = await fakeInference(t, undefined, controls);
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  await configureFlash(request, serviceOrigin, { condensation: true });
  let id;
  const session = () => `/api/agent-controller/gaia-chat/sessions/${id}`;
  for (let turn = 1; turn <= 10; turn++) {
    const sent = id
      ? await request(`${session()}/messages`, { cookie, body: { message: `Échange fictif ${turn}` } })
      : await request('/api/chat/threads', { cookie, body: { message: `Échange fictif ${turn}` } });
    assert.equal(sent.status, 202, await sent.clone().text());
    if (!id) id = (await sent.json()).id;
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  controls.auxiliaryMode = 'hold-after-usage';
  assert.equal((await request(`${session()}/messages`, { cookie, body: { message: 'Arrêt volontaire' } })).status, 202);
  for (let i = 0; calls.length < 11 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(calls.length, 11);
  // The fixture deliberately never finishes the response; allow its confirmed receipt to arrive.
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal((await request(`${session()}/abort`, { cookie, body: {} })).status, 204);
  const stopped = await finished(request, cookie, id);
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.draft, 'Arrêt volontaire');
  assert.equal(stopped.messages.length, 20);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 77);
  assert.equal(calls.length, 11);
  await request.restart();
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 77, 'a confirmed stopped step is charged once across restart');
  controls.auxiliaryMode = 'hold';
  assert.equal((await request(`${session()}/messages`, { cookie, body: { message: 'Arrêt sans reçu' } })).status, 202);
  for (let i = 0; calls.length < 12 && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(calls.length, 12);
  assert.equal((await request(`${session()}/abort`, { cookie, body: {} })).status, 204);
  assert.equal((await finished(request, cookie, id)).status, 'stopped');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 77, 'no usage is estimated without a receipt');
  controls.auxiliaryMode = 'foreign';
  assert.equal((await request(`${session()}/messages`, { cookie, body: { message: 'Identité non approuvée' } })).status, 202);
  const foreign = await finished(request, cookie, id);
  assert.equal(foreign.status, 'error');
  assert.equal(foreign.draft, 'Identité non approuvée');
  assert.equal(calls.length, 13);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 77, 'an unrelated receipt is not charged');
  const admin = async () => (await request('/api/admin/credits', { cookie })).json();
  const prior = await admin();
  controls.auxiliaryMode = undefined;
  controls.holdCalls = new Map([[14, null]]);
  assert.equal((await request(`${session()}/messages`, { cookie, body: { message: 'Renouvellement entre les étapes' } })).status, 202);
  for (let i = 0; i < 100 && !controls.holdCalls.get(14); i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(typeof controls.holdCalls.get(14), 'function');
  await request.expireCycle(prior.cycle.id, prior.cycle.startsOn);
  const renewed = await admin();
  assert.notEqual(renewed.cycle.id, prior.cycle.id);
  controls.holdCalls.get(14)();
  const completed = await finished(request, cookie, id);
  assert.equal(completed.status, 'complete');
  assert.equal(calls.length, 15);
  const current = await (await request('/api/credits/me', { cookie })).json();
  assert.equal(current.percentUsed, 7, 'only the conversational step is charged to the new cycle');
  assert.ok(current.alerts.some(alert => alert.endsOn === prior.cycle.startsOn), 'the auxiliary usage crossed the threshold of the expired cycle');
});

test('workspace approvals pin names to versioned routes and preserve the earlier answer and tariff when selecting a different model', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const { calls, origin: serviceOrigin } = await fakeInference(t, 3);
  const request = await tenant(t, 'test', serviceOrigin);
  const cookie = await login(request);
  assert.equal((await request('/api/models/catalogue', { auth: true })).status, 404);
  assert.equal((await request('/api/models/catalogue', { auth: true, method: 'PUT', body: { approve: true } })).status, 404);
  await configureFlash(request, serviceOrigin);
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  const first = models.find(model => model.default);
  assert.equal(first.name, 'Gaia Flash');
  assert.equal(first.relativeCost, '1\u00a0000\u00a0000 / 2\u00a0000\u00a0000');
  assert.equal(first.costUnit, 'million');
  const provisioned = await (await request('/api/inference/routes/route-flash', { auth: true })).json();
  assert.equal((await request('/api/inference/routes/route-flash', { cookie, method: 'PUT', body: { connectionId: 'conn-fixture', model: 'fixture/alternate-20261204', usage: 'chat', name: first.name, inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000 } })).status, 401);
  assert.equal((await request('/api/inference/routes/route-flash', { auth: true, method: 'PUT', body: { connectionId: 'unknown-conn', model: 'fixture/alternate-20261204', usage: 'chat', name: first.name, inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000 } })).status, 409);

  const created = await request('/api/chat/threads', { cookie, body: { message: 'Premier texte', model: first.id } });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();
  const send = (message, model) => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message, model } });
  const firstView = await finished(request, cookie, id);
  assert.equal(firstView.status, 'complete', JSON.stringify(firstView));
  const original = firstView.messages.find(message => message.role === 'assistant');
  assert.equal(original.text, 'Fiction 1');
  assert.equal(Object.hasOwn(original.model, 'maxPrice'), false, 'supplier monetary prices are not exposed to collaborators');
  assert.equal(original.model.model, 'deepseek/deepseek-v4.1-flash-20260910');
  assert.equal(original.model.inputCreditsPerMillion, 1_000_000);
  assert.equal(original.model.outputCreditsPerMillion, 2_000_000);
  assert.equal(original.model.generationId, 'fixture-1');

  const routeUpdate = {
    connectionId: 'conn-fixture', model: 'fixture/alternate-20261204', usage: 'chat', name: first.name,
    inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000,
    approve: true, approvedBy: 'supplier@example.test', expectedRevision: provisioned.revision,
  };
  assert.equal((await request('/api/inference/routes/route-flash', { auth: true, method: 'PUT', body: routeUpdate })).status, 200);
  assert.equal((await (await request('/api/inference/routes/route-flash', { auth: true })).json()).approvedBy, 'supplier@example.test');
  assert.equal((await request('/api/inference/routes/route-flash', { auth: true, method: 'PUT', body: routeUpdate })).status, 409);
  await pushRoute(request, 'route-express', {
    connectionId: 'conn-fixture', model: 'deepseek/deepseek-v4.1-flash-20260910', usage: 'chat', name: 'Gaia Express',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000, approve: true, approvedBy: 'supplier@example.test',
  });
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Version fictive', 'route-express': 'Texte fictif' },
    defaultRouteId: 'route-flash', fallbackOrder: [],
  });

  const updated = (await (await request('/api/chat/models', { cookie })).json()).models;
  const replacement = updated.find(model => model.default);
  assert.equal(replacement.relativeCost, '2\u00a0000\u00a0000 / 4\u00a0000\u00a0000');
  assert.equal((await send('Second texte', replacement.id)).status, 202);
  const nextView = await finished(request, cookie, id);
  assert.equal(nextView.status, 'complete', JSON.stringify(nextView));
  assert.deepEqual(nextView.messages.find(message => message.id === original.id), original);
  assert.equal(nextView.preferredModel, replacement.id);
  const second = nextView.messages.filter(message => message.role === 'assistant').at(-1);
  assert.equal(second.model.model, 'fixture/alternate-20261204');
  assert.equal(second.model.inputCreditsPerMillion, 2_000_000);
  assert.equal(second.model.outputCreditsPerMillion, 4_000_000);
  assert.equal(calls[1].model, 'fixture/alternate-20261204');
  const summary = await (await request('/api/credits/me', { cookie })).json();
  assert.equal(summary.percentUsed, 21);
  assert.equal((await send('Version incohérente', replacement.id)).status, 202);
  assert.equal((await finished(request, cookie, id)).status, 'error');
  assert.equal(calls.length, 3, 'no second attempt or fallback');
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 21);

  const other = updated.find(model => model.name === 'Gaia Express');
  const secondPrompt = nextView.messages.find(message => message.text === 'Second texte');
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Variante fictive', model: other.id, editId: secondPrompt.id, variantId: id } })).status, 202);
  const branch = await finished(request, cookie, id);
  assert.equal(branch.status, 'complete', JSON.stringify(branch));
  assert.notEqual(branch.variantId, id);
  assert.deepEqual(branch.messages.find(message => message.text === original.text).model, original.model, 'the cloned canonical prefix retains the original approved engine');
  assert.equal(branch.messages.filter(message => message.role === 'assistant').at(-1).model.name, 'Gaia Express');
  assert.equal((await request(`/api/chat/threads/${id}/variants/${id}/select`, { cookie, body: {} })).status, 204);
  const restored = await finished(request, cookie, id);
  assert.equal(restored.preferredModel, other.id, 'model choice belongs to the conversation, not the selected path');
  assert.deepEqual(restored.messages.find(message => message.id === original.id), original);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 28);
});

test('client environment cannot activate a development or unknown route', { timeout: 45_000, skip: !databaseUrl }, async t => {
  const request = await tenant(t, 'production', 'http://127.0.0.1:1');
  const cookie = await login(request);
  assert.deepEqual(await (await request('/api/chat/models', { cookie })).json(), { models: [] });
  assert.equal((await request('/api/models/catalogue', { auth: true })).status, 404);
  assert.equal((await request('/api/models/catalogue', { auth: true, method: 'PUT', body: { approve: true } })).status, 404);
  assert.equal((await request('/api/inference/connections/conn-prod', { auth: true, method: 'PUT', body: { label: 'Loopback', endpoint: 'http://127.0.0.1:1/v1', key: connectionKey } })).status, 400);
  assert.equal((await request('/api/chat/threads', { cookie, body: { message: 'Fiction' } })).status, 503);
  assert.deepEqual(await (await request('/api/chat/threads', { cookie })).json(), []);
});

test('web: choose a second approved model, inspect condensation and fallback, preserve rejected draft', { timeout: 120_000, skip: process.env.GAIA_CATALOGUE_WEB_RECIPE !== 'yes' }, async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const publicOrigin = `http://localhost:${port}`;
  const controls = {
    refuseCalls: new Set([12, 15, 16]),
    replyForCall: call => (call === 13 ? `Fiction 13 — ${'mot '.repeat(270)}` : `Fiction ${call}`),
  };
  const { calls, origin: serviceOrigin } = await fakeInference(t, undefined, controls);
  const request = await tenant(t, 'test', serviceOrigin, publicOrigin);
  const cookie = await login(request);
  const longName = 'Gaia Analyse — modélisation fictive avec un nom particulièrement long';
  await pushConnection(request, 'conn-fixture', 'Service/clé 1', `${serviceOrigin}/v1`);
  await pushRoute(request, 'route-flash', {
    connectionId: 'conn-fixture', model: 'deepseek/deepseek-v4.1-flash-20260910', usage: 'chat', name: 'Gaia Flash',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000, contextWindow: 560, maxOutputTokens: 128,
    approve: true, approvedBy: 'supplier@example.test',
  });
  await pushRoute(request, 'route-long', {
    connectionId: 'conn-fixture', model: 'fixture/alternate-20261204', usage: 'chat', name: longName,
    inputCreditsPerMillion: 2_000_000, outputCreditsPerMillion: 4_000_000, contextWindow: 560, maxOutputTokens: 128,
    approve: true, approvedBy: 'supplier@example.test',
  });
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Rédaction, traduction et synthèse rapide.', 'route-long': 'Analyse fictive' },
    defaultRouteId: 'route-flash', fallbackOrder: ['route-flash'],
  });
  await pushRoute(request, 'route-condensation', {
    connectionId: 'conn-fixture', model: 'qwen/qwen3.8-flash-20260826', usage: 'condensation', name: 'Condensation du contexte',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000, contextWindow: 65_536, maxOutputTokens: 64,
  });
  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(port)], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)), detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${request.port}` },
  });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; }); web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(publicOrigin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const signIn = session => context.addCookies(session.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: publicOrigin })));
  await signIn(cookie);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(publicOrigin);
  const input = page.getByRole('textbox', { name: 'Votre message' });
  const send = page.getByRole('button', { name: 'Envoyer', exact: true });
  const history = page.getByRole('log');
  const picker = page.getByRole('button', { name: /Modèle/ });
  await input.fill('Premier texte fictif');
  await send.click();
  await history.getByText('Fiction 1', { exact: true }).waitFor();
  await picker.click();
  const choice = page.getByRole('option', { name: new RegExp(longName) });
  assert.match(await choice.innerText(), /Analyse fictive/);
  assert.ok((await choice.innerText()).includes('2\u00a0000\u00a0000 / 4\u00a0000\u00a0000'));
  await choice.click();
  await input.fill('Deuxième texte fictif');
  await send.click();
  await history.getByText('Fiction 2', { exact: true }).waitFor();
  const { id } = (await (await request('/api/chat/threads', { cookie })).json())[0];
  // Each answer keeps the model it was written with: the server says so, the screen no longer shows it (#281).
  const answerModels = async () => (await finished(request, cookie, id)).messages
    .filter(message => message.role === 'assistant').map(message => [message.model?.name, message.model?.model]);
  const written = [['Gaia Flash', 'deepseek/deepseek-v4.1-flash-20260910'], [longName, 'fixture/alternate-20261204']];
  assert.deepEqual(await answerModels(), written);
  // The conversation itself: the page holds other logs, the announcers of react-aria.
  const noModelLine = async () => assert.doesNotMatch(await page.locator('.chat-messages').innerText(), /deepseek|fixture\/alternate|qwen|crédits par|Mastra/,
    'no technical model line under an answer nor in a condensed context');
  await noModelLine();
  await page.reload();
  await history.getByText('Fiction 2', { exact: true }).waitFor();
  assert.deepEqual(await answerModels(), written, 'each answer keeps its model after a change of model and a reload');
  await noModelLine();
  assert.match(await picker.innerText(), new RegExp(longName));
  const sendBounds = await send.boundingBox();
  assert.ok(sendBounds && sendBounds.x >= 0 && sendBounds.x + sendBounds.width <= page.viewportSize().width,
    'an approved long model name keeps the send control within the mobile viewport');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the conversation does not overflow horizontally');
  assert.deepEqual(calls.map(call => call.model), ['deepseek/deepseek-v4.1-flash-20260910', 'fixture/alternate-20261204']);
  const defaultModel = (await (await request('/api/chat/models', { cookie })).json()).models.find(model => model.default);
  for (let i = 0; i < 8; i++) {
    assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: `Échange fictif ${i + 3}`, model: defaultModel.id } })).status, 202);
    assert.equal((await finished(request, cookie, id)).status, 'complete');
  }
  await page.reload();
  await history.getByText('Fiction 10', { exact: true }).waitFor();
  await picker.click();
  await choice.click();
  await input.fill('Demande condensée fictive');
  await send.click();
  await history.getByText('Secours conversationnel utilisé', { exact: false }).waitFor();
  await history.getByText('Début de la conversation résumé', { exact: true }).click();
  await history.getByText('Synthèse fictive : dossier BLEU-42', { exact: false }).waitFor();
  await noModelLine();
  assert.doesNotMatch(await page.locator('body').innerText(), /Mastra/, 'the name of a code library never reaches the screen');
  assert.match(await picker.innerText(), new RegExp(longName));
  await input.fill('Brouillon fictif à garder');
  await send.click();
  await page.getByText('Aucune route compatible disponible', { exact: false }).waitFor();
  assert.equal(await input.inputValue(), 'Brouillon fictif à garder');
  assert.match(await picker.innerText(), /Gaia Flash/);
  assert.equal(calls.length, 16);
  assert.equal(await history.getByText('Début de la conversation résumé', { exact: true }).count(), 2, 'the completed auxiliary result remains accessible after conversational refusal');
  const extendedDraft = `Brouillon fictif à garder — ${'suite '.repeat(75)}`.trim();
  await input.fill(extendedDraft);
  await send.click();
  await page.getByText('Limites atteintes', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), extendedDraft);
  assert.equal(calls.length, 17, 'auxiliary usage exhausted the individual limit before another conversational call');
  assert.equal(await history.getByText('Début de la conversation résumé', { exact: true }).count(), 3);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 100);
  await page.waitForFunction(() => document.querySelector('textarea')?.readOnly === true);
  assert.equal(await send.isDisabled(), true, 'a confirmed exhausted individual limit stops another generation without discarding the draft');

  // The limits draft belongs to the administration navigation, not its tab.
  await page.goto(`${publicOrigin}/administration?onglet=credits`);
  await page.getByRole('button', { name: 'Modifier les limites' }).click();
  const limits = page.getByRole('region', { name: 'Limites individuelles' });
  const memberLimit = limits.getByRole('spinbutton', { name: /Limite en crédits/ });
  await memberLimit.fill('-1');
  await limits.getByText('Saisissez un nombre entier positif ou nul, ou laissez vide pour ne pas fixer de limite.', { exact: true }).waitFor();
  await memberLimit.fill('90');
  await page.getByRole('link', { name: 'Journal', exact: true }).click();
  await page.getByRole('link', { name: 'Crédits', exact: true }).click();
  assert.equal(await memberLimit.inputValue(), '90');
  await page.getByRole('button', { name: 'Enregistrer les limites' }).click();
  await page.getByText('Limites enregistrées', { exact: true }).waitFor();
  const oldCycle = (await (await request('/api/admin/credits', { cookie })).json()).cycle;
  await request.expireCycle(oldCycle.id, oldCycle.startsOn);
  assert.equal((await (await request('/api/credits/me', { cookie })).json()).percentUsed, 0);

  // A withdrawn preferred model must remain explicit and allow server-side fallback.
  const alternateId = 'route-long';
  const freshCreated = await request('/api/chat/threads', { cookie, body: { message: 'Choix avant retrait', model: alternateId } });
  assert.equal(freshCreated.status, 202, await freshCreated.clone().text());
  const fresh = (await freshCreated.json()).id;
  assert.equal((await finished(request, cookie, fresh)).status, 'complete');
  await request.query('DELETE FROM gaia_inference_route WHERE id = $1', [alternateId]);
  await pushChatCatalogue(request, {
    descriptions: { 'route-flash': 'Rédaction, traduction et synthèse rapide.' },
    defaultRouteId: 'route-flash', fallbackOrder: ['route-flash'],
  });
  await page.goto(publicOrigin);
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Choix avant retrait', exact: true }).click();
  await history.getByText('Choix avant retrait', { exact: true }).waitFor();
  assert.match(await picker.innerText(), /Préférence retirée/);
  await input.fill('Demande avec préférence retirée');
  assert.equal(await send.isEnabled(), true);
  await send.click();
  await history.getByText('Secours conversationnel utilisé', { exact: false }).waitFor();
  assert.match(await picker.innerText(), /Préférence retirée/);
  assert.equal((await finished(request, cookie, fresh)).preferredModel, alternateId);
  assert.equal(calls.at(-1).model, 'deepseek/deepseek-v4.1-flash-20260910');

  // A session that ends while the chat is open (here, signed out elsewhere) takes the member to the connexion
  // screen, which says why, instead of errors and a « Réessayer » that cannot work (#249). The chat is opened on
  // a new conversation first, ready to send, so that nothing of the page is still asking when the session ends.
  await page.goto(`${publicOrigin}/?new=1`);
  await input.fill('Demande après la fin de la session');
  await page.waitForFunction(() => document.querySelector('button.chat-send[aria-label="Envoyer"]')?.disabled === false);
  assert.equal((await request('/api/auth/sign-out', { body: {}, cookie })).status, 200);
  await send.click();
  await page.waitForURL(`${publicOrigin}/connexion?session=expiree`);
  await page.getByText('Votre session a expiré. Reconnectez-vous pour continuer.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Connexion', exact: true }).count(), 1);

  // The same from the fenêtre « Votre avis sur Gaia », signed in again: its « Envoyer » cannot work either.
  assert.equal((await request('/api/feedback/setting', { method: 'PUT', auth: true, body: { enabled: true } })).status, 200);
  const again = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(again.status, 200);
  const renewed = sessionOf(again);
  await signIn(renewed);
  await page.goto(`${publicOrigin}/?new=1`);
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  // « Donner votre avis » is an entry of the menu of the account (#345), in the drawer behind « Navigation » at
  // this width (#348): the fenêtre opens once the drawer has left.
  await accountMenuOf(page, { keyboard: true }).choose('Donner votre avis');
  const feedback = page.getByRole('dialog');
  await feedback.getByRole('textbox', { name: 'Votre message' }).fill('Avis écrit après la fin de la session');
  assert.equal((await request('/api/auth/sign-out', { body: {}, cookie: renewed })).status, 200);
  await feedback.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await page.waitForURL(`${publicOrigin}/connexion?session=expiree`);
  await page.getByText('Votre session a expiré. Reconnectez-vous pour continuer.', { exact: true }).waitFor();

  // The same from the history, signed in again: the stream of the conversation it opens is refused without a word
  // (an EventSource does not give the status), so the page asks once for the session, and goes to the connexion
  // screen instead of « Connexion à la conversation interrompue. ».
  const third = await request('/api/auth/sign-in/email', { body: { email, password } });
  assert.equal(third.status, 200);
  const latest = sessionOf(third);
  await signIn(latest);
  await page.goto(`${publicOrigin}/?new=1`);
  await input.fill('Prêt');
  await page.waitForFunction(() => document.querySelector('button.chat-send[aria-label="Envoyer"]')?.disabled === false);
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  const earlier = page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Choix avant retrait', exact: true });
  await earlier.waitFor();
  assert.equal((await request('/api/auth/sign-out', { body: {}, cookie: latest })).status, 200);
  await earlier.click();
  await page.waitForURL(`${publicOrigin}/connexion?session=expiree`);
});

test('web: supplier catalogue and envelope forms validate, confirm and retry against the tenant', { timeout: 120_000, skip: process.env.GAIA_CATALOGUE_WEB_RECIPE !== 'yes' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gaia-supplier-browser-'));
  const cert = join(directory, 'certificate.pem'), key = join(directory, 'private.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=fiction.localhost',
    '-addext', 'subjectAltName=DNS:fiction.localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  t.after(() => rm(directory, { recursive: true, force: true }));
  let request, failedReads = new Set();
  const gateway = createHttpsServer({ cert: await readFile(cert), key: await readFile(key) }, async (incoming, outgoing) => {
    if (incoming.method === 'GET' && failedReads.has(incoming.url)) { outgoing.writeHead(503).end(); return; }
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    try {
      const response = await fetch(`http://127.0.0.1:${request.port}${incoming.url}`, {
        method: incoming.method, headers: { authorization: incoming.headers.authorization ?? '', 'content-type': incoming.headers['content-type'] ?? '' },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      outgoing.writeHead(response.status, { 'content-type': response.headers.get('content-type') ?? '' });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch { outgoing.writeHead(502).end(); }
  });
  await new Promise(resolve => gateway.listen(0, '::1', resolve));
  t.after(() => gateway.close());
  const tenantOrigin = `https://fiction.localhost:${gateway.address().port}`;
  const aiService = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'atlas-v2', owned_by: 'synthetique' }] }));
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise(resolve => aiService.listen(0, '127.0.0.1', resolve));
  t.after(() => aiService.close());
  const aiOrigin = `http://127.0.0.1:${aiService.address().port}`;
  request = await tenant(t, 'test', aiOrigin, tenantOrigin);
  await login(request);
  const command = join(directory, 'provision.mjs');
  await writeFile(command, `#!/usr/bin/env node\nconsole.log(${JSON.stringify(JSON.stringify({ origin: tenantOrigin, provisionSecret: authorization.slice(7) }))});\n`, { mode: 0o700 });
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const providerOrigin = `http://127.0.0.1:${port}`;
  const credentials = { email: 'supplier@example.test', password: 'fictive-local-supplier-password' };
  const provider = spawn(process.execPath, ['server.mjs'], {
    cwd: fileURLToPath(new URL('../../provider/', import.meta.url)), detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', PORT: String(port), GAIA_PROVIDER_HOST: '127.0.0.1', GAIA_PROVIDER_ORIGIN: providerOrigin,
      GAIA_PROVIDER_EMAIL: credentials.email, GAIA_PROVIDER_PASSWORD: credentials.password, GAIA_PROVIDER_STATE_DIR: directory,
      GAIA_PROVIDER_STATE_KEY: '01'.repeat(32), GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', GAIA_PROVISION_COMMAND: command,
      GAIA_AI_SERVICE_TEST_ORIGINS: aiOrigin, NODE_EXTRA_CA_CERTS: cert },
  });
  let logs = '';
  provider.stdout.on('data', chunk => { logs += chunk; }); provider.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-provider.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(`${providerOrigin}/connexion`).catch(() => undefined))?.ok) break;
    if (provider.exitCode !== null) assert.fail(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const signedIn = await fetch(`${providerOrigin}/api/login`, { method: 'POST', headers: { origin: providerOrigin }, body: new URLSearchParams(credentials) });
  assert.equal(signedIn.status, 204, logs);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const pair = signedIn.headers.get('set-cookie').split(';')[0];
  await context.addCookies([{ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: providerOrigin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(`${providerOrigin}/workspaces/new`);
  await page.getByRole('textbox', { name: 'Identifiant de l’espace' }).fill('fiction');
  await page.getByRole('textbox', { name: 'Nom de l’entreprise' }).fill('Fiction');
  await page.getByRole('textbox', { name: 'Adresse e-mail' }).fill('catalogue@example.test');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
  await page.waitForURL(`${providerOrigin}/#espace-fiction`);
  await page.goto(`${providerOrigin}/service-ia`);
  await page.getByRole('button', { name: 'Déclarer un service IA' }).click();
  await page.getByLabel('Nom du service').fill('Orion');
  await page.getByLabel('Endpoint HTTPS public').fill(`${aiOrigin}/v1`);
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
  await page.getByText('Service IA déclaré.', { exact: true }).waitFor();
  const orionSection = page.locator('section', { has: page.getByRole('heading', { name: 'Orion', level: 3 }) });
  await orionSection.getByRole('button', { name: 'Ajouter une connexion' }).click();
  await page.getByLabel('Nom de la connexion').fill('Production');
  await page.getByLabel('Clé', { exact: true }).fill('cle-fiction-prod-0123456789');
  await page.getByRole('button', { name: 'Enregistrer la connexion' }).click();
  await page.getByText('Connexion d’inférence enregistrée.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Découvrir les modèles de «\u00a0Production\u00a0»', exact: true }).click();
  await page.getByRole('button', { name: 'Préenregistrer atlas-v2', exact: true }).click();
  await page.getByText('atlas-v2 préenregistré pour cette connexion.', { exact: true }).waitFor();
  const catalogueUrl = `${providerOrigin}/workspaces/fiction/catalogue`;
  for (let i = 0; i < 50; i++) {
    const response = await page.goto(catalogueUrl);
    if (response?.ok()) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  let assignmentForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await assignmentForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
  await assignmentForm.getByLabel('Nom de modèle affiché').fill('Gaia Flash');
  await assignmentForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('500');
  await assignmentForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('1500');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.locator('.assignments-current').getByText('Gaia Flash', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  assignmentForm = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await assignmentForm.getByLabel('Nom de modèle affiché').fill('Gaia Flash');
  await assignmentForm.getByText('Ce nom est déjà utilisé par une autre affectation.', { exact: true }).waitFor();
  await assignmentForm.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: /Orion\/Production \/ atlas-v2/ }).click();
  await assignmentForm.getByLabel('Nom de modèle affiché').fill('Gaia Fiction');
  await assignmentForm.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('600');
  await assignmentForm.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('1800');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
  await page.locator('.assignments-current').getByText('Gaia Fiction', { exact: true }).waitFor();
  const storedRoutes = (await (await request('/api/inference/routes', { auth: true })).json()).routes;
  assert.deepEqual(storedRoutes.map(route => route.name), ['Gaia Flash', 'Gaia Fiction']);
  await page.locator('.assignments-routes').getByRole('button', { name: 'Actualiser les affectations' }).click();
  const routesPath = '/api/inference/routes';
  failedReads.add(routesPath);
  await page.reload();
  await page.getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
  failedReads.delete(routesPath);
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await page.locator('.assignments-current').getByText('Gaia Fiction', { exact: true }).waitFor();
  const creditsPath = '/api/credits/provider';
  failedReads.add(creditsPath);
  await page.goto(`${providerOrigin}/workspaces/fiction/credits`);
  await page.getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
  failedReads.delete(creditsPath);
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  const amount = page.getByRole('spinbutton', { name: 'Enveloppe récurrente (crédits)' });
  await amount.fill('-1');
  await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
  await page.getByText('Saisissez un nombre entier de crédits dans les limites autorisées.', { exact: true }).waitFor();
  await amount.fill('110');
  await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
  await page.getByText('Modification enregistrée.', { exact: true }).waitFor();
  assert.equal((await (await request(creditsPath, { auth: true })).json()).cycle.envelope, 110);
  await page.getByRole('button', { name: 'Actualiser l’enveloppe' }).click();
});
