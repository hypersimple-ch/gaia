// The private chat of the demonstration preview (pnpm preview:demo), answered in the browser as the rendered
// design check answers it (answers.mjs), from its made-up answers (check-design/chat.mjs), which stay there
// alone: the history, the catalogue and the conversation the design check shows. Here, they answer the
// gestures of someone trying the chat: a message sent, in a conversation or in a new one, is answered live,
// Gaia thinking a moment, then writing the answer of the design check word by word; « Arrêter » stops it; a
// conversation is renamed, deleted, searched. What changes lives in this browser only, for as long as the
// preview runs: nothing reaches the espace.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { answered, streamed } from '../check-design/answers.mjs';
import * as chat from '../check-design/chat.mjs';

// Gaia's answer in the conversation of the design check: the one written to every message.
const robotAnswer = chat.conversation.messages.find((message) => message.role === 'assistant');

// The title the espace gives a new conversation: the start of its first message (apps/backend/src/chat.ts).
const titleOf = (message) => message.trim().replace(/\s+/g, ' ').slice(0, 72);

// The model that answers, as the conversation shows it under the answer: that of the design check, named after
// the model chosen in the catalogue.
function answerModel(chosen) {
  const model = chat.catalogue.models.find(({ id }) => id === chosen);
  return model ? { ...robotAnswer.model, id: model.id, name: model.name } : robotAnswer.model;
}

// The words of the answer, each with the spaces after it, as Gaia writes them.
const words = (text) => text.split(/(?<=\s)(?=\S)/);

