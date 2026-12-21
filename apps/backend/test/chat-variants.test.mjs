import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const secret = 'regression-only-provisioning-secret';
const email = 'variants@example.test';
const password = 'Variant-regression-passphrase';

async function fixture(t, { origin = 'https://variants.test', envelope = 100 } = {}) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to disposable PostgreSQL');
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_variants_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE DATABASE ${name}`);
  const connection = new URL(process.env.TEST_DATABASE_URL);
  connection.pathname = `/${name}`;
  const prompts = [];
  const inference = createServer(async (req, res) => {
    let contents = '';
    for await (const chunk of req) contents += chunk;
    const input = JSON.parse(contents);
    prompts.push(input.messages);
    const message = input.messages.filter(message => message.role === 'user').at(-1).content;
    const text = JSON.stringify(message);
    if (text.includes('refuser-toujours') || text.includes('refuser-une-fois') && prompts.length === 1) {
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 404, message: `No endpoints found for ${input.model}.` } }));
    }
    if (text.includes('erreur-technique')) {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 500, message: 'Internal failure' } }));
    }
    const interrupted = text.includes('interrompre');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (choices, usage) => res.write(`data: ${JSON.stringify({ id: `synthetic-${prompts.length}`, object: 'chat.completion.chunk', created: 1, model: input.model, choices, ...(usage ? { usage } : {}) })}\n\n`);
    chunk([{ index: 0, delta: { role: 'assistant', content: `Réponse fictive ${prompts.length}` }, finish_reason: null }]);
    if (interrupted) return;
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => inference.listen(0, '127.0.0.1', resolve));
  const inferenceOrigin = `http://127.0.0.1:${inference.address().port}`;
  let child, port, closed;
  async function start() {
    child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
      stdio: ['ignore', 'pipe', 'pipe'], env: {
        ...process.env, PORT: '0', NODE_ENV: 'test', PUBLIC_ORIGIN: origin, DATABASE_URL: connection.href,
        BETTER_AUTH_SECRET: 'regression-only-auth-secret-shared-deliberately', PROVISION_SECRET: secret,
        GAIA_INFERENCE_TEST_ORIGINS: inferenceOrigin,
      },
    });
    closed = new Promise(resolve => child.once('close', resolve));
    port = await new Promise((resolve, reject) => {
      let logs = '';
      child.stderr.on('data', chunk => { logs += chunk; });
      child.stdout.on('data', chunk => {
        logs += chunk;
        const match = /Gaia backend listening on port (\d+)/.exec(logs);
        if (match) resolve(Number(match[1]));
      });
      child.once('error', reject);
      child.once('close', code => reject(new Error(`Backend exited (${code}): ${logs}`)));
    });
  }
  async function stop(signal = 'SIGTERM') { if (child && child.exitCode === null && child.signalCode === null) child.kill(signal); await closed; }
  t.after(async () => {
    try { await stop(); } finally {
      inference.closeAllConnections(); inference.close();
      await pool.query(`DROP DATABASE ${name} WITH (FORCE)`); await pool.end();
    }
  });
  await start();
  let cookie;
  async function request(path, body, method = body === undefined ? 'GET' : 'POST', extraHeaders = {}) {
    return fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(10_000),
      headers: { origin, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  const provision = await request('/api/provision', { name: 'Variants', color: '#315c49', email }, 'POST', { authorization: `Bearer ${secret}` });
  assert.ok(provision.ok, await provision.clone().text());
  const token = new URLSearchParams(new URL((await provision.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { token, password })).status, 204);
  const session = await request('/api/auth/sign-in/email', { email, password });
  assert.equal(session.status, 200);
  cookie = session.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const { members } = await (await request('/api/admin/users')).json();
  const startsOn = new Date().toISOString().slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 28 * 86_400_000).toISOString().slice(0, 10);
  const initialized = await request('/api/credits/initialize', { startsOn, endsOn, envelope }, 'POST', { authorization: `Bearer ${secret}` });
  assert.equal(initialized.status, 200);
  const { cycleId } = await initialized.json();
  assert.equal((await request('/api/inference/connections/conn-variants', { label: 'Fixture', endpoint: `${inferenceOrigin}/v1`, key: 'cle-variants-test-0123456789' }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/routes/route-variants', {
    connectionId: 'conn-variants', model: 'fixture/chat-20261204', usage: 'chat', name: 'Gaia Flash',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
  }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/chat-catalogue', { descriptions: { 'route-variants': 'Chat' }, defaultRouteId: 'route-variants', fallbackOrder: [] }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  let id;
  const path = () => `/api/chat/threads/${id}`;
  const send = async (message, options = {}) => {
    if (!id) {
      const response = await request('/api/chat/threads', { message, requestId: randomUUID(), ...options });
      if (response.status === 202) id = (await response.clone().json()).id;
      return response;
    }
    return request(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, { message, requestId: randomUUID(), ...options });
  };
  const read = async () => (await request(path())).json();
  async function until(predicate) {
    for (let i = 0; i < 100; i++) { const snapshot = await read(); if (predicate(snapshot)) return snapshot; await delay(100); }
    assert.fail(`Expected chat transition: ${JSON.stringify(await read())}`);
  }
  async function complete(message, options) {
    const result = await send(message, options);
    assert.equal(result.status, 202, await result.clone().text());
    return until(snapshot => snapshot.status !== 'running');
  }
  async function select(variantId) { assert.equal((await request(`${path()}/variants/${variantId}/select`, {}, 'POST')).status, 204); return read(); }
  async function consumed() { return (await (await request('/api/admin/credits')).json()).cycle.consumed; }
  return { get id() { return id; }, get path() { return path(); }, prompts, request, send, read, until, complete, select, consumed, restart: async () => { await stop('SIGKILL'); await start(); }, get port() { return port; }, origin, cookie };
}

const texts = snapshot => snapshot.messages.map(message => message.text);

test('private history supports title search, rename and durable deletion', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  await f.complete('Première demande fictive');
  assert.equal((await f.request(f.path, { title: 'Projet Fictif' }, 'PATCH')).status, 204);
  const [titleMatch] = await (await f.request('/api/chat/threads?q=fictif')).json();
  assert.equal(titleMatch.id, f.id);
  assert.equal(titleMatch.title, 'Projet Fictif');
  assert.ok(Number.isFinite(Date.parse(titleMatch.updatedAt)));
  assert.equal(titleMatch.snippet, undefined);
  assert.equal((await f.complete('Deuxième demande')).title, 'Projet Fictif');
  assert.equal((await f.request('/api/chat/threads?q=fictif', undefined, 'GET', { cookie: '' })).status, 401);
  assert.equal((await f.request(f.path, undefined, 'DELETE')).status, 204);
  assert.equal((await f.request(f.path)).status, 404);
  assert.equal((await f.send('Conversation supprimée')).status, 404);
  await f.restart();
  assert.deepEqual(await (await f.request('/api/chat/threads?q=fictif')).json(), []);
  assert.equal((await f.request(f.path)).status, 404);
});

test('history searches nonselected variants and deletion during generation cannot resurrect a private chat', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const original = await f.complete('Secret branche originale');
  const branch = await f.complete('Autre variante', { editId: original.messages[0].id });
  const longNeedle = 'motfictif'.repeat(40);
  await f.complete(`${'avant '.repeat(50)}${longNeedle}${' après'.repeat(100)}`);
  await f.select(original.variantId);
  const search = async (word, headers = {}) => (await (await f.request(`/api/chat/threads?q=${encodeURIComponent(word)}`, undefined, 'GET', headers)).json()).map(thread => thread.id);
  assert.deepEqual(await search('autre VARIANTE'), [f.id]);
  assert.deepEqual(await search('Réponse fictive 2'), [f.id]);
  const [branchMatch] = await (await f.request('/api/chat/threads?q=autre%20VARIANTE')).json();
  assert.equal(branchMatch.snippet, 'Autre variante');
  const [longMatch] = await (await f.request(`/api/chat/threads?q=${encodeURIComponent(longNeedle)}`)).json();
  assert.equal(longMatch.id, f.id);
  assert.match(longMatch.snippet, /motfictif/);
  assert.ok(longMatch.snippet.length <= 243, 'search excerpts are bounded independently of query length');
  assert.equal((await (await f.request('/api/chat/threads')).json())[0].snippet, undefined);
  const secondEmail = 'other-history@example.test';
  const invited = await f.request('/api/admin/invitations', { email: secondEmail, role: 'member', designer: false });
  assert.ok(invited.ok, await invited.clone().text());
  const token = new URLSearchParams(new URL((await invited.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await f.request('/api/invitations/accept', { token, password })).status, 204);
  const session = await f.request('/api/auth/sign-in/email', { email: secondEmail, password });
  assert.equal(session.status, 200);
  const headers = { cookie: session.headers.getSetCookie().map(value => value.split(';')[0]).join('; ') };
  assert.deepEqual(await search('Secret', headers), []);
  assert.equal((await f.request(f.path, undefined, 'GET', headers)).status, 404);
  assert.equal((await f.request(f.path, { title: 'intrusion' }, 'PATCH', headers)).status, 404);
  assert.equal((await f.request(f.path, undefined, 'DELETE', headers)).status, 404);
  assert.equal((await f.request(`/api/agent-controller/gaia-chat/sessions/${f.id}/messages`, { message: 'Autre membre' }, 'POST', headers)).status, 404);
  const otherCreated = await f.request('/api/chat/threads', { message: 'Message autre membre' }, 'POST', headers);
  assert.equal(otherCreated.status, 202, await otherCreated.clone().text());
  const { id: otherId } = await otherCreated.json();
  for (let i = 0; i < 100; i++) {
    const view = await (await f.request(`/api/chat/threads/${otherId}`, undefined, 'GET', headers)).json();
    if (view.status !== 'running') break;
    await delay(100);
  }
  assert.equal((await f.request(`/api/chat/threads/${otherId}`, { title: 'Secret autre membre' }, 'PATCH', headers)).status, 204);
  assert.deepEqual(await search('Secret autre membre'), []);
  const charged = await f.consumed();
  assert.equal((await f.send('interrompre cette génération')).status, 202);
  await f.until(snapshot => snapshot.status === 'running' && snapshot.messages.some(message => message.text.includes('interrompre')));
  assert.equal((await f.request(f.path, undefined, 'DELETE')).status, 204);
  for (const path of [f.path, `${f.path}/events`, `/api/chat/threads/${branch.variantId}`]) assert.equal((await f.request(path)).status, 404);
  assert.equal((await f.send('Ne pas ressusciter')).status, 404);
  assert.equal((await f.request(`${f.path}/variants/${original.variantId}/select`, {})).status, 404);
  assert.deepEqual(await search('Secret'), []);
  await f.restart();
  assert.equal(await f.consumed(), charged);
  for (const text of ['À supprimer 1', 'À supprimer 2']) {
    const extra = await f.request('/api/chat/threads', { message: text });
    assert.equal(extra.status, 202, await extra.clone().text());
    const { id: extraId } = await extra.json();
    for (let i = 0; i < 100; i++) {
      const view = await (await f.request(`/api/chat/threads/${extraId}`)).json();
      if (view.status !== 'running') break;
      await delay(100);
    }
  }
  assert.equal((await f.request('/api/chat/threads', undefined, 'DELETE')).status, 204);
  await f.restart();
  assert.deepEqual(await (await f.request('/api/chat/threads')).json(), []);
  assert.deepEqual(await search('Secret', headers), [otherId]);
  assert.equal((await f.request(f.path)).status, 404);
});

test('editing and regenerating preserve earlier paths; selection changes only canonical context', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  await f.complete('Premier message');
  const original = await f.complete('Deuxième message');
  assert.equal(original.status, 'complete');
  assert.deepEqual(texts(original), ['Premier message', 'Réponse fictive 1', 'Deuxième message', 'Réponse fictive 2']);
  const edit = await f.complete('Message modifié', { editId: original.messages[2].id });
  assert.equal(edit.status, 'complete');
  assert.deepEqual(texts(edit), ['Premier message', 'Réponse fictive 1', 'Message modifié', 'Réponse fictive 3']);
  assert.equal(edit.variants.length, 2);
  assert.deepEqual(texts(await f.select(f.id)), texts(original));
  assert.equal((await f.send('Chemin obsolète', { variantId: edit.variantId })).status, 409);
  assert.equal(await f.consumed(), 9);
  const regen = await f.complete('', { regenerateId: original.messages[3].id });
  assert.deepEqual(texts(regen), ['Premier message', 'Réponse fictive 1', 'Deuxième message', 'Réponse fictive 4']);
  assert.equal(regen.variants.length, 3);
  await f.select(edit.variantId);
  const continued = await f.complete('Continuer ici');
  assert.deepEqual(texts(continued), ['Premier message', 'Réponse fictive 1', 'Message modifié', 'Réponse fictive 3', 'Continuer ici', 'Réponse fictive 5']);
  const providerContext = JSON.stringify(f.prompts.at(-1));
  assert.match(providerContext, /Message modifié/);
  assert.doesNotMatch(providerContext, /Deuxième message|Réponse fictive 2|Réponse fictive 4/);
  assert.equal(await f.consumed(), 15);
  assert.deepEqual(texts(await f.select(f.id)), texts(original));
  assert.equal(f.prompts.length, 5);
  assert.equal(await f.consumed(), 15);
  assert.deepEqual((await (await f.request('/api/chat/threads')).json()).map(thread => thread.id), [f.id]);
});

