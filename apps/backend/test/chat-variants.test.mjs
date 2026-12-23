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
  // The answer to a message that says « dicter » is written as the recipe dictates it: `dictate(text)` adds to
  // it, `dictate()` ends it. To one that says « muet », nothing is written before the recipe dictates.
  let dictate, closing;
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
    const silent = text.includes('muet');
    if (!silent) chunk([{ index: 0, delta: { role: 'assistant', content: `Réponse fictive ${prompts.length}` }, finish_reason: null }]);
    if (interrupted) return;
    const end = () => {
      chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
      chunk([], { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 });
      res.end('data: [DONE]\n\n');
    };
    // Asked for as the recipe ends, as after a failure: ended at once, the espace waits for it before it stops.
    if (!text.includes('dicter') && !silent || closing) return end();
    dictate = more => {
      if (more !== undefined) return chunk([{ index: 0, delta: { content: more }, finish_reason: null }]);
      dictate = undefined;
      end();
    };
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
    // An answer still dictated ends first: the espace waits for it before it stops.
    closing = true;
    dictate?.();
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
  return { get id() { return id; }, get path() { return path(); }, prompts, request, send, read, until, complete, select, consumed, dictate: more => dictate(more), restart: async () => { await stop('SIGKILL'); await start(); }, get port() { return port; }, origin, cookie };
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
async function signedInPage(t, f, { port, origin, permissions = [] }) {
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
  const context = await browser.newContext({ permissions });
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

// The account of the bar (#345): its line at the foot of the open bar or, bar folded, its initials in the rail,
// one of the two showing at a time, and the menu both open. Réglages, Administration, « Donner votre avis » and
// « Se déconnecter » are its entries, no longer commands of the bar.
const accountButton = (page, address = email) => page.getByRole('button', { name: `Compte\u00a0: ${address}`, exact: true });
const accountMenu = page => page.getByRole('menu', { name: 'Compte', exact: true });
// Opened from the keyboard: served by `next dev`, the page has the indicator of Next.js over its bottom left
// corner, where the account is. The focus is then on the first entry of the menu.
async function openAccountMenu(page, address) {
  const button = accountButton(page, address);
  await hydrated(button);
  await button.press('Enter');
  const menu = accountMenu(page);
  await menu.waitFor();
  // Arrived where it opens: its entry over 4 px is over.
  await menu.evaluate(element => Promise.allSettled(element.closest('[data-placement]').getAnimations().map(animation => animation.finished)));
  return menu;
}
const accountEntry = async (page, name) => (await openAccountMenu(page)).getByRole('menuitem', { name, exact: true });
// The focus on what opened the menu of the account, once the menu or what an entry opened has left the page.
const focusOnAccount = page => page.waitForFunction(name => document.activeElement?.getAttribute('aria-label') === name, `Compte\u00a0: ${email}`);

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
  await (await accountEntry(page, 'Administration')).click();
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
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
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
  const newConversation = page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' });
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
  await assertDeletionDialog(page, 'Supprimer cette conversation\u00a0?');
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByText(/Conversation supprimée/).waitFor();
  await page.getByRole('searchbox', { name: 'Rechercher une conversation' }).fill('Message original');
  await page.getByText('Aucune conversation trouvée.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Effacer la recherche' }).click();
  await page.getByRole('button', { name: /Nouvelle conversation/ }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  assert.equal(await privateHistory.getByRole('button', { name: 'Sans titre', exact: true }).count(), 0);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Pour tout supprimer');
  await assertPrimaryHover(page.getByRole('button', { name: 'Envoyer' }));
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await privateHistory.getByRole('button', { name: 'Pour tout supprimer', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Supprimer toutes les conversations' }).click();
  await assertDeletionDialog(page, 'Supprimer toutes les conversations\u00a0?');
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
  // « % » after a no-break space: a text given as a pattern is read as written, its spaces not made plain.
  const gauge = percent => accountButton(page).getByText(new RegExp(`^${percent}\u00a0% de crédits consommés$`)).waitFor();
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

  // The head of the menu of the account says who is signed in and, in the chat only, the credits its line shows.
  const inChat = await openAccountMenu(page);
  await inChat.getByText(email, { exact: true }).waitFor();
  await inChat.getByText(/^90\u00a0% de crédits consommés$/).waitFor();
  await inChat.getByRole('menuitem', { name: 'Réglages', exact: true }).click();
  await page.getByRole('heading', { name: 'Réglages', exact: true }).waitFor();
  const inSettings = await openAccountMenu(page);
  await inSettings.getByText(email, { exact: true }).waitFor();
  assert.equal(await page.getByText(/de crédits consommés/).count(), 0, 'les crédits ne se lisent que dans le chat');
});

// A stopped answer changes identifier when the espace stores it, a moment after « Génération arrêtée. » (#374).
// In the page of a recipe, what the espace stored (the « snapshot » that ends a generation) waits until
// `releaseStoredAnswer()`, and `copiedLog` tells when the tick of « Copier » showed (#369), when what was stored
// reached the page and when the tick was erased.
function holdStoredAnswer() {
  window.copiedLog = [];
  const log = what => window.copiedLog.push([what, performance.now()]);
  let held = [];
  window.storedAnswerHeld = false;
  window.releaseStoredAnswer = () => {
    const waiting = held ?? [];
    held = undefined;
    for (const deliver of waiting) { log('stored'); deliver(); }
  };
  const listen = EventSource.prototype.addEventListener;
  EventSource.prototype.addEventListener = function (type, listener, ...rest) {
    return listen.call(this, type, type !== 'snapshot' ? listener : event => {
      if (!held || JSON.parse(event.data).status === 'running') return listener(event);
      // The page closes its stream when it gets what was stored. Closed here, the stream does not end under
      // the page, which would say « Connexion à la conversation interrompue. » and ask for it again.
      this.close();
      held.push(() => listener(event));
      window.storedAnswerHeld = true;
    }, ...rest);
  };
  let shown = false;
  const watch = () => {
    const shows = [...document.querySelectorAll('article button[aria-label="Copier"] use')].some(drawn => drawn.getAttribute('href').endsWith('#coche'));
    if (shows === shown) return;
    shown = shows;
    log(shown ? 'shown' : 'erased');
  };
  document.addEventListener('DOMContentLoaded', () => new MutationObserver(watch).observe(document, { subtree: true, childList: true, characterData: true, attributes: true }));
}

// A new conversation whose answer was stopped: « Génération arrêtée. » is said, and what the espace stored waits.
async function stoppedAnswerNotYetStored(page, origin) {
  await page.goto(`${origin}/?new=1`);
  await page.getByRole('textbox', { name: 'Votre message' }).fill('interrompre');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  const answer = page.getByRole('article', { name: 'Gaia' });
  await answer.getByText(/Réponse fictive \d/).waitFor();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await page.getByText('Génération arrêtée.').waitFor();
  await page.waitForFunction(() => window.storedAnswerHeld);
  return answer;
}

// The tick shows once and stays its two seconds, give or take what the page may take to draw it, whenever
// what was stored reached the page; « Copier » has the focus still.
async function assertCopiedForTwoSeconds(answer, order) {
  const page = answer.page();
  await page.waitForFunction(() => window.copiedLog.some(([what]) => what === 'shown'));
  await page.waitForFunction(() => window.copiedLog.at(-1)[0] === 'erased');
  const log = await page.evaluate(() => window.copiedLog);
  assert.deepEqual(log.map(([what]) => what), order);
  const at = Object.fromEntries(log);
  assert.ok(at.erased - at.shown >= 1_500 && at.erased - at.shown <= 4_000, `la coche est restée ${Math.round(at.erased - at.shown)} ms`);
  assert.equal(await answer.getByRole('button', { name: 'Copier', exact: true }).evaluate(button => document.activeElement === button), true, '« Copier » a perdu le focus');
}

test('web: the tick of « Copier » stays two seconds and « Copier » keeps the focus when the stopped answer is stored meanwhile; « Régénérer », the variants and « Modifier » then work on what was stored', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin, permissions: ['clipboard-read', 'clipboard-write'] });
  await page.addInitScript(holdStoredAnswer);
  const answer = await stoppedAnswerNotYetStored(page, origin);
  await answer.getByRole('button', { name: 'Copier', exact: true }).click();
  await answer.getByRole('button', { name: 'Copier', exact: true }).locator('use[href$="#coche"]').waitFor();
  await page.evaluate(() => window.releaseStoredAnswer());
  await assertCopiedForTwoSeconds(answer, ['shown', 'stored', 'erased']);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Réponse fictive 1');

  // The page asks for the credits once it has what the espace stored.
  const stored = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/credits/me');
  const shows = text => answer.getByText(text, { exact: true }).waitFor();
  await answer.getByRole('button', { name: 'Régénérer', exact: true }).click();
  await shows('Réponse fictive 2');
  const secondStored = stored();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await page.getByText('2 / 2', { exact: true }).waitFor();
  await secondStored;
  await page.getByRole('button', { name: 'Variante précédente' }).click();
  await page.getByText('1 / 2', { exact: true }).waitFor();
  await shows('Réponse fictive 1');
  await page.getByRole('button', { name: 'Variante suivante' }).click();
  await page.getByText('2 / 2', { exact: true }).waitFor();
  await shows('Réponse fictive 2');
  assert.equal(await answer.count(), 1);
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Bonjour');
  await page.getByRole('button', { name: 'Envoyer la modification' }).click();
  await page.getByText('3 / 3', { exact: true }).waitFor();
  await shows('Réponse fictive 3');
  assert.deepEqual(await page.getByRole('article', { name: 'Vous' }).locator('.chat-message-text').allInnerTexts(), ['Bonjour']);
});

