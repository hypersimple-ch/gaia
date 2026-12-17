// The private chat of the demonstration preview (pnpm preview:demo), on a small static page in Chromium, as the
// browser answers it from the made-up answers of the rendered design check: no backend, no Docker.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { answerRequests } from '../../scripts/check-design/answers.mjs';
import * as chat from '../../scripts/check-design/chat.mjs';
import { demoChat } from '../../scripts/preview-fixtures/demo-chat.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';

let browser;
before(async () => { browser = await launchPreviewBrowser(); });
after(() => browser?.close());

// Gaia's answer in the conversation of the design check: the one the preview writes to every message.
const robotAnswer = chat.conversation.messages.find((message) => message.role === 'assistant');

// A page of a fictitious espace whose chat the preview answers, Gaia writing fast.
async function demoPage(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Chat</p>' }));
  await answerRequests(page, demoChat({ thinking: 50, word: 1 }), {});
  await page.goto('https://espace.invalid/');
  return page;
}

// Calls an interface of the chat from the page: its status and its JSON, if any.
const call = (page, method, path, body) => page.evaluate(async ({ method, path, body }) => {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return [response.status, await response.json().catch(() => null)];
}, { method, path, body });

// The events a conversation's stream gives, as the chat reads them, until a snapshot says it is no longer
// running; `whileRunning` is called once, in the page, after the first words of the answer.
const read = (page, id, whileRunning, after = 3) => page.evaluate(({ id, whileRunning, after }) => new Promise((resolve) => {
  const events = [];
  const source = new EventSource(`/api/chat/threads/${id}/events`);
  for (const type of ['snapshot', 'delta']) {
    source.addEventListener(type, (event) => {
      const data = JSON.parse(event.data);
      events.push([type, data]);
      if (events.length === after && whileRunning) void fetch(whileRunning, { method: 'POST' });
      if (type === 'snapshot' && data.status !== 'running') { source.close(); resolve(events); }
    });
  }
}), { id, whileRunning, after });

const threads = async (page) => (await call(page, 'GET', '/api/chat/threads'))[1];

test('a message sent in a conversation is answered live: Gaia thinks, then writes the answer of the design check word by word', async (t) => {
  const page = await demoPage(t);
  const [opened] = await read(page, chat.conversationId);
  assert.deepEqual(opened, ['snapshot', chat.conversation]);

  assert.deepEqual(await call(page, 'POST', `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/messages`,
    { message: 'Peux-tu détailler le troisième point ?', requestId: 'r1', variantId: chat.conversationId, model: 'modele-analyse' }), [202, { status: 'running' }]);
  const events = await read(page, chat.conversationId);
  const [first, added, ...rest] = events;
  assert.equal(first[0], 'snapshot');
  assert.equal(first[1].status, 'running');
  assert.deepEqual(first[1].messages.slice(0, -1), chat.conversation.messages);
  assert.equal(first[1].messages.at(-1).role, 'user');
  assert.equal(first[1].messages.at(-1).text, 'Peux-tu détailler le troisième point ?');
  // Gaia thinks before its first word: the answer starts empty.
  assert.deepEqual(added, ['delta', { type: 'message_added', message: { id: added[1].message.id, role: 'assistant', text: '' } }]);
  const deltas = rest.slice(0, -1);
  assert.ok(deltas.length > 10, 'the answer comes in several pieces');
  assert.ok(deltas.every(([type, delta]) => type === 'delta' && delta.type === 'text_delta' && delta.messageId === added[1].message.id));
  assert.equal(deltas.map(([, delta]) => delta.delta).join(''), robotAnswer.text);
  const [type, last] = rest.at(-1);
  assert.equal(type, 'snapshot');
  assert.equal(last.status, 'complete');
  // Under the answer, the model chosen in the catalogue.
  assert.deepEqual(last.messages.at(-1), { id: added[1].message.id, role: 'assistant', text: robotAnswer.text,
    model: { ...robotAnswer.model, id: 'modele-analyse', name: 'Gaia Analyse' } });
  assert.equal(last.messages.length, chat.conversation.messages.length + 2);

  // Opened again, the conversation keeps the exchange, finished.
  assert.deepEqual(await read(page, chat.conversationId), [['snapshot', last]]);
});

test('a new conversation takes the start of its first message as its title, comes first in the history, and is answered', async (t) => {
  const page = await demoPage(t);
  const message = `  Prépare   un courrier de relance pour les clients dont la facture de novembre reste impayée depuis trente jours.`;
  const [status, created] = await call(page, 'POST', '/api/chat/threads', { message, requestId: 'r2', model: 'modele-redaction' });
  assert.deepEqual([status, created.status], [202, 'running']);
  const title = 'Prépare un courrier de relance pour les clients dont la facture de novem';
  const history = await threads(page);
  assert.deepEqual(history[0], { id: created.id, title, updatedAt: history[0].updatedAt });
  assert.deepEqual(history.slice(1).map(({ id }) => id), chat.threads().map(({ id }) => id));
  const events = await read(page, created.id);
  assert.deepEqual(events[0][1].messages.map(({ role }) => role), ['user']);
  assert.equal(events[0][1].title, title);
  assert.equal(events.at(-1)[1].status, 'complete');
  assert.equal(events.at(-1)[1].messages.at(-1).text, robotAnswer.text);
});

