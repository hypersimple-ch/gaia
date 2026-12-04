import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const databaseUrl = process.env.TEST_DATABASE_URL;
const authorization = 'Bearer catalogue-fixture-provision-secret';
const origin = 'https://catalogue.example.test';
const modelPath = '/api/models/catalogue';

async function tenant(t, environment, inferenceUrl, publicOrigin = origin) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const database = `gaia_catalogue_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`create database ${database}`);
  const connection = new URL(databaseUrl);
  connection.pathname = `/${database}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: environment, PORT: '0',
      PUBLIC_ORIGIN: publicOrigin, DATABASE_URL: connection.href, BETTER_AUTH_SECRET: 'catalogue-fixture-auth-secret-long',
      PROVISION_SECRET: authorization.slice(7), GAIA_TEST_INFERENCE_URL: inferenceUrl, GAIA_DEV_OPENROUTER_KEY: '',
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  t.after(async () => { child.kill(); await closed; await pool.query(`drop database ${database} with (force)`); await pool.end(); });
  const port = await new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    child.stderr.on('data', data => { stderr += data; });
    child.stdout.on('data', data => {
      stdout += data;
      const match = /^Gaia backend listening on port (\d+)$/m.exec(stdout);
      if (match) resolve(Number(match[1]));
    });
    child.once('close', code => reject(new Error(`${code}: ${stderr || stdout}`)));
  });
  return Object.assign(async (path, { body, auth, cookie, method = body ? 'POST' : 'GET' } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal: AbortSignal.timeout(10_000), headers: { origin: publicOrigin, ...(auth ? { authorization } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), { port });
}

async function login(request) {
  const email = 'catalogue@example.test', password = 'Catalogues-fiction-2026';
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
  for (let i = 0; i < 100; i++) {
    const result = await (await request(`/api/chat/threads/${id}`, { cookie })).json();
    if (result.status !== 'running') return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail('Generation did not finish');
}

async function fakeInference(t, badCall) {
  const calls = [];
  const fixture = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const input = JSON.parse(text);
    calls.push(input);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const model = calls.length === badCall ? 'unapproved-version' : input.model;
    const event = (choices, usage) => res.write(`data: ${JSON.stringify({ id: `fixture-${calls.length}`, object: 'chat.completion.chunk', created: 1, model, choices, usage })}\n\n`);
    event([{ index: 0, delta: { role: 'assistant', content: `Fiction ${calls.length}` }, finish_reason: null }]);
    event([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    event([], { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => fixture.close());
  return { calls, url: `http://127.0.0.1:${fixture.address().port}/v1` };
}

test('workspace approvals pin names to versioned routes and preserve the earlier answer and tariff when selecting a different model', { timeout: 60_000, skip: !databaseUrl }, async t => {
  const { calls, url } = await fakeInference(t, 3);
  const request = await tenant(t, 'test', url);
  const cookie = await login(request);
  const { models } = await (await request('/api/chat/models', { cookie })).json();
  const first = models.find(model => model.default);
  assert.equal(first.name, 'Gaia Flash');
  assert.equal(first.relativeCost, '1 / 2');
  assert.equal((await request(modelPath, { cookie })).status, 401);
  const provisioned = await (await request(modelPath, { auth: true })).json();
  const changes = { expectedRevision: provisioned.revision, defaultName: first.name, models: [{ name: first.name, description: 'Version fictive', routeId: 'test-alternate' }, { name: 'Gaia Express', description: 'Texte fictif', routeId: 'development-flash' }].map(model => ({ ...model, fingerprint: provisioned.routes.find(route => route.id === model.routeId).fingerprint })) };
  const approval = body => request(modelPath, { auth: true, method: 'PUT', body });
  assert.equal((await approval(changes)).status, 400);
  assert.equal((await request(modelPath, { cookie, method: 'PUT', body: { ...changes, approve: true } })).status, 401);
  assert.equal((await approval({ ...changes, approve: true, models: [{ ...changes.models[0], routeId: 'unqualified-route' }, changes.models[1]] })).status, 400);
  assert.equal((await approval({ ...changes, approve: true, models: [{ ...changes.models[0], fingerprint: '0'.repeat(64) }, changes.models[1]] })).status, 400);
  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  const send = (message, model) => request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message, model } });
  assert.equal((await send('Premier texte', first.id)).status, 202);
  const firstView = await finished(request, cookie, id);
  assert.equal(firstView.status, 'complete', JSON.stringify(firstView));
  const original = firstView.messages.find(message => message.role === 'assistant');
  assert.equal(original.text, 'Fiction 1');
  assert.equal(Object.hasOwn(original.model, 'maxPrice'), false, 'supplier monetary prices are not exposed to collaborators');
  assert.equal(original.model.model, 'deepseek/deepseek-v4.1-flash-20260910');
  assert.equal(original.model.provider, 'deepinfra/fp8');
  assert.equal(original.model.outputCredits, 2);
  assert.equal(original.model.generationId, 'fixture-1');
  assert.deepEqual(calls[0].provider.only, ['deepinfra/fp8']);
  assert.equal(calls[0].provider.allow_fallbacks, false);
  assert.equal((await approval({ ...changes, approve: true, actor: 'supplier@example.test' })).status, 200);
  assert.equal((await (await request(modelPath, { auth: true })).json()).approvedBy, 'supplier@example.test');
  assert.equal((await approval({ ...changes, approve: true })).status, 409);
  assert.equal((await send('Ancien identifiant', first.id)).status, 503);
  assert.equal(calls.length, 1);
  const updated = (await (await request('/api/chat/models', { cookie })).json()).models;
  const replacement = updated.find(model => model.default);
  assert.notEqual(replacement.id, first.id);
  assert.equal(replacement.relativeCost, '2 / 4');
  assert.equal((await send('Second texte', replacement.id)).status, 202);
  const nextView = await finished(request, cookie, id);
  assert.equal(nextView.status, 'complete', JSON.stringify(nextView));
  assert.deepEqual(nextView.messages.find(message => message.id === original.id), original);
  assert.equal(nextView.preferredModel, replacement.id);
  const second = nextView.messages.filter(message => message.role === 'assistant').at(-1);
  assert.equal(second.model.model, 'fixture/alternate-20261204');
  assert.equal(second.model.inputCredits, 2);
  assert.equal(second.model.outputCredits, 4);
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
  const request = await tenant(t, 'production', 'http://127.0.0.1:1/v1');
  const cookie = await login(request);
  assert.deepEqual(await (await request('/api/chat/models', { cookie })).json(), { models: [] });
  const catalogue = await (await request(modelPath, { auth: true })).json();
  assert.deepEqual(catalogue.routes, []);
  assert.equal((await request(modelPath, { auth: true, method: 'PUT', body: { approve: true, expectedRevision: catalogue.revision, defaultName: 'Flash', models: [{ name: 'Flash', description: 'Fiction', routeId: 'development-flash', fingerprint: catalogue.models[0].fingerprint }] } })).status, 400);
  const { id } = await (await request('/api/chat/threads', { cookie, body: {} })).json();
  assert.equal((await request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { cookie, body: { message: 'Fiction' } })).status, 503);
  assert.deepEqual((await (await request(`/api/chat/threads/${id}`, { cookie })).json()).messages, []);
});

test('web: choose a second approved model for the next answer and restore its preference after reload', { timeout: 120_000, skip: process.env.GAIA_CATALOGUE_WEB_RECIPE !== 'yes' }, async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const publicOrigin = `http://localhost:${port}`;
  const { calls, url } = await fakeInference(t);
  const request = await tenant(t, 'test', url, publicOrigin);
  const cookie = await login(request);
  const initial = await (await request(modelPath, { auth: true })).json();
  const longName = 'Gaia Analyse — modélisation fictive avec un nom particulièrement long';
  const route = initial.routes.find(item => item.id === 'test-alternate');
  const approval = await request(modelPath, { auth: true, method: 'PUT', body: {
    approve: true, expectedRevision: initial.revision, defaultName: initial.defaultName,
    models: [...initial.models.map(({ name, description, routeId, fingerprint }) => ({ name, description, routeId, fingerprint })), { name: longName, description: 'Analyse fictive', routeId: route.id, fingerprint: route.fingerprint }],
  } });
  assert.equal(approval.status, 200);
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
  await context.addCookies(cookie.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: publicOrigin })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(publicOrigin);
  const input = page.getByRole('textbox', { name: 'Votre message' });
  const send = page.getByRole('button', { name: 'Envoyer', exact: true });
  const history = page.getByRole('log');
  const picker = page.getByRole('button', { name: /Modèle/ });
  await input.fill('Premier texte fictif');
  await send.click();
  await history.getByText('Gaia Flash · deepseek/deepseek-v4', { exact: false }).waitFor();
  await picker.click();
  const choice = page.getByRole('option', { name: new RegExp(longName) });
  assert.match(await choice.innerText(), /Analyse fictive/);
  assert.ok((await choice.innerText()).includes('2 / 4'));
  await choice.click();
  await input.fill('Deuxième texte fictif');
  await send.click();
  await history.getByText(`${longName} · fixture/alternate-20261204`, { exact: false }).waitFor();
  await history.getByText('Gaia Flash · deepseek/deepseek-v4', { exact: false }).waitFor();
  await page.reload();
  await history.getByText(`${longName} · fixture/alternate-20261204`, { exact: false }).waitFor();
  assert.match(await picker.innerText(), new RegExp(longName));
  assert.deepEqual(calls.map(call => call.model), ['deepseek/deepseek-v4.1-flash-20260910', 'fixture/alternate-20261204']);
});