test('web: « Copier » pressed while the stopped answer is stored copies it, draws its tick two seconds and keeps the focus', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin, permissions: ['clipboard-read', 'clipboard-write'] });
  await page.addInitScript(holdStoredAnswer);

  // Stored once the button is down, before it is let go.
  let answer = await stoppedAnswerNotYetStored(page, origin);
  await page.evaluate(() => window.addEventListener('pointerdown', () => window.releaseStoredAnswer(), { once: true, capture: true }));
  await answer.getByRole('button', { name: 'Copier', exact: true }).click();
  await assertCopiedForTwoSeconds(answer, ['stored', 'shown', 'erased']);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Réponse fictive 1');

  // Stored once the press is over, while the browser still writes to the clipboard.
  answer = await stoppedAnswerNotYetStored(page, origin);
  await page.evaluate(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async text => {
      await write(text);
      window.releaseStoredAnswer();
      await new Promise(resolve => setTimeout(resolve, 100));
    };
  });
  await answer.getByRole('button', { name: 'Copier', exact: true }).click();
  await assertCopiedForTwoSeconds(answer, ['stored', 'shown', 'erased']);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Réponse fictive 2');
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
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  assert.equal(await message.getAttribute('placeholder'), 'Écrivez votre demande');
  assert.equal(await hasFocus(message), true);
  assert.equal(new URL(page.url()).search, '?new=1');
  assert.equal(await barWidth(), 64);

  // The bottom of the rail keeps the initials only in the chat (#345): Administration, Réglages and « Donner
  // votre avis » are entries of the menu of the account, which the initials open.
  const railCommands = () => bar.getByRole('button').or(bar.getByRole('link')).evaluateAll(commands => commands.map(command => command.getAttribute('aria-label')));
  assert.deepEqual(await railCommands(), ['Afficher la barre latérale', 'Rechercher', 'Nouvelle conversation', `Compte\u00a0: ${email}`]);
  // Administration and Réglages open folded from that menu; « Espace de travail » comes with them, above the
  // initials. There the menu says who is signed in, without the credits: only the chat knows them.
  for (const [name, path] of [['Administration', '/administration'], ['Réglages', '/reglages']]) {
    await (await accountEntry(page, name)).click();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, path);
    await hydrated(show);
    assert.equal(await barWidth(), 64);
    assert.deepEqual(await railCommands(), ['Afficher la barre latérale', 'Rechercher', 'Nouvelle conversation', 'Espace de travail', `Compte\u00a0: ${email}`]);
    const menu = await openAccountMenu(page);
    await menu.getByText(email, { exact: true }).waitFor();
    assert.equal(await menu.getByText(/crédits consommés/).count(), 0, name);
    // The entry of the page shown looks as the others: no mark.
    assert.equal(await menu.getByRole('menuitem', { name, exact: true }).getAttribute('aria-current'), null, name);
    assert.equal(await menu.locator('[aria-checked], [aria-selected="true"], [aria-current]').count(), 0, name);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
  }
  // From there, the loupe and « + » lead to the chat, the cursor in their field, the bar still folded.
  await page.getByRole('link', { name: 'Rechercher', exact: true }).click();
  await page.getByRole('heading', { name: 'Recherche', exact: true }).waitFor();
  assert.equal(await hasFocus(search), true);
  assert.equal(await barWidth(), 64);
  await (await accountEntry(page, 'Réglages')).click();
  await page.getByRole('heading', { name: 'Réglages', exact: true }).waitFor();
  const newLink = page.getByRole('link', { name: 'Nouvelle conversation', exact: true });
  await hydrated(newLink);
  await newLink.click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Écrivez votre demande');
  assert.equal(await barWidth(), 64);

  // The initials open the menu of the account on the right of the rail, with what the line of the account
  // shows on this page: in its head the address and, in the chat, the credits consumed; then its entries in
  // their order, a line before « Se déconnecter ».
  const account = await openAccountMenu(page);
  await account.getByText(email, { exact: true }).waitFor();
  const credits = /\d+\u00a0% de crédits consommés/;
  const creditsInMenu = credits.exec(await account.innerText())?.[0];
  assert.deepEqual(await account.getByRole('menuitem').allInnerTexts(), ['Réglages', 'Administration', 'Donner votre avis', 'Se déconnecter']);
  const line = (await account.getByRole('separator').boundingBox()).y;
  assert.ok(line > (await account.getByRole('menuitem', { name: 'Donner votre avis' }).boundingBox()).y, 'filet après « Donner votre avis »');
  assert.ok(line < (await account.getByRole('menuitem', { name: 'Se déconnecter' }).boundingBox()).y, 'filet avant « Se déconnecter »');
  assert.ok((await page.locator('.gaia-account-menu').boundingBox()).x >= 64, 'menu du compte à droite de la bande');
  await page.keyboard.press('Escape');
  await account.waitFor({ state: 'detached' });
  await focusOnAccount(page);

  // « Donner votre avis » closes the menu and opens its fenêtre; the initials take the focus back when it closes.
  await (await accountEntry(page, 'Donner votre avis')).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Votre avis sur Gaia' }).waitFor();
  assert.equal(await accountMenu(page).count(), 0);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await focusOnAccount(page);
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
  // Open, the foot of the bar is the line of the account alone, with the same credits; its menu is the same.
  assert.equal(credits.exec(await accountButton(page).innerText())?.[0], creditsInMenu);
  for (const name of ['Administration', 'Réglages', 'Espace de travail']) assert.equal(await bar.getByRole('link', { name, exact: true }).count(), 0, name);
  assert.equal(await bar.getByRole('button', { name: 'Donner votre avis' }).count(), 0);
  const fromLine = await openAccountMenu(page);
  assert.deepEqual(await fromLine.getByRole('menuitem').allInnerTexts(), ['Réglages', 'Administration', 'Donner votre avis', 'Se déconnecter']);
  // Above the line and as wide as it, 13 px above it: 8 px above the line drawn over the foot of the bar.
  const [row, surface] = [await accountButton(page).boundingBox(), await page.locator('.gaia-account-menu').boundingBox()];
  assert.deepEqual([surface.x, surface.width], [row.x, row.width]);
  assert.equal(row.y - (surface.y + surface.height), 13);
  await page.keyboard.press('Escape');
  await fromLine.waitFor({ state: 'detached' });
  // On the Réglages, « Espace de travail » stays a link of the bar, just above the line of the account.
  await (await accountEntry(page, 'Réglages')).click();
  await page.getByRole('heading', { name: 'Réglages', exact: true }).waitFor();
  const workspace = bar.getByRole('link', { name: 'Espace de travail', exact: true });
  await hydrated(accountButton(page));
  const [above, under] = [await workspace.boundingBox(), await accountButton(page).boundingBox()];
  assert.ok(above.y + above.height <= under.y && under.y - (above.y + above.height) <= 16, `« Espace de travail » à ${above.y}, ligne du compte à ${under.y}`);
  for (const name of ['Administration', 'Réglages']) assert.equal(await bar.getByRole('link', { name, exact: true }).count(), 0, name);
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
  const newConversation = heading('Que voulez-vous faire\u00a0?');
  // The Réglages or the Administration, a new page of the browser: its title comes from the server, before the
  // page answers a press or Escape.
  const arrivedOn = async name => {
    await heading(name).waitFor();
    await hydrated(accountButton(page));
  };
  // An entry of the menu of the account, opened from its line or, bar folded, from the initials.
  const entry = name => accountEntry(page, name);
  // The same entry reached from the keyboard: the arrows from the first one, then Enter.
  const enterEntry = async name => {
    const menu = await openAccountMenu(page);
    const names = await menu.getByRole('menuitem').allInnerTexts();
    for (let press = 0; press < names.indexOf(name); press += 1) await page.keyboard.press('ArrowDown');
    await page.waitForFunction(expected => document.activeElement?.textContent.trim() === expected, name);
    await page.keyboard.press('Enter');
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
      await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
      await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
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
    // gives the focus back to its line (to the initials, bar folded), then a dialog. The new conversation stays.
    const menu = await openAccountMenu(page);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await focusOnAccount(page);
    await stays('/?new=1', newConversation);
    // « Donner votre avis », here from the keyboard: the menu closes, the fenêtre opens; closed, the focus is
    // back on what opened the menu.
    await enterEntry('Donner votre avis');
    await page.getByRole('dialog').getByRole('heading', { name: 'Votre avis sur Gaia' }).waitFor();
    assert.equal(await accountMenu(page).count(), 0, state);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await stays('/?new=1', newConversation);
    await focusOnAccount(page);
    // Nothing is open any more: Escape leads back.
    await message.focus();
    await page.keyboard.press('Escape');
    await backInConversation();

    // The Réglages and the Administration are whole pages, reached from the menu of the account, from the
    // keyboard as with the mouse: Escape never leaves them.
    await enterEntry('Réglages');
    await arrivedOn('Réglages');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await stays('/reglages', heading('Réglages'));
    await (await entry('Administration')).click();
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
    // A credit limit in progress would be lost: the entry of the page shown, « Administration », closes the
    // menu and the page stays.
    await link('Crédits').click();
    await page.getByRole('button', { name: 'Modifier les limites' }).click();
    const limit = page.getByRole('spinbutton').first();
    await limit.fill('40');
    await (await entry('Administration')).click();
    await accountMenu(page).waitFor({ state: 'detached' });
    await stays('/administration?onglet=credits', limit);
    assert.equal(await limit.inputValue(), '40', state);
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    // The focus goes back to « Modifier les limites » a moment later: the link is focused only then, or Enter
    // would press that button.
    await page.getByRole('button', { name: 'Modifier les limites' }).evaluate(button => new Promise(resolve => {
      const back = () => document.activeElement === button ? resolve() : requestAnimationFrame(back);
      back();
    }));
    // The entry of the page shown, « Administration », here by Enter, leads back where one was before entering
    // it, whatever the tab opened since: the Réglages, the focus on their title, not on the account.
    await enterEntry('Administration');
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
    // The entry « Réglages », on the Réglages, with the mouse: back in the conversation, the cursor in its field.
    await (await entry('Réglages')).click();
    await backInConversation();

    // Reached directly (a link, a bookmark), a page leads back to the last conversation.
    await page.goto(`${origin}/reglages`);
    await arrivedOn('Réglages');
    await enterEntry('Réglages');
    await backInConversation('/');
    await page.goto(`${origin}${conversation}`);
    await log.getByText('Message original', { exact: true }).waitFor();
  }

  // On a phone the bar is a drawer behind « Navigation » (#348): the same rule for its commands, each of which
  // closes the drawer.
  await page.setViewportSize({ width: 390, height: 844 });
  const navigation = page.getByRole('button', { name: 'Navigation', exact: true });
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  const atRest = () => page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  const openDrawer = async (by = 'press') => {
    await hydrated(navigation);
    if (by === 'keyboard') await navigation.press('Enter'); else await navigation.click();
    await drawer.waitFor();
    await atRest();
  };
  const drawerGone = () => drawer.waitFor({ state: 'detached' });
  const plus = drawer.getByRole('button', { name: 'Nouvelle conversation', exact: true });
  const loupe = drawer.getByRole('button', { name: 'Rechercher', exact: true });
  const search = page.getByRole('searchbox', { name: 'Rechercher une conversation' });
  // « Navigation », its pictogram alone in a button of 44 px, is left of the brand, which stays readable.
  const [button, brand] = [await navigation.boundingBox(), await page.locator('.gaia-shell > .gaia-brand .gaia-brand-name').boundingBox()];
  assert.deepEqual([button.x, button.width, button.height, await navigation.innerText()], [8, 44, 44, '']);
  assert.ok(brand.x >= button.x + button.width && brand.width > 0, `marque à droite de « Navigation » : ${JSON.stringify({ button, brand })}`);
  // The drawer: the screen less 64 px, the brand at its head, the line of the account at its foot. The page is
  // pushed beside it, out of reach.
  await openDrawer();
  assert.deepEqual(await drawer.boundingBox(), { x: 0, y: 0, width: 326, height: 844 });
  assert.equal(await drawer.locator('.gaia-brand-name').innerText(), await page.locator('.gaia-shell > .gaia-brand .gaia-brand-name').innerText());
  const foot = await accountButton(page).boundingBox();
  assert.ok(foot.y + foot.height <= 844 && foot.y + foot.height >= 844 - 24, `ligne du compte au pied du tiroir : ${JSON.stringify(foot)}`);
  assert.equal(await page.locator('main').evaluate(main => main.getBoundingClientRect().x === 326 && main.closest('[inert]') !== null), true);
  // « Nouvelle conversation » closes it, the cursor in the message; pressed again, back where one was.
  await plus.click();
  await drawerGone();
  await newConversation.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Écrivez votre demande');
  await openDrawer();
  await plus.click();
  await drawerGone();
  await backInConversation();
  // Opened by the keyboard, the drawer gives the focus to « Rechercher », its first command, and the search does
  // not open: it takes a press. The drawer then closes, and the field of the page « Recherche » has the cursor.
  await openDrawer('keyboard');
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Rechercher');
  await page.waitForTimeout(300);
  assert.equal(address(), conversation);
  await page.keyboard.press('Enter');
  await drawerGone();
  await heading('Recherche').waitFor();
  assert.equal(await search.count(), 1);
  await page.waitForFunction(() => document.activeElement?.getAttribute('type') === 'search');
  await page.keyboard.press('Escape');
  await backInConversation();
  // A second press on « Rechercher » leads back too.
  await openDrawer();
  await loupe.click();
  await drawerGone();
  await heading('Recherche').waitFor();
  await openDrawer();
  await loupe.click();
  await drawerGone();
  await backInConversation();
  // A conversation chosen closes the drawer, the focus back on « Navigation ».
  await openDrawer();
  await drawer.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Message original', exact: true }).click();
  await drawerGone();
  await log.getByText('Message original', { exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Navigation');
  // The menu « … » of a conversation and its dialog of deletion open above the drawer, which stays; Escape
  // closes them one at a time, then the drawer.
  await openDrawer();
  await drawer.getByRole('button', { name: 'Actions sur Message original' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer', exact: true }).click();
  const deletion = page.getByRole('heading', { name: 'Supprimer cette conversation\u00a0?', exact: true });
  await deletion.waitFor();
  assert.equal(await drawer.count(), 1);
  await page.keyboard.press('Escape');
  await deletion.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(await drawer.count(), 1);
  await page.keyboard.press('Escape');
  await drawerGone();
  await stays(conversation, log.getByText('Message original', { exact: true }));
  // The line of the account is at the foot of the drawer; its menu opens above it, as wide as it, its entries
  // 44 px high. « Réglages » closes the drawer and opens its page.
  await openDrawer();
  const phoneMenu = await openAccountMenu(page);
  const [row, surface] = [await accountButton(page).boundingBox(), await page.locator('.gaia-account-menu').boundingBox()];
  assert.deepEqual([surface.x, surface.width], [row.x, row.width]);
  assert.ok(surface.y >= 0 && surface.y + surface.height <= row.y, `menu du compte au-dessus de sa ligne : ${JSON.stringify({ row, surface })}`);
  for (const item of await phoneMenu.getByRole('menuitem').all()) assert.equal((await item.boundingBox()).height, 44, await item.innerText());
  await phoneMenu.getByRole('menuitem', { name: 'Réglages', exact: true }).click();
  await heading('Réglages').waitFor();
  assert.equal(await drawer.count(), 0);
  // On the Réglages, the entry of the page shown leads back (#335), from the drawer as from the bar.
  await openDrawer();
  await (await entry('Réglages')).click();
  await backInConversation();
  assert.equal(await drawer.count(), 0);
  // Escape does one thing at a time: it closes the menu of the account first, the focus back on its line, then
  // the drawer, the focus back on « Navigation »; only the next one leaves the new conversation.
  await openDrawer();
  await plus.click();
  await drawerGone();
  await newConversation.waitFor();
  await openDrawer();
  const open = await openAccountMenu(page);
  await page.keyboard.press('Escape');
  await open.waitFor({ state: 'detached' });
  await focusOnAccount(page);
  await page.waitForTimeout(400);
  assert.equal(await drawer.count(), 1);
  assert.equal(address(), '/?new=1');
  await page.keyboard.press('Escape');
  await drawerGone();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Navigation');
  await stays('/?new=1', newConversation);
  await page.keyboard.press('Escape');
  await backInConversation();

  // A conversation deleted from its menu in the drawer: the drawer stays open and takes the focus, the line that
  // would have taken it back being gone. What is said (« Conversation supprimée. ») is still shown once the
  // drawer is closed: it does not leave with what the bar holds.
  assert.equal((await f.request('/api/chat/threads', { message: 'Seconde conversation', requestId: randomUUID() })).status, 202);
  await page.goto(`${origin}${conversation}`);
  await log.getByText('Message original', { exact: true }).waitFor();
  const said = page.getByRole('alertdialog');
  const confirm = title => page.getByRole('dialog', { name: title, exact: true }).getByRole('button', { name: 'Supprimer', exact: true });
  const focusInDrawer = () => page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'dialog' && document.activeElement.getAttribute('aria-label') === 'Navigation');
  await openDrawer();
  await drawer.getByRole('button', { name: 'Actions sur Seconde conversation' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer', exact: true }).click();
  await confirm('Supprimer cette conversation\u00a0?').click();
  await said.getByText('Conversation supprimée.', { exact: true }).waitFor();
  await deletion.waitFor({ state: 'detached' });
  await focusInDrawer();
  assert.equal(await drawer.count(), 1);
  assert.equal(await drawer.getByRole('button', { name: 'Actions sur Seconde conversation' }).count(), 0);
  await page.keyboard.press('Escape');
  await drawerGone();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Navigation');
  assert.equal(await said.getByText('Conversation supprimée.', { exact: true }).isVisible(), true);
  // The same for « Supprimer toutes les conversations », which answers no more once the history is empty. The
  // notification still shown is closed first: at the top of a phone it lies over « Navigation ».
  await said.hover();
  await said.getByRole('button', { name: 'Fermer la notification' }).click();
  await said.waitFor({ state: 'detached' });
  await openDrawer();
  await drawer.getByRole('button', { name: 'Supprimer toutes les conversations', exact: true }).click();
  await confirm('Supprimer toutes les conversations\u00a0?').click();
  await said.getByText('Conversations supprimées.', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Supprimer toutes les conversations\u00a0?', exact: true }).waitFor({ state: 'detached' });
  await focusInDrawer();
  assert.equal(await drawer.count(), 1);
  await page.keyboard.press('Escape');
  await drawerGone();
  assert.equal(await said.getByText('Conversations supprimées.', { exact: true }).isVisible(), true);
  await newConversation.waitFor();
});

// The menu of the account (#345): what it offers depends on who is signed in and on the espace; « Se déconnecter »
// waits in the menu left open, and what was asked outlives the menu.
test('web: the menu of the account offers the Administration to an administrateur d’entreprise only, and « Donner votre avis » only where the espace collects avis; signing out waits in the open menu, says a refusal even once the menu is closed, then leads to the sign-in screen', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const entriesOf = menu => menu.getByRole('menuitem').allInnerTexts();
  const entry = (menu, name) => menu.getByRole('menuitem', { name, exact: true });
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  // An administrateur d’entreprise, in an espace that does not collect avis d’utilisateur.
  const menu = await openAccountMenu(page);
  assert.deepEqual(await entriesOf(menu), ['Réglages', 'Administration', 'Se déconnecter']);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });

  // A membre, invited and signed in from a browser of their own: no « Administration ».
  const member = 'membre.variants@example.test';
  const invited = await f.request('/api/admin/invitations', { email: member, role: 'member', designer: false });
  assert.ok(invited.ok, await invited.clone().text());
  const token = new URLSearchParams(new URL((await invited.json()).invitationUrl).hash.slice(1)).get('token');
  const asMember = (path, body) => fetch(`http://127.0.0.1:${f.port}${path}`, { method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await asMember('/api/invitations/accept', { token, password })).status, 204);
  const session = await asMember('/api/auth/sign-in/email', { email: member, password });
  assert.equal(session.status, 200);
  const context = await page.context().browser().newContext();
  t.after(() => context.close());
  await context.addCookies(session.headers.getSetCookie().map(value => value.split(';')[0])
    .map(pair => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1), url: origin })));
  const memberPage = await context.newPage();
  memberPage.setDefaultTimeout(15_000);
  await memberPage.goto(origin);
  const memberMenu = await openAccountMenu(memberPage, member);
  await memberMenu.getByText(member, { exact: true }).waitFor();
  assert.deepEqual(await entriesOf(memberMenu), ['Réglages', 'Se déconnecter']);
  await context.close();

  // Signing out, while the espace does not answer: the menu stays open, its entry says « Déconnexion… » with the
  // ring in place of its pictogram, and a second press or Enter asks nothing more.
  const asked = [];
  const hold = async answer => {
    const release = Promise.withResolvers();
    await page.route('**/api/auth/sign-out', async route => {
      asked.push(route.request().method());
      await release.promise;
      await route.fulfill({ status: answer });
    }, { times: 1 });
    return release.resolve;
  };
  const refuse = await hold(503);
  const open = await openAccountMenu(page);
  await entry(open, 'Se déconnecter').click();
  const waiting = entry(open, 'Déconnexion…');
  await waiting.waitFor();
  assert.deepEqual(await entriesOf(open), ['Réglages', 'Administration', 'Déconnexion…']);
  assert.equal(await waiting.locator('svg').count(), 0);
  await waiting.click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await open.isVisible(), true);
  assert.deepEqual(asked, ['POST']);
  // Refused: the entry is « Se déconnecter » again in the menu still open, and the notification comes down.
  refuse();
  const refusal = page.getByRole('alertdialog');
  await refusal.getByText('Déconnexion non confirmée', { exact: true }).waitFor();
  await refusal.getByText('Réessayez dans un instant.', { exact: true }).waitFor();
  await entry(open, 'Se déconnecter').waitFor();
  assert.equal(await open.isVisible(), true);
  assert.equal(new URL(page.url()).pathname, '/');

  // Closing the menu while the espace answers cancels nothing: refused again, the notification comes down all the
  // same; the menu opened again offers « Se déconnecter ».
  const refuseAgain = await hold(503);
  await entry(open, 'Se déconnecter').click();
  await waiting.waitFor();
  await refusal.waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await open.waitFor({ state: 'detached' });
  await focusOnAccount(page);
  refuseAgain();
  await refusal.getByText('Déconnexion non confirmée', { exact: true }).waitFor();
  assert.deepEqual(asked, ['POST', 'POST']);

  // On a phone, from the drawer behind « Navigation » (#348): the drawer and the menu stay open while the espace
  // answers, and the refusal is said above the veil of the page, where it can be read. The notification still
  // shown is closed first: at the top of a phone it lies over « Navigation ».
  await refusal.hover();
  await refusal.getByRole('button', { name: 'Fermer la notification' }).click();
  await refusal.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  await drawer.waitFor();
  const refuseInDrawer = await hold(503);
  const inDrawer = await openAccountMenu(page);
  await entry(inDrawer, 'Se déconnecter').click();
  await entry(inDrawer, 'Déconnexion…').waitFor();
  await refusal.waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
  assert.equal(await inDrawer.isVisible(), true);
  assert.equal(await drawer.count(), 1);
  refuseInDrawer();
  await refusal.getByText('Déconnexion non confirmée', { exact: true }).waitFor();
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  assert.deepEqual(await refusal.evaluate(toast => {
    const { x, y, width, height } = toast.getBoundingClientRect();
    return [toast.contains(document.elementFromPoint(x + width / 2, y + height / 2)), toast.closest('[inert], [aria-hidden="true"]') === null];
  }), [true, true], 'notification au-dessus du voile, lue par un lecteur d’écran');
  await entry(inDrawer, 'Se déconnecter').waitFor();
  assert.equal(await drawer.count(), 1);
  assert.deepEqual(asked, ['POST', 'POST', 'POST']);

  // The espace confirms: the sign-in screen replaces the page.
  await entry(inDrawer, 'Se déconnecter').click();
  await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/connexion');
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
  // An entry of the menu of the account is 32 px high on a computer, 44 px on a phone (#345).
  assert.equal(await height(await accountEntry(page, 'Réglages')), 32, 'Entrée du menu du compte sur ordinateur');
  await page.keyboard.press('Escape');
  const { withTouchPage, assertTouchZones } = await import('../../../scripts/recette-touch-zone.mjs');
  await withTouchPage(page, `${origin}/?thread=${f.id}`, async (touch) => {
    touch.setDefaultTimeout(15_000);
    await touch.getByRole('log').getByText('Réponse fictive 1', { exact: true }).waitFor();
    await assertTouchZones([[touch.getByRole('button', { name: 'Copier', exact: true }), 32]]);
    // The bar is a drawer behind « Navigation », a button of 44 px (#348).
    const navigation = touch.getByRole('button', { name: 'Navigation', exact: true });
    await hydrated(navigation);
    await assertTouchZones([[navigation, 44]]);
    await navigation.tap();
    await touch.getByRole('dialog', { name: 'Navigation', exact: true }).waitFor();
    await touch.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
    const history = touch.getByRole('navigation', { name: 'Historique privé' });
    const touchTitle = history.getByRole('button', { name: 'Message original', exact: true });
    await touchTitle.waitFor();
    assert.equal(await height(rowOf(touchTitle)), 44, 'Ligne de l’historique au téléphone');
    await accountButton(touch).tap();
    assert.equal(await height(accountMenu(touch).getByRole('menuitem', { name: 'Réglages', exact: true })), 44, 'Entrée du menu du compte au téléphone');
    await touch.keyboard.press('Escape');
    await accountMenu(touch).waitFor({ state: 'detached' });
    await assertTouchZones([
      [history.getByRole('button', { name: 'Actions sur Message original' }), 32],
      [touch.getByRole('button', { name: /Nouvelle conversation/ }), 40],
    ]);
  });
});