// The answers of the chat, for one preview: `thinking` is how long Gaia thinks before its first word, `word`
// how long it takes to write each word, in milliseconds.
export function demoChat({ now = Date.now(), thinking = 1500, word = 45 } = {}) {
  const threads = chat.threads(now).map((thread) => ({ ...thread }));
  // Each conversation of the history opens with the exchange of the design check, under its own title.
  const conversations = new Map(threads.map(({ id, title }) => [id, id === chat.conversationId
    ? structuredClone(chat.conversation)
    : { ...structuredClone(chat.conversation), id, title, variantId: id, variants: [{ id, title }] }]));
  // The answers Gaia is to write, or is writing, by conversation.
  const runs = new Map();
  const history = () => threads.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // A message sent in a conversation: the question, or the change of one (`editId`), or a new answer to the
  // same question (`regenerateId`). Gaia answers it once the conversation's stream opens.
  function send(id, { message = '', editId, regenerateId, model } = {}) {
    const conversation = conversations.get(id);
    // A conversation deleted meanwhile: its stream says so.
    if (!conversation) return;
    const from = conversation.messages.findIndex((each) => each.id === (editId ?? regenerateId));
    if (from >= 0) conversation.messages.splice(from);
    if (!regenerateId) conversation.messages.push({ id: randomUUID(), role: 'user', text: message });
    if (model) conversation.preferredModel = model;
    conversation.status = 'running';
    // « Arrêter » aborts `stop`: Gaia stops at once, while it thinks as while it writes.
    runs.set(id, { model: conversation.preferredModel, stop: new AbortController() });
    threads.find((thread) => thread.id === id).updatedAt = new Date().toISOString();
  }

  // The stream of a conversation: its snapshot; while an answer is to be written, Gaia thinking, then writing
  // it, then the conversation finished, or stopped. A stream closed while Gaia writes leaves the answer whole.
  async function* events(id, signal) {
    const conversation = conversations.get(id);
    if (!conversation) {
      yield ['snapshot', { id, status: 'not_found', discarded: true, messages: [], variants: [], unattachedContexts: [] }];
      return;
    }
    const run = runs.get(id);
    if (!run || conversation.status !== 'running') {
      yield ['snapshot', structuredClone(conversation)];
      return;
    }
    const answer = { id: randomUUID(), role: 'assistant', text: '' };
    const pieces = words(robotAnswer.text);
    const stopped = () => run.stop.signal.aborted;
    // A pause of Gaia, cut short by « Arrêter »; the stream closed by the page ends it.
    const pause = (ms) => delay(ms, undefined, { signal: AbortSignal.any([signal, run.stop.signal]) })
      .catch((error) => { if (!stopped() || signal.aborted) throw error; });
    try {
      yield ['snapshot', structuredClone(conversation)];
      await pause(thinking);
      if (!stopped()) {
        conversation.messages.push(answer);
        yield ['delta', { type: 'message_added', message: { ...answer } }];
      }
      while (pieces.length && !stopped()) {
        await pause(word);
        if (stopped()) break;
        const delta = pieces.shift();
        answer.text += delta;
        yield ['delta', { type: 'text_delta', messageId: answer.id, delta }];
      }
    } finally {
      // Left before the end, the answer is written whole, as the espace goes on without the page.
      if (!stopped() && pieces.length) {
        if (!conversation.messages.includes(answer)) conversation.messages.push(answer);
        answer.text = robotAnswer.text;
      }
      if (conversation.messages.includes(answer)) answer.model = answerModel(run.model);
      // A message sent meanwhile has its own answer to come.
      if (runs.get(id) === run) {
        conversation.status = stopped() ? 'stopped' : 'complete';
        runs.delete(id);
      }
    }
    yield ['snapshot', structuredClone(conversation)];
  }

  // The history searched: the conversations whose title has the word, with the excerpt the design check
  // shows for its own search.
  function search(query) {
    const needle = query.trim().toLocaleLowerCase();
    return history().flatMap((thread) => {
      const known = chat.searchResults(Date.parse(thread.updatedAt)).find(({ id }) => id === thread.id);
      if (known && `${thread.title} ${known.snippet}`.toLocaleLowerCase().includes(needle)) return [{ ...thread, snippet: known.snippet }];
      return needle && thread.title.toLocaleLowerCase().includes(needle) ? [{ ...thread }] : [];
    });
  }

  // The conversation an address names, where its name has a `*`.
  const idOf = ({ params }) => decodeURIComponent(params[0]);
  return {
    'GET /api/chat/threads': answered(200, () => history()),
    'GET /api/chat/threads?q': answered(200, (espace, { url }) => search(url.searchParams.get('q') ?? '')),
    'GET /api/chat/models': answered(200, chat.catalogue),
    'GET /api/chat/threads/*/events': streamed((espace, request) => events(idOf(request), request.signal)),
    'POST /api/chat/threads': answered(202, (espace, { body }) => {
      const id = randomUUID();
      const title = titleOf(body?.message ?? '');
      conversations.set(id, {
        id, title, status: 'running', preferredModel: body?.model ?? chat.catalogue.models.find((model) => model.default)?.id,
        variantId: id, variants: [{ id, title }], messages: [], unattachedContexts: [],
      });
      threads.push({ id, title, updatedAt: new Date().toISOString() });
      send(id, body ?? {});
      return { id, status: 'running' };
    }),
    'POST /api/agent-controller/gaia-chat/sessions/*/messages': answered(202, (espace, request) => {
      send(idOf(request), request.body ?? {});
      return { status: 'running' };
    }),
    'POST /api/agent-controller/gaia-chat/sessions/*/abort': answered(204, (espace, request) => {
      runs.get(idOf(request))?.stop.abort();
    }),
    'POST /api/chat/threads/*/variants/*/select': answered(204, (espace, { params: [id, variant] }) => {
      const conversation = conversations.get(decodeURIComponent(id));
      if (conversation) conversation.variantId = decodeURIComponent(variant);
    }),
    'PATCH /api/chat/threads/*': answered(204, (espace, request) => {
      const id = idOf(request);
      const title = request.body?.title?.trim();
      for (const each of [threads.find((thread) => thread.id === id), conversations.get(id)]) if (each && title) each.title = title;
    }),
    'DELETE /api/chat/threads/*': answered(204, (espace, request) => {
      const id = idOf(request);
      const index = threads.findIndex((thread) => thread.id === id);
      if (index >= 0) threads.splice(index, 1);
      conversations.delete(id);
    }),
    'DELETE /api/chat/threads': answered(204, () => {
      threads.length = 0;
      conversations.clear();
    }),
  };
}