test('disconnect, duplicate admission and hard backend death never replay an interrupted run or charge twice', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const firstId = randomUUID();
  await f.complete('Message durable', { requestId: firstId });
  const duplicate = await f.send('Message durable', { requestId: firstId });
  assert.equal(duplicate.status, 202);
  assert.equal(await f.consumed(), 3);
  const requestId = randomUUID();
  const responses = await Promise.all([f.send('interrompre', { requestId }), f.send('interrompre', { requestId })]);
  assert.ok(responses.some(response => response.status === 202));
  assert.ok(responses.every(response => [202, 409].includes(response.status)));
  const active = await f.until(snapshot => snapshot.status === 'running' && texts(snapshot).includes('Réponse fictive 2'));
  const stream = await f.request(`${f.path}/events`);
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /running/);
  await reader.cancel();
  assert.equal((await f.read()).variantId, active.variantId);
  await f.restart();
  const recovered = await f.read();
  assert.equal(recovered.status, 'error');
  assert.deepEqual(texts(recovered).slice(0, 3), ['Message durable', 'Réponse fictive 1', 'interrompre']);
  assert.equal((await f.send('interrompre', { requestId })).status, 202);
  await delay(500);
  assert.equal((await f.read()).status, 'error');
  assert.equal(f.prompts.length, 2);
  assert.equal(await f.consumed(), 3);
  assert.equal((await f.complete('Reprendre manuellement')).status, 'complete');
  assert.equal(f.prompts.length, 3);
  const resumedContext = JSON.stringify(f.prompts.at(-1));
  assert.equal(resumedContext.match(/interrompre/g)?.length, 1);
  assert.match(resumedContext, /Message durable/);
  assert.equal(await f.consumed(), 6);
});