// What the page asks of the espace at `matches` waits until the function this gives is called; with `method`,
// only what it asks that way. `asked()` tells how many times the page asked meanwhile.
async function hold(page, matches, method) {
  let release;
  let count = 0;
  const held = new Promise(resolve => { release = resolve; });
  const handler = async route => {
    if (method && route.request().method() !== method) return route.fallback();
    count += 1; await held; await route.continue().catch(() => {});
  };
  await page.route(matches, handler);
  return Object.assign(async () => { release(); await page.unroute(matches, handler); }, { asked: () => count });
}

const eventsOf = id => url => url.pathname === `/api/chat/threads/${id}/events`;
const anyEvents = url => /^\/api\/chat\/threads\/[^/]+\/events$/.test(url.pathname);
// The history, read (GET) or added to by a new conversation (POST).
const historyOf = url => url.pathname === '/api/chat/threads' && !url.search;
// The page has asked what is held: what it shows meanwhile is then on the page.
async function untilAsked(held) {
  for (let i = 0; i < 150 && !held.asked(); i++) await delay(100);
  assert.ok(held.asked(), 'la page n’a rien demandé');
}

// The grey lines of a skeleton inside `container`: how many are hidden from screen readers, how many move, how
// many have square ends, and for each its width in per cent of the width it has to fill and whether it stands
// against the right edge only.
const greyLines = container => container.evaluate(element => {
  const lines = [...element.querySelectorAll('.gaia-skeleton')];
  return {
    hidden: lines.filter(line => line.closest('[aria-hidden="true"]')).length,
    moving: lines.filter(line => line.getAnimations().length).length,
    square: lines.filter(line => !Number.parseFloat(getComputedStyle(line).borderTopLeftRadius)).length,
    lines: lines.map(line => {
      const parent = line.parentElement;
      const style = getComputedStyle(parent);
      const [left, right] = [parent.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft), parent.getBoundingClientRect().right - Number.parseFloat(style.paddingRight)];
      const box = line.getBoundingClientRect();
      return { percent: Math.round(box.width / (right - left) * 100), toTheRight: Math.abs(box.right - right) < 1 && box.left - left > 1 };
    }),
  };
});