test('« Arrêter » stops Gaia: the answer begun is kept with its model, the conversation stopped', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Chat</p>' }));
  await answerRequests(page, demoChat({ thinking: 50, word: 20 }), {});
  await page.goto('https://espace.invalid/');
  await call(page, 'POST', `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/messages`,
    { message: 'Et le quatrième ?', requestId: 'r3', variantId: chat.conversationId });
  const events = await read(page, chat.conversationId, `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/abort`);
  const [, stopped] = events.at(-1);
  assert.equal(stopped.status, 'stopped');
  const answer = stopped.messages.at(-1);
  assert.equal(answer.role, 'assistant');
  assert.ok(answer.text.length < robotAnswer.text.length && robotAnswer.text.startsWith(answer.text));
  assert.deepEqual(answer.model, robotAnswer.model);
});

test('« Arrêter » while Gaia thinks stops it at once, before its first word', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Chat</p>' }));
  await answerRequests(page, demoChat({ thinking: 60_000, word: 1 }), {});
  await page.goto('https://espace.invalid/');
  await call(page, 'POST', `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/messages`,
    { message: 'Une autre question ?', requestId: 'r5', variantId: chat.conversationId });
  const events = await read(page, chat.conversationId, `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/abort`, 1);
  assert.deepEqual(events.map(([type, data]) => [type, data.status]), [['snapshot', 'running'], ['snapshot', 'stopped']]);
  assert.deepEqual(events.at(-1)[1].messages.at(-1).text, 'Une autre question ?');
});

test('a conversation left while Gaia writes keeps its answer whole, and is not answered twice', async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('https://espace.invalid/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Chat</p>' }));
  await answerRequests(page, demoChat({ thinking: 50, word: 20 }), {});
  await page.goto('https://espace.invalid/');
  await call(page, 'POST', `/api/agent-controller/gaia-chat/sessions/${chat.conversationId}/messages`,
    { message: 'Et le cinquième ?', requestId: 'r4', variantId: chat.conversationId });
  // As the chat closes the stream of a conversation it leaves for another, once Gaia has begun to write.
  await page.evaluate((id) => new Promise((resolve) => {
    const source = new EventSource(`/api/chat/threads/${id}/events`);
    let count = 0;
    source.addEventListener('delta', () => { count += 1; if (count === 2) { source.close(); resolve(); } });
  }), chat.conversationId);
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  const [[type, opened], ...more] = await read(page, chat.conversationId);
  assert.deepEqual([type, more], ['snapshot', []]);
  assert.equal(opened.status, 'complete');
  assert.deepEqual(opened.messages.slice(-2).map(({ role, text }) => [role, text]), [['user', 'Et le cinquième ?'], ['assistant', robotAnswer.text]]);
});

test('the history is searched, renamed and emptied of a conversation, as the espace would', async (t) => {
  const page = await demoPage(t);
  const [, found] = await call(page, 'GET', `/api/chat/threads?q=${chat.searchQuery}`);
  assert.deepEqual(found, chat.searchResults().map(({ updatedAt, ...result }) => ({ ...result, updatedAt: found[0].updatedAt })));
  assert.deepEqual((await call(page, 'GET', '/api/chat/threads?q=courrier'))[1].map(({ title }) => title), ['Traduction d’un courrier client']);
  assert.deepEqual((await call(page, 'GET', '/api/chat/threads?q=introuvable'))[1], []);

  const [second] = chat.threads().slice(1);
  assert.deepEqual(await call(page, 'PATCH', `/api/chat/threads/${second.id}`, { title: 'Courrier traduit' }), [204, null]);
  assert.equal((await threads(page)).find(({ id }) => id === second.id).title, 'Courrier traduit');
  assert.deepEqual(await call(page, 'DELETE', `/api/chat/threads/${second.id}`), [204, null]);
  assert.deepEqual((await threads(page)).map(({ id }) => id), chat.threads().filter(({ id }) => id !== second.id).map(({ id }) => id));
  // Another conversation of the history opens with the exchange of the design check, under its own title.
  const [third] = chat.threads().slice(2);
  const [[, opened]] = await read(page, third.id);
  assert.deepEqual([opened.id, opened.title, opened.status, opened.messages], [third.id, third.title, 'complete', chat.conversation.messages]);
});