// A free port for the application of a web recipe, and its origin.
async function freeOrigin() {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return { port, origin: `http://localhost:${port}` };
}

// The application served for a web recipe, in front of the espace of the fixture, and a page of Google Chrome
// signed in as its member.
async function signedInPage(t, f, { port, origin }) {
  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(port)], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)), detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${f.port}` },
  });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; }); web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await delay(100);
  }
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies(f.cookie.split('; ').map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  return page;
}

// An element React has hydrated: before that, a press reaches the server-rendered markup only, and does nothing.
async function hydrated(locator) {
  await locator.waitFor();
  await locator.page().waitForFunction(element => Object.keys(element).some(key => key.startsWith('__reactProps$')),
    await locator.elementHandle());
}

test('web: navigation replaces the chat and restores the selected conversation variant', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const original = await f.complete('Message original');
  const branch = await f.complete('Message modifié', { editId: original.messages[0].id });
  assert.equal(branch.status, 'complete');
  assert.deepEqual(texts(branch), ['Message modifié', 'Réponse fictive 2']);
  const page = await signedInPage(t, f, { port, origin });
  // The tab of the browser names the page, and follows the conversation and the tab of the administration
  // without a new page (#280).
  const tabTitle = expected => page.waitForFunction(title => document.title === title, expected);
  await page.goto(origin);
  await tabTitle('Nouvelle conversation · Gaia');
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button').first().click();
  const history = page.getByRole('log');
  await history.getByText('Message modifié', { exact: true }).waitFor();
  await tabTitle('Message original · Gaia');
  await page.getByRole('button', { name: 'Variante précédente', exact: true }).click();
  await history.getByText('Message original', { exact: true }).waitFor();
  assert.equal(await history.getByText('Message modifié', { exact: true }).count(), 0);
  await page.getByRole('link', { name: 'Administration' }).click();
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  assert.equal(await page.getByRole('main', { name: 'Chat privé' }).count(), 0);
  await tabTitle('Utilisateurs · Administration · Gaia');
  const journal = page.getByRole('link', { name: 'Journal', exact: true });
  await hydrated(journal);
  await journal.click();
  await tabTitle('Journal · Administration · Gaia');
  // The sidebar stays out of the main landmark: only the page is announced as the content.
  assert.equal(await page.getByRole('main').getByRole('complementary').count(), 0);
  assert.equal(await page.getByRole('main').getByRole('heading', { name: 'Administration', exact: true }).count(), 1);
  await page.getByRole('link', { name: /Espace de travail/ }).click();
  await history.getByText('Message original', { exact: true }).waitFor();
  await tabTitle('Message original · Gaia');
  // Renamed in the header, the open conversation gives its new title to the tab without a new page.
  async function renameInHeader(from, to) {
    await page.getByRole('main').getByRole('button', { name: `Actions sur ${from}` }).click();
    await page.getByRole('menuitem', { name: 'Renommer' }).click();
    const field = page.getByRole('main').getByRole('textbox', { name: 'Titre de la conversation' });
    await field.fill(to);
    await field.press('Enter');
    await page.getByRole('main').getByRole('heading', { name: to, exact: true }).waitFor();
    await tabTitle(`${to} · Gaia`);
  }
  await renameInHeader('Message original', 'Synthèse renommée');
  await renameInHeader('Synthèse renommée', 'Message original');
  await page.reload();
  await history.getByText('Message original', { exact: true }).waitFor();
  await page.goto(`${origin}/?new=1`);
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal((await (await f.request('/api/chat/threads')).json()).length, 1, 'GET new does not create a conversation');
  await page.goto(`${origin}/?thread=${f.id}`);
  await history.getByText('Message original', { exact: true }).waitFor();
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/?search=1`);
  const mobileSearch = page.getByRole('searchbox', { name: 'Rechercher une conversation' });
  await mobileSearch.fill('Message original');
  assert.equal(await mobileSearch.count(), 1);
  await page.locator('.chat-search-results').getByRole('button', { name: /^Message original/ }).click();
  await history.getByText('Message original', { exact: true }).waitFor();
  await page.setViewportSize(desktop);
  await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Nouvelle variante');
  await page.getByRole('button', { name: 'Envoyer la modification' }).click();
  await history.getByText('Nouvelle variante', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Régénérer', exact: true }).click();
  await history.getByText('Réponse fictive 4', { exact: true }).waitFor();
  assert.equal(f.prompts.length, 4);
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).fill('Message original');
  await page.getByRole('heading', { name: 'Recherche', exact: true }).waitFor();
  await page.getByText(/1 conversation contient/).waitFor();
  await page.locator('.chat-search-results').getByRole('button', { name: /^Message original/ }).click();
  await history.getByText('Nouvelle variante', { exact: true }).waitFor();
  // Renamed in its row of the history, from a new conversation: the page stays where it was.
  const renames = [];
  page.on('request', request => { if (request.method() === 'PATCH') renames.push(request.postData()); });
  await page.getByRole('button', { name: /Nouvelle conversation/ }).click();
  const newConversation = page.getByRole('heading', { name: 'Que voulez-vous faire ?' });
  await newConversation.waitFor();
  await tabTitle('Nouvelle conversation · Gaia');
  const privateHistory = page.getByRole('navigation', { name: 'Historique privé' });
  const originalTitle = privateHistory.getByRole('button', { name: 'Message original', exact: true });
  await originalTitle.waitFor();
  const menuTrigger = privateHistory.getByRole('button', { name: 'Actions sur Message original' });
  const titleField = privateHistory.getByRole('textbox', { name: 'Titre de la conversation' });
  const isFocused = locator => locator.evaluate(element => document.activeElement === element);
  async function renameFromRow() {
    await menuTrigger.focus();
    await menuTrigger.press('ArrowDown');
    const rename = page.getByRole('menuitem', { name: 'Renommer' });
    await rename.waitFor();
    assert.equal(await isFocused(rename), true);
    await rename.press('Enter');
    await titleField.waitFor();
    // The current title, wholly selected, in the field that has the focus.
    assert.deepEqual(await titleField.evaluate(field => [document.activeElement === field, field.value, field.selectionStart, field.selectionEnd]),
      [true, 'Message original', 0, 'Message original'.length]);
    assert.equal(await page.getByRole('button', { name: 'Enregistrer' }).count(), 0);
  }
  // Escape gives back the title before, and the focus to it.
  await renameFromRow();
  await page.keyboard.type('Titre abandonné');
  await titleField.press('Escape');
  await originalTitle.waitFor();
  assert.equal(await isFocused(originalTitle), true);
  // An empty title keeps the title before, without asking the espace.
  await renameFromRow();
  await page.keyboard.press('Backspace');
  await page.keyboard.type('   ');
  await titleField.press('Enter');
  await originalTitle.waitFor();
  assert.deepEqual(renames, []);
  // Enter saves; a line break pasted becomes a space.
  await renameFromRow();
  await page.keyboard.insertText('Historique\nrenommé');
  await titleField.press('Enter');
  const renamedTitle = privateHistory.getByRole('button', { name: 'Historique renommé', exact: true });
  await renamedTitle.waitFor();
  assert.equal(await isFocused(renamedTitle), true);
  assert.deepEqual(renames, [JSON.stringify({ title: 'Historique renommé' })]);
  assert.equal(await newConversation.isVisible(), true);
  await privateHistory.getByRole('button', { name: 'Actions sur Historique renommé' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await page.getByText(/Votre mémoire personnelle et vos documents externes ne sont pas touchés/).waitFor();
  await assertDeletionDialog(page, 'Supprimer cette conversation ?');
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText(/Conversation supprimée/).waitFor();
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).fill('Message original');
  await page.getByText('Aucune conversation trouvée.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Effacer la recherche' }).click();
  await page.getByRole('button', { name: /Nouvelle conversation/ }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(await privateHistory.getByRole('button', { name: 'Sans titre', exact: true }).count(), 0);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Pour tout supprimer');
  await assertPrimaryHover(page.getByRole('button', { name: 'Envoyer' }));
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await privateHistory.getByRole('button', { name: 'Pour tout supprimer', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Supprimer toutes les conversations' }).click();
  await assertDeletionDialog(page, 'Supprimer toutes les conversations ?');
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText(/Conversations supprimées/).waitFor();
});

// What the page updates after an answer (the gauge, the notices, the history) never costs what one does meanwhile
// (#357): the search opened then changes the address, and the page used to reload whole, its text lost.
test('web: the search opened while the page updates after an answer keeps its text, and the gauge, the notices and the history follow the answer', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  // Each answer costs 3 credits: the third one crosses 80 % of the envelope and of the limit of the member.
  const f = await fixture(t, { origin, envelope: 10 });
  const { cycle, members: [{ id: memberId }] } = await (await f.request('/api/admin/credits')).json();
  assert.equal((await f.request('/api/admin/credits/limits', { cycleId: cycle.id, limits: [{ memberId, previousLimit: null, limit: 10 }] }, 'PUT')).status, 200);
  await f.complete('Message original');
  await f.complete('Deuxième message');
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('log');
  const gauge = percent => page.locator('.workspace-account summary').getByText(`${percent} % de crédits consommés`, { exact: true }).waitFor();
  const history = page.getByRole('navigation', { name: 'Historique privé' });
  const search = page.getByRole('searchbox', { name: 'Rechercher une conversation' });
  const notices = page.getByText(/atteint 80/);
  // Opened on a new conversation, not on the address of one: the first message changes the address without a new
  // page. That is what the router of Next.js refreshed badly; opened on the conversation, nothing was lost.
  await page.goto(`${origin}/?new=1`);
  await gauge(60);
  assert.equal(await notices.count(), 0);

  // What the page asks after the answer, of its server or of the interfaces, is held until the search is typed.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(url => url.origin === origin && ['/', '/api/credits/me', '/api/admin/credits/alert'].includes(url.pathname),
    async route => { await held; await route.continue().catch(() => {}); });
  const documents = [];
  const inFlight = new Set();
  let lastActivity = Date.now();
  page.on('request', request => {
    lastActivity = Date.now();
    inFlight.add(request);
    if (request.isNavigationRequest()) documents.push(request.url());
  });
  for (const event of ['requestfinished', 'requestfailed']) page.on(event, request => { lastActivity = Date.now(); inFlight.delete(request); });

  await page.getByRole('textbox', { name: 'Votre message' }).fill('Question posée');
  const updating = page.waitForRequest(`${origin}/api/credits/me`);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await log.getByText('Réponse fictive 3', { exact: true }).waitFor();
  await updating;
  const conversation = new URL(page.url()).search;
  await search.fill('Question posée');
  const result = page.locator('.chat-search-results').getByRole('button', { name: /^Question posée/ });
  await result.waitFor();
  release();
  // Until the page asks nothing more: whatever the update started is over.
  while (inFlight.size || Date.now() - lastActivity < 1_000) await delay(50);
  assert.deepEqual(documents, [], 'la page s’est rechargée');
  assert.equal(await search.inputValue(), 'Question posée');
  assert.equal(await result.isVisible(), true);
  await gauge(90);
  await history.getByRole('button', { name: 'Question posée', exact: true }).waitFor();

  // Back in the conversation, each notice shows once.
  await search.press('Escape');
  await log.getByText('Réponse fictive 3', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).search, conversation);
  await page.getByText('Vous avez atteint 80\u00a0% de votre limite de crédits IA.').waitFor();
  await page.getByText('L’entreprise a atteint 80\u00a0% de son enveloppe de crédits IA.').waitFor();
  assert.equal(await notices.count(), 2);
});