// A conversation that opens (#367): its title at once, from the history already read, and grey lines in place of
// its messages until they arrive.
test('web: a conversation that opens shows its title and grey lines until its messages arrive; none for another variant, a conversation just created or a reading that failed', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const original = await f.complete('Message original');
  await f.complete('Message modifié', { editId: original.messages[0].id });
  const page = await signedInPage(t, f, { port, origin });
  const main = page.getByRole('main', { name: 'Chat privé' });
  // The log of the conversation: @gaia/ui keeps others, out of the page, for what it announces.
  const log = main.getByRole('log');
  const row = page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Message original', exact: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${origin}/?new=1`);
  await hydrated(row);

  let release = await hold(page, eventsOf(f.id));
  await row.click();
  await main.getByRole('heading', { name: 'Message original', level: 1 }).waitFor();
  await log.locator('.gaia-skeleton').first().waitFor();
  assert.equal(await log.getAttribute('aria-busy'), 'true', 'la zone des messages s’annonce occupée');
  const loading = await greyLines(log);
  // A bubble to the right, then five lines.
  assert.deepEqual(loading.lines.map(line => line.toTheRight), [true, false, false, false, false, false]);
  assert.deepEqual(loading.lines.slice(1).map(line => line.percent), [46, 96, 88, 93, 62]);
  assert.equal(loading.hidden, 6, 'les lignes grises sont cachées aux lecteurs d’écran');
  assert.equal(loading.square, 0, 'les lignes grises ont des bouts arrondis');
  assert.equal(loading.moving, 0, 'mouvement réduit : lignes immobiles');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal((await greyLines(log)).moving, 6);
  await release();
  await log.getByText('Réponse fictive 2', { exact: true }).waitFor();
  const noGreyLines = async () => {
    assert.equal(await log.locator('.gaia-skeleton').count(), 0, 'pas de lignes grises');
    assert.equal(await log.getAttribute('aria-busy'), null);
  };
  await noGreyLines();

  // Another variant keeps the messages in place while it is read.
  release = await hold(page, eventsOf(f.id));
  await page.getByRole('button', { name: 'Variante précédente', exact: true }).click();
  await untilAsked(release);
  assert.equal(await log.getByText('Message modifié', { exact: true }).isVisible(), true);
  await noGreyLines();
  await release();
  await log.getByText('Réponse fictive 1', { exact: true }).waitFor();

  // The first message of a new conversation creates it: nothing older is read.
  await page.getByRole('button', { name: /Nouvelle conversation/ }).click();
  await page.getByRole('heading', { name: 'Que voulez-vous faire\u00a0?' }).waitFor();
  release = await hold(page, anyEvents);
  const read = await hold(page, historyOf, 'GET');
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Première demande');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await untilAsked(release);
  await log.waitFor({ state: 'attached' });
  await noGreyLines();
  // The history does not know it yet: its title is « Conversation privée » until it is read again.
  await main.getByRole('heading', { name: 'Conversation privée', level: 1 }).waitFor();
  await read();
  await main.getByRole('heading', { name: 'Première demande', level: 1 }).waitFor();
  await release();
  await log.getByText('Réponse fictive 3', { exact: true }).waitFor();

  // Its reading failed: the status says so, without grey lines that would promise more.
  await page.route(eventsOf(f.id), route => route.fulfill({ status: 503 }));
  await row.click();
  await page.getByText('Connexion à la conversation interrompue.', { exact: true }).waitFor();
  await main.getByRole('heading', { name: 'Message original', level: 1 }).waitFor();
  await noGreyLines();
});

// The history that loads (#367): three grey lines in the bar, in place of « Conversations » and of its sentence,
// which only a history read and empty shows.
test('web: the history that loads shows three grey lines; « Vos conversations apparaîtront ici. » shows for an empty history only, and nothing when its reading failed', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const history = historyOf;
  const heading = page.getByRole('heading', { name: 'Conversations', exact: true });
  const sentence = page.getByText('Vos conversations apparaîtront ici.', { exact: true });
  // Three grey lines where the history shows, without its heading nor its sentence.
  const assertLoading = async bar => {
    await bar.locator('.gaia-skeleton').first().waitFor();
    const loading = await greyLines(bar);
    assert.deepEqual(loading.lines.map(line => line.percent), [72, 54, 83]);
    assert.equal(loading.hidden, 3, 'les lignes grises sont cachées aux lecteurs d’écran');
    assert.equal(loading.square, 0, 'les lignes grises ont des bouts arrondis');
    assert.deepEqual([await heading.count(), await sentence.count()], [0, 0]);
  };
  const bar = page.getByRole('complementary');

  // Not read yet, then read and empty.
  let release = await hold(page, history);
  await page.goto(`${origin}/?new=1`);
  await assertLoading(bar);
  // Off meanwhile, the field of the message and « Envoyer » are faded to 50 %, as every control that is off
  // (#373); « Envoyer » keeps its fill, the colour of the espace.
  const [field, send] = [page.getByRole('textbox', { name: 'Votre message' }), page.getByRole('button', { name: 'Envoyer', exact: true })];
  assert.deepEqual([await field.isDisabled(), await send.isDisabled()], [true, true]);
  for (const control of [field, send]) assert.equal(await control.evaluate(element => getComputedStyle(element).opacity), '0.5');
  assert.equal(await send.evaluate(element => {
    const probe = element.parentElement.appendChild(document.createElement('span'));
    probe.style.color = 'var(--accent)';
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(element).backgroundColor === accent && element.querySelector('svg') !== null;
  }), true, '« Envoyer » désactivé garde la couleur de l’espace et sa flèche');
  await release();
  await sentence.waitFor();
  assert.deepEqual([await heading.count(), await bar.locator('.gaia-skeleton').count()], [1, 0]);

  // Its reading failed: « Historique indisponible. » says so above the message, the bar says nothing.
  const refuse = route => route.fulfill({ status: 500 });
  await page.route(history, refuse);
  await page.reload();
  await page.getByText('Historique indisponible.', { exact: true }).waitFor();
  assert.deepEqual([await heading.count(), await sentence.count(), await bar.locator('.gaia-skeleton').count()], [0, 0, 0]);
  await page.unroute(history, refuse);

  // Not read yet, then read with a conversation; on a phone, in the drawer.
  await f.complete('Message original');
  const row = page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'Message original', exact: true });
  release = await hold(page, history);
  await page.goto(`${origin}/?new=1`);
  await assertLoading(bar);
  await release();
  await row.waitFor();
  assert.deepEqual([await sentence.count(), await bar.locator('.gaia-skeleton').count()], [0, 0]);
  await page.setViewportSize({ width: 390, height: 844 });
  release = await hold(page, history);
  await page.goto(`${origin}/?new=1`);
  const navigation = page.getByRole('button', { name: 'Navigation', exact: true });
  await hydrated(navigation);
  await navigation.click();
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  await assertLoading(drawer);
  await release();
  await row.waitFor();
  assert.equal(await drawer.locator('.gaia-skeleton').count(), 0);
});

// The keyboard is on what `locator` draws.
const hasFocus = locator => locator.evaluate(element => document.activeElement === element);
// A command answers again: what switched it off, an answer being written, is over.
const enabled = async button => button.page().waitForFunction(element => !element.disabled, await button.elementHandle());
// Where the conversation is scrolled to: how far from its end and from its top, and how far above its lower edge
// its last message ends.
const scrollOf = log => log.evaluate(element => {
  const last = [...element.querySelectorAll('article')].at(-1)?.getBoundingClientRect();
  return {
    fromEnd: Math.round(element.scrollHeight - element.clientHeight - element.scrollTop), fromTop: Math.round(element.scrollTop),
    under: last ? Math.round(element.getBoundingClientRect().bottom - last.bottom) : undefined,
  };
});
// Scrolled by the wheel of a mouse, once the conversation has come to rest.
async function wheel(log, by) {
  await log.hover();
  await log.page().mouse.wheel(0, by);
  let before = await scrollOf(log);
  for (let still = 0, i = 0; i < 50; i++) {
    await delay(100);
    const now = await scrollOf(log);
    still = now.fromTop === before.fromTop ? still + 1 : 0;
    if (still === 2) return now;
    before = now;
  }
  assert.fail('la conversation défile encore');
}
// A new conversation whose answer the recipe dictates, paragraph by paragraph: `write(from, to)` adds paragraphs
// and waits until the page shows the last one.
async function dictatedConversation(page, f, message = 'dicter') {
  const answers = page.getByRole('main', { name: 'Chat privé' }).getByRole('log').getByRole('article', { name: 'Gaia' });
  const field = page.getByRole('textbox', { name: 'Votre message' });
  await hydrated(field);
  // The answer to this message, not one before it: the recipe dictates once Gaia has started it.
  const answer = answers.nth(await answers.count());
  await field.fill(message);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await answer.getByText(/^Réponse fictive \d+$/).waitFor();
  return async (from, to) => {
    for (let n = from; n <= to; n++) f.dictate(`\n\nParagraphe ${n}`);
    await answer.getByText(`Paragraphe ${to}`, { exact: true }).waitFor();
  };
}

// The end of the conversation (#368): it fades on its last 32 px above the message, and the page follows the
// answer Gaia writes while one stays at its end.
test('web: the conversation fades above the message; the page follows the answer Gaia writes to its very end until one scrolls up, and again once back at the end; a command that takes the focus in the fade comes up above it', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin, permissions: ['clipboard-read', 'clipboard-write'] });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  await page.goto(`${origin}/?new=1`);
  const write = await dictatedConversation(page, f);

  // Followed to its very end: the last line stands above the 32 px where the conversation fades.
  await write(1, 40);
  const followed = async () => {
    const place = await scrollOf(log);
    assert.equal(place.fromEnd, 0, 'la page est à la fin de la conversation');
    assert.ok(place.under >= 32, `la dernière ligne finit ${place.under} px au-dessus de la zone de saisie, dans le fondu`);
  };
  await followed();
  assert.match(await log.evaluate(element => getComputedStyle(element).maskImage), /^linear-gradient\(.*calc\(100% - 32px\)/);

  // A scroll up, however small: the page stays where one is while Gaia writes on.
  const { fromTop } = await wheel(log, -20);
  assert.ok((await scrollOf(log)).fromEnd > 0);
  await write(41, 50);
  assert.equal((await scrollOf(log)).fromTop, fromTop, 'la page a bougé');

  // Back at the end by scrolling: the page follows again.
  assert.equal((await wheel(log, 100_000)).fromEnd, 0);
  await write(51, 55);
  await followed();

  // A pinch that zooms turns the wheel up without scrolling anything: the page still follows.
  await log.evaluate(element => element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true })));
  await write(56, 60);
  await followed();

  // The answer over, its last line and its commands stand above the fade.
  f.dictate();
  const regenerate = log.getByRole('button', { name: 'Régénérer', exact: true });
  await enabled(regenerate);
  await followed();

  // A command that Tab takes in the fade comes up above it, with its ring of focus (2 px, 2 px away). Pressed
  // with the mouse, it stays where the pointer is.
  const copy = log.getByRole('button', { name: 'Copier', exact: true });
  const under = () => copy.evaluate(element => Math.round(element.closest('[role="log"]').getBoundingClientRect().bottom - element.getBoundingClientRect().bottom));
  await log.evaluate(element => { element.scrollTop = element.scrollHeight - element.clientHeight - 30; });
  assert.ok(await under() > 0 && await under() < 32, 'la commande est entière, dans le fondu');
  const { fromTop: pressedAt } = await scrollOf(log);
  // Where it is: `click()` of the recipe would bring it into view first.
  const place = await copy.boundingBox();
  await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
  await copy.locator('use[href$="#coche"]').waitFor();
  assert.equal((await scrollOf(log)).fromTop, pressedAt, 'un appui de la souris a déplacé la conversation');
  await log.getByRole('button', { name: 'Modifier', exact: true }).evaluate(element => element.focus({ preventScroll: true }));
  await page.keyboard.press('Tab');
  assert.equal(await hasFocus(copy), true, 'Tab prend « Copier »');
  assert.ok(await under() >= 36, `« Copier » et son anneau finissent ${await under()} px au-dessus de la zone de saisie, dans le fondu`);
});