// The send button under the mouse takes the hover of the primary button of the espace (DESIGN.md, survol-principal).
// The sidebar folded into its rail (#333): the browser keeps it folded in a cookie the server reads, so that each
// page arrives folded; a command of the rail does its work without showing the bar again.
test('web: folded into its rail, the sidebar stays folded across pages and reloads, and its commands act without showing it again', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  assert.equal((await f.complete('Message original')).status, 'complete');
  // The espace collects avis d’utilisateur: « Donner votre avis » shows.
  assert.equal((await f.request('/api/feedback/setting', { enabled: true }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  const page = await signedInPage(t, f, { port, origin });
  const bar = page.getByRole('complementary', { name: 'Navigation principale' });
  const barWidth = async () => (await bar.boundingBox()).width;
  // Once what the last press started is over: the bar at its width.
  const settled = () => page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  const fold = page.getByRole('button', { name: 'Replier la barre latérale' });
  const show = page.getByRole('button', { name: 'Afficher la barre latérale' });
  const history = page.getByRole('log');
  const hasFocus = locator => locator.evaluate(element => new Promise(resolve => {
    const answer = () => resolve(document.activeElement === element);
    if (document.activeElement === element) answer(); else setTimeout(answer, 500);
  }));
  // What the server renders for this browser, before any script: the page as it arrives.
  const arrives = async path => {
    const html = await (await page.context().request.get(`${origin}${path}`)).text();
    return html.includes('aria-label="Afficher la barre latérale"') ? 'repliée' : html.includes('aria-label="Replier la barre latérale"') ? 'ouverte' : 'sans bouton';
  };

  // A first visit: the bar is open, with its button.
  await page.goto(`${origin}/?thread=${f.id}`);
  await history.getByText('Message original', { exact: true }).waitFor();
  assert.equal(await arrives('/'), 'ouverte');
  assert.equal(await barWidth(), 280);
  assert.equal(await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).count(), 1);
  await page.getByRole('banner').getByText('Variants', { exact: true }).waitFor();
  // Folding asks nothing of the espace: the browser alone keeps it.
  const asked = [];
  const listen = request => { if (!['GET', 'HEAD'].includes(request.method())) asked.push(`${request.method()} ${new URL(request.url()).pathname}`); };
  page.on('request', listen);
  await fold.click();
  await show.waitFor();
  await settled();
  assert.equal(await barWidth(), 64);
  assert.deepEqual(asked, []);
  page.off('request', listen);

  // After a reload the page arrives folded, on the conversation it showed.
  for (const path of ['/', '/administration', '/reglages']) assert.equal(await arrives(path), 'repliée', path);
  await page.reload();
  await history.getByText('Message original', { exact: true }).waitFor();
  await show.waitFor();
  assert.equal(await fold.count(), 0);
  assert.equal(await barWidth(), 64);
  // The rail shows neither the brand nor the conversations.
  assert.equal(await page.getByRole('navigation', { name: 'Historique privé' }).count(), 0);
  assert.equal(await page.getByRole('banner').count(), 0);

  // The loupe opens the page « Recherche », the cursor in its only field; the bar stays folded.
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await page.getByRole('heading', { name: 'Recherche', exact: true }).waitFor();
  const search = page.getByRole('searchbox', { name: 'Rechercher une conversation' });
  assert.equal(await search.count(), 1);
  assert.equal(await hasFocus(search), true);
  assert.equal(await page.getByRole('button', { name: 'Rechercher', exact: true }).getAttribute('aria-current'), 'page');
  await page.keyboard.type('Message original');
  await page.getByText(/1 conversation contient/).waitFor();
  assert.equal(await barWidth(), 64);

  // « + » opens a new conversation, the cursor in « Écrivez votre demande ».
  const message = page.getByRole('textbox', { name: 'Votre message' });
  await page.getByRole('button', { name: 'Nouvelle conversation', exact: true }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  assert.equal(await message.getAttribute('placeholder'), 'Écrivez votre demande');
  assert.equal(await hasFocus(message), true);
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await barWidth(), 64);

  // Administration and Réglages open folded, their command in relief; « Espace de travail » comes with them.
  assert.equal(await page.getByRole('link', { name: 'Espace de travail' }).count(), 0);
  for (const [name, path] of [['Administration', '/administration'], ['Réglages', '/reglages']]) {
    await page.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, path);
    await hydrated(show);
    assert.equal(await barWidth(), 64);
    assert.equal(await page.getByRole('link', { name, exact: true }).getAttribute('aria-current'), 'page');
    assert.equal(await page.getByRole('link', { name: 'Espace de travail', exact: true }).count(), 1);
  }
  // From there, the loupe and « + » lead to the chat, the cursor in their field, the bar still folded.
  await page.getByRole('link', { name: 'Rechercher', exact: true }).click();
  await page.getByRole('heading', { name: 'Recherche', exact: true }).waitFor();
  assert.equal(await hasFocus(search), true);
  assert.equal(await barWidth(), 64);
  await page.getByRole('link', { name: 'Réglages', exact: true }).click();
  await page.getByRole('heading', { name: 'Réglages', exact: true }).waitFor();
  const newLink = page.getByRole('link', { name: 'Nouvelle conversation', exact: true });
  await hydrated(newLink);
  await newLink.click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire ?' }).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Écrivez votre demande');
  assert.equal(await barWidth(), 64);

  // The initials open the menu of the account, with what the open bar shows on this page.
  // From the keyboard: served by `next dev`, the page has the indicator of Next.js over its bottom left corner.
  await page.getByRole('button', { name: `Compte : ${email}` }).press('Enter');
  const account = page.getByRole('dialog', { name: 'Compte' });
  await account.getByText(email, { exact: true }).waitFor();
  await account.getByRole('button', { name: 'Se déconnecter' }).waitFor();
  const credits = /\d+ % de crédits consommés/;
  const creditsInMenu = credits.exec(await account.innerText())?.[0];
  await page.keyboard.press('Escape');
  await account.waitFor({ state: 'detached' });

  // « Donner votre avis » opens its fenêtre directly, and takes the focus back when it closes.
  const opinion = page.getByRole('button', { name: 'Donner votre avis', exact: true });
  await opinion.press('Enter');
  await page.getByRole('dialog').getByRole('heading', { name: 'Votre avis sur Gaia' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal(await hasFocus(opinion), true);
  assert.equal(await barWidth(), 64);

  // Only the button shows the bar again; open, it stays so after a reload.
  await show.click();
  await fold.waitFor();
  await settled();
  assert.equal(await barWidth(), 280);
  assert.equal(await arrives('/'), 'ouverte');
  await page.reload();
  await fold.waitFor();
  assert.equal(await barWidth(), 280);
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Message original', exact: true }).waitFor();
  assert.equal(credits.exec(await page.locator('.workspace-account summary').innerText())?.[0], creditsInMenu);
});

// Where one was (#335). A second press on the command of the page shown, or of what is open, leads back where
// one was; Escape does the same for what opens for a moment, never for a whole page; nothing leads back while a
// typed text would be lost; the Back button of the browser leads to the same place. Bar open, then folded.
test('web: a second press and Escape lead back where one was, bar open and folded, never losing a typed text; the Back button of the browser leads to the same place', { timeout: 300_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  assert.equal((await f.complete('Message original')).status, 'complete');
  assert.equal((await f.request('/api/feedback/setting', { enabled: true }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  const page = await signedInPage(t, f, { port, origin });
  const conversation = `/?thread=${f.id}`;
  const address = () => { const { pathname, search } = new URL(page.url()); return pathname + search; };
  // The place of the page in the history of the browser: the Back button leads to the one before.
  const place = () => page.evaluate(() => window.navigation.currentEntry.index);
  const log = page.getByRole('log');
  const message = page.getByRole('textbox', { name: 'Votre message' });
  const heading = name => page.getByRole('heading', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const newConversation = heading('Que voulez-vous faire ?');
  // The Réglages or the Administration, a new page of the browser: its title comes from the server, before the
  // page answers a press or Escape.
  const arrivedOn = async name => {
    await heading(name).waitFor();
    await hydrated(link(name));
  };
  const hasFocus = locator => locator.evaluate(element => document.activeElement === element);
  // Back in the conversation of before: its messages, its address, the cursor in « Écrivez votre demande ».
  const backInConversation = async (expected = conversation) => {
    await log.getByText('Message original', { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Écrivez votre demande');
    assert.equal(address(), expected);
  };
  // Back on a page that is not a conversation: its title has the focus, without a ring.
  const backOnPage = async (name, path) => {
    await heading(name).waitFor();
    await page.waitForFunction(() => document.activeElement === document.querySelector('main h1'));
    assert.equal(await page.locator('main h1').evaluate(title => getComputedStyle(title).outlineStyle), 'none', `anneau sur le titre « ${name} »`);
    assert.equal(address(), path);
  };
  // What must not lead anywhere: a moment later, the page is still the one it was.
  const stays = async (path, shown) => {
    await page.waitForTimeout(400);
    assert.equal(address(), path);
    assert.equal(await shown.isVisible(), true, path);
  };

  await page.goto(`${origin}${conversation}`);
  await log.getByText('Message original', { exact: true }).waitFor();
  for (const state of ['ouverte', 'repliée']) {
    const folded = state === 'repliée';
    if (folded) {
      // The menu of the account left open in the bar closes with it: the bar shown again shows it closed, and
      // no Escape is spent on closing it under the rail.
      const fold = page.getByRole('button', { name: 'Replier la barre latérale' });
      const show = page.getByRole('button', { name: 'Afficher la barre latérale' });
      const signOut = page.locator('.workspace-account').getByRole('button', { name: 'Se déconnecter' });
      await page.locator('.workspace-account summary').press('Enter');
      await signOut.waitFor();
      await fold.click();
      await show.click();
      await fold.waitFor();
      // Once the bar has faded in: what it holds is hidden until then.
      await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
      assert.equal(await signOut.isVisible(), false, 'le menu du compte est resté ouvert sous la barre repliée');
      await page.locator('.workspace-account summary').press('Enter');
      await signOut.waitFor();
      await fold.click();
      await show.waitFor();
    }
    const plus = page.getByRole('button', { name: 'Nouvelle conversation', exact: true });
    const loupe = page.getByRole('button', { name: 'Rechercher', exact: true });
    const search = page.getByRole('searchbox', { name: 'Rechercher une conversation' });
    const openSearch = async () => {
      await (folded ? loupe : search).click();
      await heading('Recherche').waitFor();
    };

    // The search. Opening it leaves an entry in the history of the browser; Escape closes it, with what was
    // typed in it, and leads back to the conversation, at the place the Back button leads to.
    const start = await place();
    await openSearch();
    assert.equal(address(), `/?search=1&thread=${f.id}`, state);
    assert.equal(await place(), start + 1, state);
    await search.fill('Message');
    await page.getByText(/1 conversation contient/).waitFor();
    await search.press('Escape');
    await backInConversation();
    assert.equal(await heading('Recherche').count(), 0, state);
    assert.equal(await place(), start, state);
    if (!folded) assert.equal(await search.inputValue(), '');
    // The Back button of the browser leads to the same place.
    await openSearch();
    await page.goBack();
    await log.getByText('Message original', { exact: true }).waitFor();
    assert.equal(await heading('Recherche').count(), 0, state);
    assert.deepEqual([address(), await place()], [conversation, start], state);
    // Folded, the loupe pressed again; open, the cross of the field.
    await openSearch();
    if (folded) await loupe.click(); else await page.getByRole('button', { name: 'Effacer la recherche' }).click();
    await backInConversation();
    assert.equal(await place(), start, state);

    // A new conversation, still empty: « + » pressed again, Escape and the Back button lead back to the
    // conversation of before.
    await plus.click();
    await newConversation.waitFor();
    assert.deepEqual([address(), await place()], ['/?new=1', start + 1], state);
    await plus.click();
    await backInConversation();
    assert.equal(await place(), start, state);
    await plus.click();
    await newConversation.waitFor();
    await message.focus();
    await page.keyboard.press('Escape');
    await backInConversation();
    await plus.click();
    await newConversation.waitFor();
    await page.goBack();
    await log.getByText('Message original', { exact: true }).waitFor();
    assert.deepEqual([address(), await place()], [conversation, start], state);

    // With a message typed, nothing leads back: neither « + » pressed again nor Escape.
    await plus.click();
    await newConversation.waitFor();
    await message.fill('Brouillon gardé');
    await plus.click();
    await stays('/?new=1', newConversation);
    await message.focus();
    await page.keyboard.press('Escape');
    await stays('/?new=1', newConversation);
    assert.equal(await message.inputValue(), 'Brouillon gardé', state);
    // The search opened over it closes without losing it: the text of a search does not count.
    await openSearch();
    await search.fill('Message');
    await search.press('Escape');
    await newConversation.waitFor();
    assert.equal(await message.inputValue(), 'Brouillon gardé', state);
    assert.equal(address(), '/?new=1', state);
    await message.fill('');

    // Escape closes first what is open on the page, and does one thing only: the menu of the account, which
    // gives the focus back to its command, then a dialog. The new conversation stays.
    // From the keyboard: served by `next dev`, the page has the indicator of Next.js over its bottom left corner.
    if (folded) {
      const initials = page.getByRole('button', { name: `Compte : ${email}` });
      await initials.press('Enter');
      await page.getByRole('dialog', { name: 'Compte' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog', { name: 'Compte' }).waitFor({ state: 'detached' });
      await page.waitForFunction(name => document.activeElement?.getAttribute('aria-label') === name, `Compte : ${email}`);
    } else {
      const account = page.locator('.workspace-account');
      const line = account.locator('summary');
      const signOut = account.getByRole('button', { name: 'Se déconnecter' });
      // The line of the account, pressed again, closes its menu.
      await line.press('Enter');
      await signOut.waitFor();
      await line.press('Enter');
      await signOut.waitFor({ state: 'hidden' });
      await line.press('Enter');
      await signOut.waitFor();
      await signOut.focus();
      await page.keyboard.press('Escape');
      await signOut.waitFor({ state: 'hidden' });
      assert.equal(await hasFocus(line), true);
    }
    await stays('/?new=1', newConversation);
    const opinion = page.getByRole('button', { name: 'Donner votre avis', exact: true });
    await opinion.press('Enter');
    await page.getByRole('dialog').getByRole('heading', { name: 'Votre avis sur Gaia' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await stays('/?new=1', newConversation);
    await page.waitForFunction(() => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent.trim()) === 'Donner votre avis');
    // Nothing is open any more: Escape leads back.
    await message.focus();
    await page.keyboard.press('Escape');
    await backInConversation();

    // The Réglages and the Administration are whole pages: Escape never leaves them. Space follows a link of
    // the bar as a press does.
    await link('Réglages').focus();
    await page.keyboard.press('Space');
    await arrivedOn('Réglages');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await stays('/reglages', heading('Réglages'));
    await link('Administration').click();
    await arrivedOn('Administration');
    await link('Journal').click();
    await page.waitForURL(`${origin}/administration?onglet=journal`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await stays('/administration?onglet=journal', heading('Administration'));
    // The Back button of the browser still goes from tab to tab.
    await page.goBack();
    await page.waitForURL(`${origin}/administration`);
    await stays('/administration', heading('Administration'));
    // A credit limit in progress would be lost: « Administration » pressed again does nothing.
    await link('Crédits').click();
    await page.getByRole('button', { name: 'Modifier les limites' }).click();
    const limit = page.getByRole('spinbutton').first();
    await limit.fill('40');
    await link('Administration').click();
    await stays('/administration?onglet=credits', limit);
    assert.equal(await limit.inputValue(), '40', state);
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    // The focus goes back to « Modifier les limites » a moment later: the link is focused only then, or Enter
    // would press that button.
    await page.getByRole('button', { name: 'Modifier les limites' }).evaluate(button => new Promise(resolve => {
      const back = () => document.activeElement === button ? resolve() : requestAnimationFrame(back);
      back();
    }));
    // « Administration » pressed again, here by Enter, leads back where one was before entering it, whatever
    // the tab opened since: the Réglages, the focus on their title.
    await link('Administration').focus();
    await page.keyboard.press('Enter');
    await backOnPage('Réglages', '/reglages');
    // From there the loupe and « + » lead to the chat, and back: Escape closes the search, « + » pressed again
    // leaves the new conversation.
    await link('Rechercher').click();
    await heading('Recherche').waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await backOnPage('Réglages', '/reglages');
    await link('Nouvelle conversation').click();
    await newConversation.waitFor();
    await plus.click();
    await backOnPage('Réglages', '/reglages');
    // « Réglages » pressed again, here by Space: back in the conversation.
    await link('Réglages').focus();
    await page.keyboard.press('Space');
    await backInConversation();

    // Reached directly (a link, a bookmark), a page leads back to the last conversation.
    await page.goto(`${origin}/reglages`);
    await arrivedOn('Réglages');
    await link('Réglages').click();
    await backInConversation('/');
    await page.goto(`${origin}${conversation}`);
    await log.getByText('Message original', { exact: true }).waitFor();
  }

  // On a phone the bar is on top of the page, behind « Navigation »: the same rule for its commands.
  await page.setViewportSize({ width: 390, height: 844 });
  const navigation = page.getByRole('button', { name: 'Navigation' });
  const showCommands = async () => {
    await hydrated(navigation);
    if (await navigation.getAttribute('aria-expanded') !== 'true') await navigation.click();
  };
  const plus = page.getByRole('button', { name: 'Nouvelle conversation', exact: true });
  await showCommands();
  await plus.click();
  await newConversation.waitFor();
  await showCommands();
  await plus.click();
  await backInConversation();
  await showCommands();
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).click();
  await heading('Recherche').waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).count(), 1);
  await page.keyboard.press('Escape');
  await backInConversation();
  await showCommands();
  await link('Réglages').click();
  await heading('Réglages').waitFor();
  await showCommands();
  await link('Réglages').click();
  await backInConversation();
  // Escape closes « Navigation » first. The menu of the account left open behind it is hidden with it, and
  // takes no Escape: the next one leaves the new conversation.
  await showCommands();
  await page.locator('.workspace-account summary').press('Enter');
  await page.locator('.workspace-account').getByRole('button', { name: 'Se déconnecter' }).waitFor();
  await plus.click();
  await newConversation.waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Navigation', expanded: false }).waitFor();
  await stays('/?new=1', newConversation);
  await page.keyboard.press('Escape');
  await backInConversation();
});

async function assertPrimaryHover(button) {
  await button.hover();
  await button.page().waitForTimeout(300);
  const [background, hover] = await button.evaluate(element => {
    const probe = document.createElement('span');
    probe.style.background = 'var(--gaia-primary-hover, var(--survol-principal))';
    element.parentElement.append(probe);
    const colours = [getComputedStyle(element).backgroundColor, getComputedStyle(probe).backgroundColor];
    probe.remove();
    return colours;
  });
  assert.equal(background, hover);
}

// A dialog of the chat that deletes opens with the focus on « Annuler », and its « Supprimer » is the button that
// deletes: pale red, with a red text and a red contour (DESIGN.md, button-destructive).
async function assertDeletionDialog(page, title) {
  const dialog = page.getByRole('dialog', { name: title });
  await dialog.waitFor();
  await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]'));
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'Annuler', title);
  const colours = await dialog.getByRole('button', { name: 'Supprimer', exact: true }).evaluate((button) => {
    const style = getComputedStyle(button);
    return [style.backgroundColor, style.color, style.borderTopColor];
  });
  assert.deepEqual(colours, ['rgb(250, 235, 234)', 'rgb(185, 69, 59)', 'rgb(212, 87, 78)'], title);
}

test('POST /api/chat/threads replays the same requestId across a full backend restart without duplicating the thread or inference', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const requestId = randomUUID();
  const created = await f.request('/api/chat/threads', { message: 'Premier message durable', requestId });
  assert.equal(created.status, 202, await created.clone().text());
  const { id, status } = await created.json();
  assert.equal(status, 'running');
  assert.match(id, /^[0-9a-f-]{36}$/i);

  for (let i = 0; i < 100; i++) {
    const snapshot = await (await f.request(`/api/chat/threads/${id}`)).json();
    if (snapshot.status !== 'running') break;
    await delay(100);
  }
  assert.equal(f.prompts.length, 1);
  const beforeThreads = await (await f.request('/api/chat/threads')).json();

  await f.restart();

  const replayed = await f.request('/api/chat/threads', { message: 'Premier message durable', requestId });
  assert.equal(replayed.status, 202, await replayed.clone().text());
  assert.deepEqual(await replayed.json(), { id, status: 'running' });
  assert.equal(f.prompts.length, 1);
  const afterThreads = await (await f.request('/api/chat/threads')).json();
  assert.equal(afterThreads.length, beforeThreads.length);
  assert.equal(afterThreads.filter(thread => thread.id === id).length, 1);
});

async function collectSnapshots(response) {
  assert.equal(response.status, 200);
  const snapshots = [];
  let buffer = '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    for (;;) {
      const boundary = buffer.indexOf('\n\n');
      if (boundary < 0) break;
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const lines = frame.split('\n');
      const eventLine = lines.find(line => line.startsWith('event: '));
      const dataLine = lines.find(line => line.startsWith('data: '));
      if (dataLine && (!eventLine || eventLine === 'event: snapshot')) snapshots.push(JSON.parse(dataLine.slice(6)));
    }
  }
  return snapshots;
}

test('first-turn async refusal purges the thread, emits discarded: true on SSE, survives restart, and frees requestId for retry', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const requestId = randomUUID();
  const draft = 'refuser-une-fois premier message';
  const created = await f.request('/api/chat/threads', { message: draft, requestId });
  assert.equal(created.status, 202, await created.clone().text());
  const { id } = await created.json();

  const sseResponse = await f.request(`/api/chat/threads/${id}/events`);
  const snapshots = await collectSnapshots(sseResponse);
  const terminal = snapshots.at(-1);
  assert.equal(terminal?.discarded, true, JSON.stringify(snapshots));
  assert.equal(terminal?.status, 'unavailable');
  assert.equal(terminal?.draft, draft);
  assert.deepEqual(terminal?.messages, []);

  assert.deepEqual(await (await f.request('/api/chat/threads')).json(), []);
  assert.equal((await f.request(`/api/chat/threads/${id}`)).status, 404);

  await f.restart();
  assert.deepEqual(await (await f.request('/api/chat/threads')).json(), []);
  assert.equal((await f.request(`/api/chat/threads/${id}`)).status, 404);

  const retried = await f.request('/api/chat/threads', { message: draft, requestId });
  assert.equal(retried.status, 202, await retried.clone().text());
  const retryBody = await retried.json();
  assert.notEqual(retryBody.id, id);

  const retrySnapshots = await collectSnapshots(await f.request(`/api/chat/threads/${retryBody.id}/events`));
  assert.equal(retrySnapshots.at(-1)?.status, 'complete');
  assert.equal(retrySnapshots.at(-1)?.discarded, undefined);
  const threads = await (await f.request('/api/chat/threads')).json();
  assert.equal(threads.length, 1);
  assert.equal(threads[0].id, retryBody.id);
});

test('first-turn stop or technical error after user persistence preserves the thread', { timeout: 60_000 }, async t => {
  const f = await fixture(t);

  // 1. Stop after user message + partial assistant response are persisted -> preserved
  const stoppedLate = await f.request('/api/chat/threads', { message: 'interrompre après persistance', requestId: randomUUID() });
  assert.equal(stoppedLate.status, 202);
  const { id: lateId } = await stoppedLate.json();
  for (let i = 0; i < 100; i++) {
    const snap = await (await f.request(`/api/chat/threads/${lateId}`)).json();
    if (snap.messages?.some(m => m.role === 'assistant' && m.text)) break;
    await delay(50);
  }
  assert.equal((await f.request(`/api/agent-controller/gaia-chat/sessions/${lateId}/abort`, {})).status, 204);
  const lateSnapshots = await collectSnapshots(await f.request(`/api/chat/threads/${lateId}/events`));
  assert.equal(lateSnapshots.at(-1)?.discarded, undefined);
  assert.equal(lateSnapshots.at(-1)?.status, 'stopped');
  assert.equal(lateSnapshots.at(-1)?.messages.some(m => m.role === 'user' && m.text === 'interrompre après persistance'), true);

  // 2. Technical failure after user message is persisted -> preserved
  const errored = await f.request('/api/chat/threads', { message: 'erreur-technique après persistance', requestId: randomUUID() });
  assert.equal(errored.status, 202);
  const { id: errId } = await errored.json();
  const errSnapshots = await collectSnapshots(await f.request(`/api/chat/threads/${errId}/events`));
  assert.equal(errSnapshots.at(-1)?.discarded, undefined);
  assert.equal(errSnapshots.at(-1)?.status, 'error');
  assert.equal(errSnapshots.at(-1)?.messages.some(m => m.role === 'user' && m.text === 'erreur-technique après persistance'), true);

  const threads = await (await f.request('/api/chat/threads')).json();
  assert.deepEqual(new Set(threads.map(th => th.id)), new Set([lateId, errId]));
});

test('editing the first message of an existing conversation never purges the root conversation on async refusal', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const initial = await f.complete('Message initial conservé');
  assert.equal(initial.status, 'complete');
  const firstUserId = initial.messages.find(m => m.role === 'user').id;

  const editRes = await f.send('refuser-toujours édition premier message', { editId: firstUserId, variantId: initial.variantId });
  assert.equal(editRes.status, 202, await editRes.clone().text());
  const snapshots = await collectSnapshots(await f.request(`${f.path}/events`));
  const terminal = snapshots.at(-1);
  assert.equal(terminal?.discarded, undefined);
  assert.equal(terminal?.status, 'unavailable');
  assert.equal(terminal?.draft, 'refuser-toujours édition premier message');
  assert.equal(terminal?.variants.length, 2);

  const threads = await (await f.request('/api/chat/threads')).json();
  assert.equal(threads.length, 1);
  assert.equal(threads[0].id, f.id);
  const rootSnapshot = await f.select(initial.variantId);
  assert.deepEqual(texts(rootSnapshot), ['Message initial conservé', 'Réponse fictive 1']);
});

// On a phone with a touch screen (#317): each isolated command of the chat keeps its look and reaches 44 px by
// an invisible zone; the rows of the history and the links of the bar, too close to each other for such a zone,
// are 44 px high themselves. On a computer, a row of one line of title is 34 px high, as a link of the bar.
test('web: on a touch screen of a phone, the commands of the chat reach 44 px and the rows of the bar are 44 px high', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  assert.equal((await f.complete('Message original')).status, 'complete');
  const page = await signedInPage(t, f, { port, origin });
  const rowOf = (title) => title.locator('xpath=..');
  const height = async (locator) => Math.round((await locator.boundingBox()).height);
  await page.goto(`${origin}/?thread=${f.id}`);
  const title = page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Message original', exact: true });
  await title.waitFor();
  assert.equal(await height(rowOf(title)), 34, 'Ligne de l’historique sur ordinateur');
  assert.equal(await height(page.getByRole('link', { name: 'Réglages' })), 34, 'Lien de la barre sur ordinateur');
  const { withTouchPage, assertTouchZones } = await import('../../../scripts/recette-touch-zone.mjs');
  await withTouchPage(page, `${origin}/?thread=${f.id}`, async (touch) => {
    touch.setDefaultTimeout(15_000);
    await touch.getByRole('log').getByText('Réponse fictive 1', { exact: true }).waitFor();
    await assertTouchZones([[touch.getByRole('button', { name: 'Copier', exact: true }), 32]]);
    await touch.getByRole('button', { name: 'Navigation' }).click();
    const history = touch.getByRole('navigation', { name: 'Historique privé' });
    const touchTitle = history.getByRole('button', { name: 'Message original', exact: true });
    await touchTitle.waitFor();
    assert.equal(await height(rowOf(touchTitle)), 44, 'Ligne de l’historique au téléphone');
    assert.equal(await height(touch.getByRole('link', { name: 'Réglages' })), 44, 'Lien de la barre au téléphone');
    await assertTouchZones([
      [history.getByRole('button', { name: 'Actions sur Message original' }), 32],
      [touch.getByRole('button', { name: /Nouvelle conversation/ }), 40],
    ]);
  });
});