// « Revenir en bas » (#368): a round button above the message, once one has scrolled up in the conversation.
test('web: « Revenir en bas » shows once the end is more than 160 px away, 12 px above the message; a press leads to the end at once and gives the cursor to the message; Tab takes it between the conversation and the message', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const button = page.getByRole('button', { name: 'Revenir en bas', exact: true });
  const field = page.getByRole('textbox', { name: 'Votre message' });
  // Scrolled, as by a hand, to a distance from the end of the conversation.
  const scrollTo = fromEnd => log.evaluate((element, distance) => { element.scrollTop = element.scrollHeight - element.clientHeight - distance; }, fromEnd);
  const scrolledUp = async () => { await scrollTo(600); await button.waitFor(); };
  await page.goto(`${origin}/?new=1`);
  const write = await dictatedConversation(page, f);

  // A conversation that fits the screen, then one followed at its end: no button.
  assert.equal(await button.count(), 0);
  await write(1, 40);
  assert.equal(await button.count(), 0);
  // It is there past 160 px from the end, not before.
  await scrollTo(161);
  await button.waitFor();
  await scrollTo(160);
  await button.waitFor({ state: 'detached' });

  // Round, 36 px, in the middle, 12 px above the whole block of the message.
  const form = page.locator('form').filter({ has: field });
  const placed = async () => {
    const [box, block] = [await button.boundingBox(), await form.boundingBox()];
    assert.deepEqual([box.width, box.height], [36, 36]);
    assert.equal(box.y + box.height + 12, block.y, '12 px au-dessus du bloc de saisie');
    assert.ok(Math.abs(box.x + box.width / 2 - (block.x + block.width / 2)) <= 0.5, 'au milieu');
  };
  await scrolledUp();
  await placed();
  // Its name is its tooltip. The pointer has moved in the page first, as a hand moves a mouse.
  await page.mouse.move(1, 1);
  await button.hover();
  await page.getByRole('tooltip').filter({ hasText: 'Revenir en bas' }).waitFor();
  const { assertNoTouchZone } = await import('../../../scripts/recette-touch-zone.mjs');
  await assertNoTouchZone(button);

  // A press leads to the end at once, without a scroll that takes its time, and the cursor is in the message;
  // the page follows the answer again.
  await button.click();
  assert.equal((await scrollOf(log)).fromEnd, 0);
  assert.equal(await hasFocus(field), true, 'le curseur est dans la zone de saisie');
  await button.waitFor({ state: 'detached' });
  await write(41, 45);
  assert.equal((await scrollOf(log)).fromEnd, 0);

  // Tab takes it between the conversation and the message; Enter and Space press it.
  await scrolledUp();
  await log.getByRole('button', { name: 'Copier', exact: true }).last().evaluate(element => element.focus({ preventScroll: true }));
  await page.keyboard.press('Tab');
  assert.equal(await hasFocus(button), true, 'Tab prend « Revenir en bas » après la conversation');
  await page.keyboard.press('Tab');
  assert.equal(await hasFocus(field), true, 'Tab passe ensuite à la zone de saisie');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.equal((await scrollOf(log)).fromEnd, 0);
  assert.equal(await hasFocus(field), true);
  await scrolledUp();
  await button.focus();
  await page.keyboard.press('Space');
  assert.equal((await scrollOf(log)).fromEnd, 0);
  assert.equal(await hasFocus(field), true);

  // The state of the conversation is part of the block of the message: the button stands above it.
  await scrolledUp();
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await page.getByText('Génération arrêtée.', { exact: true }).waitFor();
  await placed();
});

// Where a conversation opens (#368): at its top once it is over, as before, with « Revenir en bas » at once if it
// is long; at its end while Gaia writes. A message sent from anywhere leads to the end.
test('web: a conversation that is over opens at its top, one where Gaia writes at its end; a message sent from higher up leads to the end; with a finger, « Revenir en bas » reaches 44 px and leaves the keyboard of the screen closed', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const button = page.getByRole('button', { name: 'Revenir en bas', exact: true });
  const over = () => enabled(log.getByRole('button', { name: 'Régénérer', exact: true }).last());
  await page.goto(`${origin}/?new=1`);
  const write = await dictatedConversation(page, f);
  await write(1, 40);
  f.dictate();
  await over();
  const conversation = `${origin}/?thread=${new URL(page.url()).searchParams.get('thread')}`;

  // While it is read, no button; over, it opens at its top, the button there at once.
  const release = await hold(page, anyEvents);
  await page.goto(conversation);
  await log.locator('.gaia-skeleton').first().waitFor();
  assert.equal(await button.count(), 0);
  await release();
  await log.getByText('Paragraphe 40', { exact: true }).waitFor();
  await button.waitFor();
  assert.equal((await scrollOf(log)).fromTop, 0);

  // With a finger: a zone of 44 px around its 36 px; a touch leads to the end, the cursor stays out of the message.
  const { withTouchPage, assertTouchZones } = await import('../../../scripts/recette-touch-zone.mjs');
  await withTouchPage(page, conversation, async touch => {
    touch.setDefaultTimeout(15_000);
    const [touchLog, touchButton] = [touch.getByRole('main', { name: 'Chat privé' }).getByRole('log'), touch.getByRole('button', { name: 'Revenir en bas', exact: true })];
    await hydrated(touchButton);
    await assertTouchZones([[touchButton, 36]]);
    await touchButton.tap();
    await touchButton.waitFor({ state: 'detached' });
    assert.equal((await scrollOf(touchLog)).fromEnd, 0);
    assert.equal(await touch.getByRole('textbox', { name: 'Votre message' }).evaluate(element => document.activeElement === element), false, 'au doigt, le curseur ne va pas dans la zone de saisie');
  });

  // A message sent from higher up, where one had scrolled back, leads to the end, where its answer is followed.
  await wheel(log, 400);
  assert.ok((await wheel(log, -200)).fromEnd > 160);
  const more = await dictatedConversation(page, f, 'dicter encore');
  await log.getByText('dicter encore', { exact: true }).waitFor();
  assert.equal((await scrollOf(log)).fromEnd, 0);
  await more(101, 110);
  assert.equal((await scrollOf(log)).fromEnd, 0);

  // Opened while Gaia writes: at its end, and followed.
  await page.goto(conversation);
  await log.getByText('Paragraphe 110', { exact: true }).waitFor();
  assert.equal((await scrollOf(log)).fromEnd, 0);
  await more(111, 115);
  assert.equal((await scrollOf(log)).fromEnd, 0);
  f.dictate();
  await over();
});

// What makes the answer again (#368): a modification sent and « Régénérer » lead to the end too, from wherever one
// is, and the new answer is followed.
test('web: a modification sent and « Régénérer », from above the end of the conversation, lead to its end, where the new answer is followed', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const over = () => enabled(log.getByRole('button', { name: 'Régénérer', exact: true }).last());
  // A long answer, then a short one: what replaces the short one is as high, and leaves the page where it was.
  await page.goto(`${origin}/?new=1`);
  const write = await dictatedConversation(page, f);
  await write(1, 40);
  f.dictate();
  await over();
  let more = await dictatedConversation(page, f, 'dicter encore');
  f.dictate();
  await over();
  const followedFrom = async first => {
    assert.equal((await scrollOf(log)).fromEnd, 0, 'la page est à la fin de la conversation');
    await more(first, first + 19);
    assert.equal((await scrollOf(log)).fromEnd, 0, 'la page suit la nouvelle réponse');
    f.dictate();
    await over();
  };

  // « Régénérer », pressed a little above the end.
  assert.ok((await wheel(log, -40)).fromEnd > 0);
  const answers = log.getByRole('article', { name: 'Gaia' });
  await log.getByRole('button', { name: 'Régénérer', exact: true }).last().click();
  await answers.last().getByText('Réponse fictive 3', { exact: true }).waitFor();
  more = async (from, to) => {
    for (let n = from; n <= to; n++) f.dictate(`\n\nParagraphe ${n}`);
    await answers.last().getByText(`Paragraphe ${to}`, { exact: true }).waitFor();
  };
  await followedFrom(101);

  // A modification of the last request, sent from higher up: its answer was short, as the one that replaces it.
  await dictatedConversation(page, f, 'dicter enfin');
  f.dictate();
  await over();
  assert.ok((await wheel(log, -120)).fromEnd > 0);
  await log.getByRole('button', { name: 'Modifier', exact: true }).last().click();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('dicter autrement');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await answers.last().getByText('Réponse fictive 5', { exact: true }).waitFor();
  await followedFrom(201);
});

// A conversation that is over opens at its top (#368), whatever the place the one before it was left at: in a
// window lower than the grey lines shown meanwhile, these would keep a part of that place.
test('web: in a low window, a conversation that is over opens at its top after another one left at its end', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  for (const message of ['dicter une première', 'dicter une seconde']) {
    await page.goto(`${origin}/?new=1`);
    const write = await dictatedConversation(page, f, message);
    await write(1, 40);
    f.dictate();
    await enabled(log.getByRole('button', { name: 'Régénérer', exact: true }));
  }
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal((await wheel(log, 100_000)).fromEnd, 0);
  await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: 'dicter une première', exact: true }).click();
  await log.getByText('dicter une première', { exact: true }).waitFor();
  assert.equal((await scrollOf(log)).fromTop, 0, 'la conversation s’ouvre en haut');
});

// The choice between the variants of a conversation (#369): « 1 / 2 » and its two commands.
const boxOf = async locator => locator.evaluate(element => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom, middle: (top + bottom) / 2 }; });

test('web: « 1 / 2 » follows « Régénérer » in the row of the last answer, 8 px after it, its commands as before; until the first word of a new answer it stays under the conversation, to the right', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const answer = log.getByRole('article', { name: 'Gaia' }).last();
  const choice = page.getByRole('navigation', { name: 'Variantes de conversation' });
  const [earlier, later] = ['Variante précédente', 'Variante suivante'].map(name => choice.getByRole('button', { name, exact: true }));
  const regenerate = answer.getByRole('button', { name: 'Régénérer', exact: true });
  const field = page.getByRole('textbox', { name: 'Votre message' });
  await page.goto(`${origin}/?new=1`);
  await hydrated(field);
  await field.fill('Bonjour');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await answer.getByText('Réponse fictive 1', { exact: true }).waitFor();
  await enabled(regenerate);
  assert.equal(await choice.count(), 0, 'une seule variante : pas de choix');

  // In the row of the answer, 8 px after « Régénérer », on its line; Tab takes it after « Régénérer ».
  const inTheRow = async () => {
    assert.equal(await choice.count(), 1);
    assert.equal(await answer.getByRole('navigation', { name: 'Variantes de conversation' }).count(), 1, 'le choix est dans la rangée de la dernière réponse');
    const [after, first, last, row] = await Promise.all([regenerate, earlier, later, answer].map(boxOf));
    assert.ok(Math.abs(first.left - after.right - 8) <= 0.5, `« Variante précédente » est à ${first.left - after.right} px de « Régénérer »`);
    assert.ok(Math.abs(first.middle - after.middle) <= 0.5 && Math.abs(last.middle - after.middle) <= 0.5, 'sur la ligne de « Régénérer »');
    assert.ok(last.right <= row.right + 0.5, 'rien ne dépasse de la réponse');
  };
  await regenerate.click();
  await answer.getByText('Réponse fictive 2', { exact: true }).waitFor();
  await choice.getByText('2 / 2', { exact: true }).waitFor();
  await enabled(earlier);
  await inTheRow();
  assert.equal(await later.isDisabled(), true);
  await regenerate.focus();
  await page.keyboard.press('Tab');
  assert.equal(await earlier.evaluate(button => document.activeElement === button), true, 'Tab va de « Régénérer » à « Variante précédente »');
  await page.keyboard.press('Enter');
  await choice.getByText('1 / 2', { exact: true }).waitFor();
  await answer.getByText('Réponse fictive 1', { exact: true }).waitFor();
  await enabled(later);
  assert.equal(await earlier.isDisabled(), true);
  await inTheRow();

  // On a phone, the same, nothing cut.
  await page.setViewportSize({ width: 390, height: 844 });
  await inTheRow();
  assert.ok((await boxOf(later)).right <= 390);
  await page.setViewportSize({ width: 1366, height: 768 });

  // A modification sent: until the first word of its answer, the last message is one's own, and the choice stays
  // where it was before, under the conversation, to the right, its commands waiting.
  await log.getByRole('button', { name: 'Modifier', exact: true }).click();
  await field.fill('muet');
  await page.getByRole('button', { name: 'Envoyer la modification' }).click();
  await choice.getByText('3 / 3', { exact: true }).waitFor();
  const mine = log.getByRole('article', { name: 'Vous' }).last();
  await mine.getByText('muet', { exact: true }).waitFor();
  assert.equal(await log.getByRole('article').getByRole('navigation').count(), 0, 'avant le premier mot, le choix n’est dans aucun message');
  const [under, alone] = await Promise.all([mine, choice].map(boxOf));
  assert.ok(alone.top >= under.bottom, 'sous le dernier message');
  assert.ok(Math.abs(alone.right - under.right) <= 0.5, 'à droite');
  assert.deepEqual([await earlier.isDisabled(), await later.isDisabled()], [true, true]);

  // From its first word, in the row of the answer.
  f.dictate('Premier mot');
  await answer.getByText('Premier mot', { exact: true }).waitFor();
  f.dictate();
  await enabled(earlier);
  await inTheRow();
  await choice.getByText('3 / 3', { exact: true }).waitFor();
});

// What a copy leaves (#369): the pictogram a command draws, and whether a text shows on the page (said to screen
// readers only, it is clipped to nothing).
const pictogramOf = async button => (await button.locator('use').getAttribute('href')).split('#')[1];
const seen = async locator => locator.evaluate(element => {
  const { width, height } = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return width > 1 && height > 1 && style.clipPath === 'none' && style.visibility === 'visible';
});
// From then on, the page cannot write to the clipboard.
const refuseClipboard = page => page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('refusé'); }; });

test('web: an answer or a block of code copied, « copier » draws a tick for two seconds, under the same name and with the focus; « Copié » is said, not shown; a copy that fails shows « Copie impossible. »', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin, permissions: ['clipboard-read', 'clipboard-write'] });
  const answer = page.getByRole('main', { name: 'Chat privé' }).getByRole('log').getByRole('article', { name: 'Gaia' }).last();
  const field = page.getByRole('textbox', { name: 'Votre message' });
  await page.goto(`${origin}/?new=1`);
  await hydrated(field);
  await field.fill('muet');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByText('Gaia réfléchit…').waitFor();
  f.dictate('Voici le code :\n\n```js\nconst a = 1;\n```\n');
  f.dictate();
  const whole = answer.getByRole('button', { name: 'Copier', exact: true });
  const code = answer.getByRole('button', { name: 'Copier le code', exact: true });
  await code.waitFor();
  await enabled(answer.getByRole('button', { name: 'Régénérer', exact: true }));

  // The tooltip of « Copier » shows 0,3 s after the mouse is on it (#372): well before the 1,5 s it used to
  // wait. The pointer has moved in the page first, as a hand moves a mouse.
  await page.mouse.move(1, 1);
  await whole.hover();
  await page.getByRole('tooltip').filter({ hasText: 'Copier' }).waitFor({ timeout: 1_000 });
  await page.mouse.move(1, 1);
  await page.getByRole('tooltip').waitFor({ state: 'detached' });

  for (const [button, copies] of [[whole, 'Voici le code :\n\nconst a = 1;'], [code, 'const a = 1;']]) {
    // Its status is there before the copy, and says nothing.
    const said = answer.getByRole('status').filter({ hasText: 'Copié' });
    assert.equal(await said.count(), 0);
    assert.equal(await pictogramOf(button), 'copier');
    const statuses = await answer.getByRole('status').count();
    await button.click();
    await said.waitFor({ state: 'attached' });
    const at = Date.now();
    assert.equal(await pictogramOf(button), 'coche');
    assert.equal(await seen(said), false, '« Copié » ne s’affiche plus');
    assert.equal(await answer.getByRole('status').count(), statuses, 'l’annonce se fait dans un statut déjà là');
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).trim(), copies);
    assert.equal(await button.evaluate(element => document.activeElement === element), true, 'le bouton garde le focus');
    // Two seconds, then « copier » again, and nothing said.
    await said.waitFor({ state: 'detached' });
    const lasted = Date.now() - at;
    assert.ok(lasted >= 1_500 && lasted <= 4_000, `la coche est restée ${lasted} ms`);
    assert.equal(await pictogramOf(button), 'copier');
    assert.equal(await button.evaluate(element => document.activeElement === element), true);
  }

  // A copy that fails: said in so many words, and no tick.
  const failed = page.getByText('Copie impossible.', { exact: true });
  for (const button of [whole, code]) {
    await page.reload();
    await hydrated(button);
    await refuseClipboard(page);
    assert.equal(await failed.count(), 0);
    await button.click();
    await failed.waitFor();
    assert.equal(await seen(failed), true);
    assert.equal(await pictogramOf(button), 'copier');
    assert.equal(await answer.getByRole('status').filter({ hasText: 'Copié' }).count(), 0);
  }
});

// The message one modifies (#369): sending it makes what follows again, in another variant of the conversation.
test('web: the message one modifies is ringed in the primary colour, those after it fade to half, still selectable and their commands at work; « Annuler la modification » puts all back at once', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin, permissions: ['clipboard-read', 'clipboard-write'] });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const field = page.getByRole('textbox', { name: 'Votre message' });
  const [mine, answers] = ['Vous', 'Gaia'].map(name => log.getByRole('article', { name }));
  await page.goto(`${origin}/?new=1`);
  await hydrated(field);
  for (const [n, message] of ['Premier message', 'Deuxième message'].entries()) {
    await field.fill(message);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await answers.nth(n).getByText(`Réponse fictive ${n + 1}`, { exact: true }).waitFor();
    await enabled(answers.nth(n).getByRole('button', { name: 'Régénérer', exact: true }));
  }
  // How faded each message is drawn, in the order of the conversation, and the ring around each of one's own.
  const faded = () => log.getByRole('article').evaluateAll(messages => messages.map(message => {
    let opacity = 1;
    for (let node = message; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  }));
  const rings = () => mine.evaluateAll(messages => messages.map(message => {
    const bubble = [...message.querySelectorAll('*')].find(part => getComputedStyle(part).outlineStyle !== 'none');
    if (!bubble) return null;
    const { outlineStyle, outlineWidth, outlineOffset, outlineColor } = getComputedStyle(bubble);
    return { text: bubble.textContent, ring: `${outlineStyle} ${outlineWidth} ${outlineOffset}`, colour: outlineColor };
  }));
  const primary = await page.getByRole('button', { name: 'Envoyer' }).evaluate(button => getComputedStyle(button).backgroundColor);
  assert.deepEqual(await faded(), [1, 1, 1, 1]);
  assert.deepEqual(await rings(), [null, null]);

  // The first message modified: ringed, and all that follows fades.
  await mine.first().getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByText('Modification d’un message').waitFor();
  assert.deepEqual(await rings(), [{ text: 'Premier message', ring: 'solid 2px 2px', colour: primary }, null]);
  assert.deepEqual(await faded(), [1, 0.5, 0.5, 0.5]);
  // Faded, a message is selected as before, and its commands answer.
  await answers.first().getByText('Réponse fictive 1', { exact: true }).click({ clickCount: 3 });
  assert.match(await page.evaluate(() => getSelection().toString()), /Réponse fictive 1/);
  const copy = answers.first().getByRole('button', { name: 'Copier', exact: true });
  await copy.click();
  await copy.locator('use[href$="#coche"]').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Réponse fictive 1');
  // Pressed with a mouse, it stays faded. With the focus of the keyboard in it, a message shows in full, for the
  // ring of the focus to be seen; it fades again once the focus has left it.
  assert.deepEqual(await faded(), [1, 0.5, 0.5, 0.5]);
  await page.keyboard.press('Tab');
  assert.equal(await answers.first().getByRole('button', { name: 'Régénérer', exact: true }).evaluate(button => button.matches(':focus-visible')), true);
  assert.deepEqual(await faded(), [1, 1, 0.5, 0.5]);
  await page.keyboard.press('Tab');
  assert.equal(await mine.nth(1).getByRole('button', { name: 'Modifier', exact: true }).evaluate(button => button.matches(':focus-visible')), true);
  assert.deepEqual(await faded(), [1, 0.5, 1, 0.5]);
  // In forced colours, the ring is a contour still.
  await page.emulateMedia({ forcedColors: 'active' });
  assert.equal((await rings())[0]?.ring, 'solid 2px 2px');
  await page.emulateMedia({ forcedColors: 'none' });

  // « Annuler la modification »: all back, at once.
  await page.getByRole('button', { name: 'Annuler la modification', exact: true }).click();
  assert.deepEqual(await faded(), [1, 1, 1, 1]);
  assert.deepEqual(await rings(), [null, null]);

  // The second message modified: what comes before it stays as it is.
  await mine.nth(1).getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByText('Modification d’un message').waitFor();
  assert.deepEqual(await rings(), [null, { text: 'Deuxième message', ring: 'solid 2px 2px', colour: primary }]);
  assert.deepEqual(await faded(), [1, 1, 1, 0.5]);
});

// The message on a touch screen (#370): the key Enter of a screen keyboard goes to the line, as it does in a
// messaging app, and the button alone sends. A tablet with a keyboard follows the same rule.
test('web: on a touch screen, Enter goes to the line and the button alone sends the message with its lines, « Envoyer » and « Arrêter » reach 44 px; with a mouse, Enter sends, Shift+Enter goes to the line and no zone surrounds them', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const { withTouchPage, assertTouchZones, assertNoTouchZone } = await import('../../../scripts/recette-touch-zone.mjs');
  const parts = shown => ({
    field: shown.getByRole('textbox', { name: 'Votre message' }),
    send: shown.getByRole('button', { name: 'Envoyer', exact: true }),
    stop: shown.getByRole('button', { name: 'Arrêter', exact: true }),
    mine: shown.getByRole('main', { name: 'Chat privé' }).getByRole('log').getByRole('article', { name: 'Vous' }),
  });

  await withTouchPage(page, `${origin}/?new=1`, async touch => {
    touch.setDefaultTimeout(15_000);
    const { field, send, stop, mine } = parts(touch);
    await hydrated(field);
    await field.tap();
    await touch.keyboard.type('dicter');
    await touch.keyboard.press('Enter');
    await touch.keyboard.type('la suite');
    assert.equal(await field.inputValue(), 'dicter\nla suite', 'Entrée va à la ligne');
    await touch.keyboard.press('Shift+Enter');
    await touch.keyboard.type('et la fin');
    assert.equal(await field.inputValue(), 'dicter\nla suite\net la fin');
    assert.equal(await touch.getByRole('article').count(), 0, 'Entrée n’envoie rien');
    await assertTouchZones([[send, 36]]);
    await send.tap();
    await mine.waitFor();
    assert.equal(await mine.getByText(/dicter/).evaluate(text => text.textContent), 'dicter\nla suite\net la fin', 'le bouton envoie le message avec ses lignes');
    // While Gaia writes, « Arrêter » takes the place of « Envoyer », with the same zone.
    await stop.waitFor();
    await assertTouchZones([[stop, 36]]);
    f.dictate();
    await send.waitFor();
  });

  // With a mouse, as before.
  const { field, send, stop, mine } = parts(page);
  await page.goto(`${origin}/?new=1`);
  await hydrated(field);
  await field.click();
  await page.keyboard.type('dicter');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('la suite');
  assert.equal(await field.inputValue(), 'dicter\nla suite');
  assert.equal(await page.getByRole('article').count(), 0);
  await assertNoTouchZone(send);
  await page.keyboard.press('Enter');
  await mine.waitFor();
  assert.equal(await mine.getByText(/dicter/).evaluate(text => text.textContent), 'dicter\nla suite');
  assert.equal(await field.inputValue(), '');
  await stop.waitFor();
  await assertNoTouchZone(stop);
  f.dictate();
  await send.waitFor();
});

// The grounds of the hover (#370): on a touch screen, a touch leaves the element « hovered » until the next one,
// and its ground would stay as if it were chosen. They show only where the hover exists.
test('web: under the pointer, a command with a pictogram, that of a block of code, a row of the history, an idea and a result of the search take their ground with a mouse, never on a touch screen', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const { withTouchPage } = await import('../../../scripts/recette-touch-zone.mjs');
  // Two conversations: the row of the one that is not shown has no ground of its own. The one shown has a block
  // of code in its answer.
  const field = page.getByRole('textbox', { name: 'Votre message' });
  for (const message of ['Premier sujet', 'Second sujet, muet']) {
    await page.goto(`${origin}/?new=1`);
    await hydrated(field);
    await field.fill(message);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    if (message.includes('muet')) {
      await page.getByText('Gaia réfléchit…').waitFor();
      f.dictate('Voici le code :\n\n```js\nconst a = 1;\n```\n');
      f.dictate();
    }
    await enabled(page.getByRole('article', { name: 'Gaia' }).getByRole('button', { name: 'Régénérer', exact: true }));
    await page.getByRole('navigation', { name: 'Historique privé' }).getByRole('button', { name: message, exact: true }).waitFor();
  }
  const conversation = page.url();

  // Whether the ground of what `locator` draws changes once the pointer is over it.
  const groundOf = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor);
  const takesGround = async locator => {
    const shown = locator.page();
    await shown.mouse.move(1, 1);
    const before = await groundOf(locator);
    await locator.hover();
    assert.equal(await locator.evaluate(element => element.matches(':hover')), true);
    await shown.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
    return await groundOf(locator) !== before;
  };
  // What takes a ground, in the order of the title: `open` shows each on the page given.
  const grounds = async (shown, { drawer }) => {
    const found = [];
    const history = shown.getByRole('navigation', { name: 'Historique privé' });
    await shown.goto(conversation);
    const copy = shown.getByRole('article', { name: 'Gaia' }).getByRole('button', { name: 'Copier', exact: true });
    await hydrated(copy);
    found.push(await takesGround(copy));
    found.push(await takesGround(shown.getByRole('article', { name: 'Gaia' }).getByRole('button', { name: 'Copier le code', exact: true })));
    if (drawer) {
      await shown.getByRole('button', { name: 'Navigation', exact: true }).tap();
      await shown.getByRole('dialog', { name: 'Navigation', exact: true }).waitFor();
      await shown.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
    }
    const row = history.getByRole('button', { name: 'Premier sujet', exact: true }).locator('xpath=..');
    await row.waitFor();
    found.push(await takesGround(row));
    await shown.goto(`${origin}/?new=1`);
    const idea = shown.getByRole('button', { name: 'Résumer un texte', exact: true });
    await hydrated(idea);
    found.push(await takesGround(idea));
    await shown.goto(`${origin}/?search=1`);
    // The field of the sidebar on a laptop, that of the page on a phone.
    await shown.getByRole('heading', { name: 'Recherche', level: 1 }).waitFor();
    const search = shown.getByRole('searchbox', { name: 'Rechercher une conversation' }).filter({ visible: true });
    await hydrated(search);
    await search.fill('Premier');
    const result = shown.getByRole('main', { name: 'Chat privé' }).getByRole('button', { name: /Premier sujet/ });
    await result.waitFor();
    found.push(await takesGround(result));
    return found;
  };

  assert.deepEqual(await grounds(page, { drawer: false }), [true, true, true, true, true], 'avec une souris');
  await withTouchPage(page, conversation, async touch => {
    touch.setDefaultTimeout(15_000);
    assert.equal(await touch.evaluate(() => matchMedia('(hover: none)').matches), true, 'écran sans survol attendu');
    assert.deepEqual(await grounds(touch, { drawer: true }), [false, false, false, false, false], 'sur un écran tactile');
  });
});

// The end of an answer, for who does not see it (#370): the messages are silent while Gaia writes, word after
// word; a status outside them says once that the answer is over.
test('web: « Réponse terminée. » is said once, never shown, when an answer one saw being written ends as it should; never for a conversation that opens over, an answer stopped or one that failed', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const { port, origin } = await freeOrigin();
  const f = await fixture(t, { origin });
  const page = await signedInPage(t, f, { port, origin });
  const log = page.getByRole('main', { name: 'Chat privé' }).getByRole('log');
  const field = page.getByRole('textbox', { name: 'Votre message' });
  const said = page.getByText('Réponse terminée.', { exact: true });
  // How many times a status said it since the page was read, and how many statuses stand outside the messages.
  const listen = () => page.evaluate(() => {
    window.saidTimes = 0;
    let saying = false;
    new MutationObserver(() => {
      const now = [...document.querySelectorAll('[role="status"]')].some(status => status.textContent === 'Réponse terminée.');
      if (now && !saying) window.saidTimes += 1;
      saying = now;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const saidTimes = async () => { await page.waitForTimeout(500); return page.evaluate(() => window.saidTimes); };
  const places = () => page.getByRole('status').evaluateAll(statuses => statuses.filter(status => !status.closest('[role="log"]')).length);
  const send = async message => {
    await hydrated(field);
    await field.fill(message);
    await page.getByRole('button', { name: 'Envoyer' }).click();
  };

  // An answer one sees being written: nothing is said until it ends, then once, by a status that was there.
  await page.goto(`${origin}/?new=1`);
  await listen();
  const write = await dictatedConversation(page, f);
  await write(1, 2);
  const before = await places();
  assert.equal(await said.count(), 0);
  f.dictate();
  await said.waitFor({ state: 'attached' });
  assert.equal(await said.count(), 1);
  assert.equal(await seen(said), false, '« Réponse terminée. » n’est jamais affiché');
  assert.equal(await page.getByRole('status').filter({ hasText: 'Réponse terminée.' }).count(), 1);
  assert.equal(await log.getByText('Réponse terminée.').count(), 0, 'l’annonce vit hors de la zone des messages');
  assert.equal(await log.getAttribute('aria-live'), 'off');
  assert.equal(await places(), before, 'le statut était là avant l’annonce');
  assert.equal(await saidTimes(), 1);

  // The next answer: silent while it is written, said again at its end.
  const more = await dictatedConversation(page, f, 'dicter encore');
  await more(3, 4);
  assert.equal(await said.count(), 0);
  f.dictate();
  await said.waitFor({ state: 'attached' });
  assert.equal(await saidTimes(), 2);

  // The conversation opened over: nothing is said.
  await page.reload();
  await log.getByText('Paragraphe 4', { exact: true }).waitFor();
  await listen();
  assert.equal(await saidTimes(), 0);
  assert.equal(await said.count(), 0);

  // An answer stopped has its own message, « Génération arrêtée. ».
  await send('interrompre');
  await log.getByText(/^Réponse fictive \d$/).last().waitFor();
  await page.getByRole('button', { name: 'Arrêter', exact: true }).click();
  await page.getByText('Génération arrêtée.').waitFor();
  assert.equal(await saidTimes(), 0);

  // An answer that failed too, « La génération a échoué. ».
  await page.goto(`${origin}/?new=1`);
  await listen();
  await send('erreur-technique');
  await page.getByText('La génération a échoué.').waitFor();
  assert.equal(await saidTimes(), 0);
  assert.equal(await said.count(), 0);
});
