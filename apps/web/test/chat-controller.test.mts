import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDelta,
  chatErrorMessage,
  createChatController,
  formatConversationStatus,
  isVisible,
  keepKeys,
  keyOf,
  type AnswerModel,
  type ChatEventStream,
  type ChatJsonResponse,
  type ChatTransport,
  type Snapshot,
} from '../lib/chat-controller.ts';

const testModel: AnswerModel = {
  name: 'Modèle test',
  gateway: 'gw',
  provider: 'openai',
  model: 'gpt-test',
  inputCredits: 1,
  outputCredits: 2,
};

const baseCredits = {
  personal: { percentUsed: 25, exhausted: false, alerts: [] },
  company: { alerts: [] },
};

const conversation = (messages: { id: string; key?: string; role: string }[], variantId = 'variant-1', id = 'conversation-1') => ({
  id,
  variantId,
  messages,
});
const keys = (shown: { messages: { id: string; key?: string }[] }) => shown.messages.map(keyOf);
const ids = (shown: { messages: { id: string }[] }) => shown.messages.map(message => message.id);

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    id: 't1',
    title: 'Première conversation',
    status: 'complete',
    messages: [{ id: 'm1', role: 'user', text: 'Bonjour' }],
    variantId: 'v1',
    variants: [{ id: 'v1' }],
    unattachedContexts: [],
    ...overrides,
  };
}

class FakeEventStream implements ChatEventStream {
  readonly path: string;
  closed = false;
  readyState = 1;
  onerror: (() => void) | null = null;
  private listeners = new Map<'snapshot' | 'delta', ((event: { data: string }) => void)[]>();

  constructor(path: string) {
    this.path = path;
  }

  addEventListener(type: 'snapshot' | 'delta', listener: (event: { data: string }) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: 'snapshot' | 'delta', payload: unknown) {
    const data = JSON.stringify(payload);
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data });
    }
  }

  triggerError(readyState = 1) {
    this.readyState = readyState;
    this.onerror?.();
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

type FetchCall = { path: string; init?: RequestInit };
type FetchHandler = (path: string, init?: RequestInit) => Promise<ChatJsonResponse<unknown>> | ChatJsonResponse<unknown>;

function createMemoryHarness(options: {
  fetchHandler?: FetchHandler;
  initialStorage?: Record<string, string>;
  admin?: boolean;
  exhausted?: boolean;
  modelAvailable?: boolean;
  modelSelection?: string;
} = {}) {
  const storageMap = new Map(Object.entries(options.initialStorage ?? {}));
  const streams: FakeEventStream[] = [];
  const fetchCalls: FetchCall[] = [];
  let idCounter = 0;

  const events = {
    modelPreferences: [] as (string | undefined)[],
    modelResets: 0,
    created: [] as string[],
    discarded: [] as string[],
    beforeSend: 0,
  };

  let model = {
    selection: options.modelSelection ?? 'model-a',
    available: options.modelAvailable ?? true,
  };

  const defaultFetch: FetchHandler = () => ({ ok: true, status: 200, data: [] });
  const handler = options.fetchHandler ?? defaultFetch;

  const transport: ChatTransport = {
    async fetchJson<T>(path: string, init?: RequestInit): Promise<ChatJsonResponse<T>> {
      fetchCalls.push({ path, init });
      return (await handler(path, init)) as ChatJsonResponse<T>;
    },
    openEvents(path: string) {
      const stream = new FakeEventStream(path);
      streams.push(stream);
      return stream;
    },
    storage: {
      getItem: key => storageMap.get(key) ?? null,
      setItem: (key, value) => { storageMap.set(key, value); },
      removeItem: key => { storageMap.delete(key); },
    },
    randomId: () => `req-${++idCounter}`,
    closedReadyState: 2,
  };

  const controller = createChatController({
    transport,
    selectionKey: 'gaia-chat-selection:alice@example.test',
    admin: options.admin ?? false,
    initialCredits: options.exhausted
      ? { personal: { percentUsed: 100, exhausted: true, alerts: [] }, company: null }
      : baseCredits,
    getModel: () => model,
    onModelPreference: preferred => events.modelPreferences.push(preferred),
    onModelResetDefault: () => { events.modelResets += 1; },
    onThreadCreated: id => events.created.push(id),
    onThreadDiscarded: id => events.discarded.push(id),
    onBeforeSend: () => { events.beforeSend += 1; },
  });

  return {
    controller,
    storageMap,
    streams,
    fetchCalls,
    events,
    setModel(next: { selection?: string; available: boolean }) {
      model = next;
    },
    lastStream() {
      return streams.at(-1);
    },
  };
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

// --- Message keys (absorbed from lib/message-keys.ts) ---

test('a message is drawn under its identifier until the page gives it another key', () => {
  assert.equal(keyOf({ id: 'stored', role: 'assistant' }), 'stored');
  assert.equal(keyOf({ id: 'stored', key: 'shown-first', role: 'assistant' }), 'shown-first');
  assert.equal(isVisible({ role: 'user' }), true);
  assert.equal(isVisible({ role: 'assistant' }), true);
  assert.equal(isVisible({ role: 'system' }), false);
});

test('a stopped answer stored under another identifier keeps the key it was shown under, and is known by what was stored', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  const stored = keepKeys(shown, conversation([{ id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' }]));
  assert.deepEqual(keys(stored), ['question', 'while-written']);
  assert.deepEqual(ids(stored), ['question-stored', 'answer-stored']);
});

test('the key lasts as long as the variant is shown, and what comes after has its own', () => {
  const stored = keepKeys(
    conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]),
    conversation([{ id: 'question', role: 'user' }, { id: 'answer-stored', role: 'assistant' }]),
  );
  const next = keepKeys(stored, conversation([
    { id: 'question', role: 'user' }, { id: 'answer-stored', role: 'assistant' }, { id: 'second-question', role: 'user' },
  ]));
  assert.deepEqual(keys(next), ['question', 'while-written', 'second-question']);
});

test('another variant, another conversation or nothing shown before: each message is drawn under its identifier', () => {
  const next = [{ id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' }];
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  assert.deepEqual(keys(keepKeys(shown, conversation(next, 'variant-2'))), ['question-stored', 'answer-stored']);
  assert.deepEqual(keys(keepKeys(shown, conversation(next, 'variant-1', 'conversation-2'))), ['question-stored', 'answer-stored']);
  assert.deepEqual(keys(keepKeys(undefined, conversation(next))), ['question-stored', 'answer-stored']);
});

test('no key is given twice: a message the page still has keeps its own, wherever it now is', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'answer', role: 'assistant' }]);
  const next = keepKeys(shown, conversation([
    { id: 'question', role: 'user' }, { id: 'inserted', role: 'assistant' }, { id: 'answer', role: 'assistant' },
  ]));
  assert.deepEqual(keys(next), ['question', 'inserted', 'answer']);
});

test('a key passes only to a message of the same role, among the messages shown', () => {
  const shown = conversation([{ id: 'question', role: 'user' }, { id: 'while-written', role: 'assistant' }]);
  const withHidden = keepKeys(shown, conversation([
    { id: 'summary', role: 'system' }, { id: 'question-stored', role: 'user' }, { id: 'answer-stored', role: 'assistant' },
  ]));
  assert.deepEqual(keys(withHidden), ['summary', 'question', 'while-written']);
  const otherRole = keepKeys(shown, conversation([{ id: 'question', role: 'user' }, { id: 'second-question', role: 'user' }]));
  assert.deepEqual(keys(otherRole), ['question', 'second-question']);
});

// --- Pure helpers ---

test('applyDelta merges messages, text deltas, status, fallback model, and context stages idempotently', () => {
  assert.equal(applyDelta(undefined, { type: 'text_delta', messageId: 'm1', delta: 'x' }), undefined);
  const s0 = makeSnapshot();
  const s1 = applyDelta(s0, { type: 'message_added', message: { id: 'm2', role: 'assistant', text: 'Sal' } });
  assert.equal(s1?.messages.length, 2);
  assert.equal(applyDelta(s1, { type: 'message_added', message: { id: 'm2', role: 'assistant', text: 'dup' } }), s1);

  const s2 = applyDelta(s1, { type: 'text_delta', messageId: 'm2', delta: 'ut' });
  assert.equal(s2?.messages[1].text, 'Salut');
  assert.equal(applyDelta(s2, { type: 'text_delta', messageId: 'missing', delta: '!' }), s2);

  const s3 = applyDelta(s2, { type: 'status', status: 'error', draft: 'Brouillon' });
  assert.equal(s3?.status, 'error');
  assert.equal(s3?.draft, 'Brouillon');

  const s4 = applyDelta(s3, { type: 'fallback_model', fallbackModel: testModel });
  assert.deepEqual(s4?.fallbackModel, testModel);

  const stage = { id: 'c1', summary: 'Résumé', model: testModel };
  const s5 = applyDelta(s4, { type: 'context_stage', context: stage });
  assert.equal(s5?.unattachedContexts.length, 1);
  assert.equal(applyDelta(s5, { type: 'context_stage', context: stage })?.unattachedContexts.length, 1);
  assert.equal(applyDelta(s5, { type: 'tool_progress', toolCallId: 'tc1', phase: 'start' }), s5);
});

test('chatErrorMessage and formatConversationStatus map statuses for http and sse sources', () => {
  assert.equal(chatErrorMessage('limited'), 'Limites atteintes');
  assert.match(chatErrorMessage('context_incompatible'), /Contexte incompatible/);
  assert.match(chatErrorMessage('unavailable', 'sse'), /modèle par défaut/);
  assert.equal(chatErrorMessage('stopped', 'sse'), 'Génération arrêtée.');
  assert.equal(chatErrorMessage('error', 'sse'), 'La génération a échoué.');
  assert.equal(chatErrorMessage('unavailable', 'http'), 'Génération indisponible. Votre brouillon est conservé.');
  assert.equal(formatConversationStatus(makeSnapshot({ status: 'running' }), true), 'Gaia réfléchit…');
  assert.match(formatConversationStatus(makeSnapshot({ status: 'running', fallbackModel: testModel }), true), /Secours conversationnel/);
});

// --- Controller lifecycle & transport seam ---

test('loadHistory restores remembered thread, opens SSE stream, and honours preferredModel on first snapshot', async () => {
  const harness = createMemoryHarness({
    initialStorage: { 'gaia-chat-selection:alice@example.test': 't1' },
    fetchHandler: path => path === '/api/chat/threads'
      ? { ok: true, status: 200, data: [{ id: 't1', title: 'Sauvée' }] }
      : { ok: true, status: 200, data: baseCredits.personal },
  });

  const ok = await harness.controller.loadHistory({ hasNew: false, threadParam: null });
  assert.equal(ok, true);
  assert.equal(harness.controller.getState().selected, 't1');
  assert.equal(harness.controller.getState().historyReading, 'read');
  assert.equal(harness.controller.getState().loading, true);
  assert.equal(harness.lastStream()?.path, '/api/chat/threads/t1/events');

  harness.lastStream()!.emit('snapshot', makeSnapshot({ preferredModel: 'model-b', status: 'running' }));
  assert.deepEqual(harness.events.modelPreferences, ['model-b']);
  assert.equal(harness.controller.getState().running, true);
  assert.equal(harness.controller.getState().restoreOnRead, false);

  harness.lastStream()!.emit('delta', { type: 'message_added', message: { id: 'a1', role: 'assistant', text: '' } });
  harness.lastStream()!.emit('delta', { type: 'text_delta', messageId: 'a1', delta: 'Bonjour' });
  assert.equal(harness.controller.getState().writing, true);

  harness.lastStream()!.emit('snapshot', makeSnapshot({
    status: 'complete',
    messages: [
      { id: 'm1', role: 'user', text: 'Bonjour' },
      { id: 'a1', role: 'assistant', text: 'Bonjour' },
    ],
  }));
  await flush();
  assert.equal(harness.controller.getState().answerOver, true);
  assert.equal(harness.lastStream()?.closed, true);
  assert.ok(harness.fetchCalls.some(call => call.path === '/api/chat/threads'));
  assert.ok(harness.fetchCalls.some(call => call.path === '/api/credits/me'));
});

test('loadHistory with hasNew clears stored selection and loadHistory failure sets error', async () => {
  const newHarness = createMemoryHarness({
    initialStorage: { 'gaia-chat-selection:alice@example.test': 't1' },
    fetchHandler: () => ({ ok: true, status: 200, data: [{ id: 't1', title: 'Sauvée' }] }),
  });
  await newHarness.controller.loadHistory({ hasNew: true, threadParam: null });
  assert.equal(newHarness.controller.getState().selected, undefined);
  assert.equal(newHarness.storageMap.has('gaia-chat-selection:alice@example.test'), false);

  const failHarness = createMemoryHarness({
    fetchHandler: () => ({ ok: false, status: 500, data: undefined }),
  });
  const ok = await failHarness.controller.loadHistory({ hasNew: false, threadParam: null });
  assert.equal(ok, false);
  assert.equal(failHarness.controller.getState().historyReading, 'failed');
  assert.equal(failHarness.controller.getState().error, 'Historique indisponible.');
});

test('discarded tombstone snapshot clears conversation, restores draft, resets model, and refreshes threads/credits', async () => {
  let threadReads = 0;
  const harness = createMemoryHarness({
    initialStorage: { 'gaia-chat-selection:alice@example.test': 't1' },
    fetchHandler: path => {
      if (path === '/api/chat/threads') {
        threadReads += 1;
        return { ok: true, status: 200, data: threadReads === 1 ? [{ id: 't1' }] : [] };
      }
      if (path === '/api/credits/me') return { ok: true, status: 200, data: baseCredits.personal };
      return { ok: true, status: 200, data: undefined };
    },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: null });
  const stream = harness.lastStream()!;

  stream.emit('snapshot', makeSnapshot({ id: 't1', discarded: true, status: 'unavailable', draft: 'Mon brouillon' }));
  await flush();

  assert.equal(stream.closed, true);
  assert.equal(harness.storageMap.has('gaia-chat-selection:alice@example.test'), false);
  assert.deepEqual(harness.events.discarded, ['t1']);
  assert.equal(harness.events.modelResets, 1);
  assert.equal(harness.controller.getState().selected, undefined);
  assert.equal(harness.controller.getState().draft, 'Mon brouillon');
  assert.equal(harness.controller.getState().error, chatErrorMessage('unavailable', 'sse'));
});

test('SSE onerror marks connectionLost and only probes /api/credits/me when stream is closed', async () => {
  const harness = createMemoryHarness({
    fetchHandler: path => path === '/api/chat/threads'
      ? { ok: true, status: 200, data: [{ id: 't1' }] }
      : { ok: true, status: 200, data: baseCredits.personal },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: 't1' });
  const stream = harness.lastStream()!;

  stream.triggerError(1);
  assert.equal(harness.controller.getState().connectionLost, true);
  assert.equal(harness.fetchCalls.filter(call => call.path === '/api/credits/me').length, 0);

  stream.triggerError(2);
  await flush();
  assert.equal(harness.fetchCalls.filter(call => call.path === '/api/credits/me').length, 1);
});

test('send deduplicates requestId across retries of the same payload and clears draft on success', async () => {
  let attempt = 0;
  const harness = createMemoryHarness({
    fetchHandler: path => {
      if (path === '/api/chat/threads') return { ok: true, status: 200, data: [{ id: 't1' }] };
      if (path === '/api/agent-controller/gaia-chat/sessions/t1/messages') {
        attempt += 1;
        return attempt === 1
          ? { ok: false, status: 503, data: { error: 'temporary' } }
          : { ok: true, status: 202, data: {} };
      }
      return { ok: true, status: 200, data: undefined };
    },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: 't1' });
  harness.lastStream()!.emit('snapshot', makeSnapshot({ variantId: 'v1' }));

  harness.controller.setDraft('Salut');
  await harness.controller.submitDraft();
  assert.equal(harness.controller.getState().error, chatErrorMessage());
  assert.equal(harness.controller.getState().draft, 'Salut');

  await harness.controller.submitDraft();
  const messageCalls = harness.fetchCalls.filter(call => call.path.endsWith('/messages'));
  assert.equal(messageCalls.length, 2);
  const firstBody = JSON.parse(messageCalls[0].init!.body as string);
  const secondBody = JSON.parse(messageCalls[1].init!.body as string);
  assert.equal(firstBody.requestId, secondBody.requestId);
  assert.equal(secondBody.variantId, 'v1');
  assert.equal(harness.controller.getState().draft, '');
  assert.equal(harness.events.beforeSend, 2);
});

test('send on a new conversation creates thread, updates storage, and opens stream; unavailable resets model', async () => {
  let failOnce = true;
  const harness = createMemoryHarness({
    fetchHandler: (path, init) => {
      if (path === '/api/chat/threads' && init?.method === 'POST') {
        if (failOnce) {
          failOnce = false;
          return { ok: false, status: 503, data: { error: 'unavailable' } };
        }
        return { ok: true, status: 201, data: { id: 't-new' } };
      }
      return { ok: true, status: 200, data: [] };
    },
  });
  await harness.controller.loadHistory({ hasNew: true, threadParam: null });

  await harness.controller.send('Première question');
  assert.equal(harness.events.modelResets, 1);
  assert.equal(harness.controller.getState().error, chatErrorMessage('unavailable', 'http'));

  await harness.controller.send('Première question');
  assert.deepEqual(harness.events.created, ['t-new']);
  assert.equal(harness.storageMap.get('gaia-chat-selection:alice@example.test'), 't-new');
  assert.equal(harness.lastStream()?.path, '/api/chat/threads/t-new/events');
  const postBodies = harness.fetchCalls
    .filter(call => call.path === '/api/chat/threads' && call.init?.method === 'POST')
    .map(call => JSON.parse(call.init!.body as string));
  assert.notEqual(postBodies[0].requestId, postBodies[1].requestId);
});

test('send edit and regenerate pass editId/regenerateId; stop calls abort endpoint through transport', async () => {
  const harness = createMemoryHarness({
    fetchHandler: path => {
      if (path === '/api/chat/threads') return { ok: true, status: 200, data: [{ id: 't1' }] };
      if (path === '/api/agent-controller/gaia-chat/sessions/t1/abort') return { ok: true, status: 204, data: undefined };
      return { ok: true, status: 202, data: {} };
    },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: 't1' });
  harness.lastStream()!.emit('snapshot', makeSnapshot({
    messages: [{ id: 'u1', role: 'user', text: 'Ancien' }, { id: 'a1', role: 'assistant', text: 'Réponse' }],
  }));

  harness.controller.setEditing({ id: 'u1', text: 'Ancien' });
  harness.controller.setDraft('Nouveau');
  await harness.controller.submitDraft();
  await harness.controller.regenerate('a1');

  const bodies = harness.fetchCalls
    .filter(call => call.path.endsWith('/messages'))
    .map(call => JSON.parse(call.init!.body as string));
  assert.equal(bodies[0].editId, 'u1');
  assert.equal(bodies[0].message, 'Nouveau');
  assert.equal(bodies[1].regenerateId, 'a1');
  assert.equal(bodies[1].message, '');

  await harness.controller.stop();
  const abortCall = harness.fetchCalls.find(call => call.path === '/api/agent-controller/gaia-chat/sessions/t1/abort');
  assert.equal(abortCall?.init?.method, 'POST');
});

test('stop sets error when abort fails and selectVariant handles success and failure', async () => {
  let variantOk = true;
  const harness = createMemoryHarness({
    fetchHandler: path => {
      if (path === '/api/chat/threads') return { ok: true, status: 200, data: [{ id: 't1' }] };
      if (path.endsWith('/abort')) return { ok: false, status: 500, data: undefined };
      if (path.includes('/variants/')) return { ok: variantOk, status: variantOk ? 204 : 500, data: undefined };
      return { ok: true, status: 200, data: undefined };
    },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: 't1' });
  harness.lastStream()!.emit('snapshot', makeSnapshot({ variants: [{ id: 'v1' }, { id: 'v2' }] }));

  await harness.controller.stop();
  assert.equal(harness.controller.getState().error, 'Arrêt non confirmé.');

  const prevStream = harness.lastStream()!;
  await harness.controller.selectVariant('v2');
  assert.equal(prevStream.closed, true);
  assert.equal(harness.controller.getState().error, '');

  variantOk = false;
  await harness.controller.selectVariant('v1');
  assert.equal(harness.controller.getState().error, 'Variante indisponible.');
});

test('refreshThreads and refreshCredits ignore stale out-of-order responses', async () => {
  let resolveFirstThreads!: (value: ChatJsonResponse<unknown>) => void;
  let resolveFirstCredits!: (value: ChatJsonResponse<unknown>) => void;
  let threadCall = 0;
  let creditCall = 0;

  const harness = createMemoryHarness({
    admin: true,
    fetchHandler: path => {
      if (path === '/api/chat/threads') {
        threadCall += 1;
        if (threadCall === 1) return new Promise(resolve => { resolveFirstThreads = resolve; });
        return { ok: true, status: 200, data: [{ id: 'fresh', title: 'Frais' }] };
      }
      if (path === '/api/credits/me') {
        creditCall += 1;
        if (creditCall === 1) return new Promise(resolve => { resolveFirstCredits = resolve; });
        return { ok: true, status: 200, data: { percentUsed: 80, exhausted: false, alerts: [] } };
      }
      if (path === '/api/admin/credits/alert') {
        return { ok: false, status: 500, data: undefined };
      }
      return { ok: true, status: 200, data: undefined };
    },
  });

  const slowThreads = harness.controller.refreshThreads();
  await harness.controller.refreshThreads();
  resolveFirstThreads({ ok: true, status: 200, data: [{ id: 'stale', title: 'Ancien' }] });
  await slowThreads;
  assert.deepEqual(harness.controller.getState().threads.map(t => t.id), ['fresh']);

  const slowCredits = harness.controller.refreshCredits();
  await harness.controller.refreshCredits();
  resolveFirstCredits({ ok: true, status: 200, data: { percentUsed: 10, exhausted: false, alerts: [] } });
  await slowCredits;
  assert.equal(harness.controller.getState().credits.personal?.percentUsed, 80);
  assert.deepEqual(harness.controller.getState().credits.company, { alerts: [] });
});

test('rename updates thread and snapshot title in place and dispose closes active stream', async () => {
  const harness = createMemoryHarness({
    fetchHandler: path => path === '/api/chat/threads'
      ? { ok: true, status: 200, data: [{ id: 't1', title: 'Avant' }] }
      : { ok: true, status: 204, data: undefined },
  });
  await harness.controller.loadHistory({ hasNew: false, threadParam: 't1' });
  const stream = harness.lastStream()!;
  stream.emit('snapshot', makeSnapshot({ title: 'Avant' }));

  await harness.controller.rename('t1', 'Après');
  assert.equal(harness.controller.getState().threads[0].title, 'Après');
  assert.equal(harness.controller.getState().snapshot?.title, 'Après');

  harness.controller.dispose();
  assert.equal(stream.closed, true);
  stream.emit('snapshot', makeSnapshot({ title: 'Ignoré' }));
  assert.equal(harness.controller.getState().snapshot?.title, 'Après');
});

test('mount re-enables the controller after a Strict Mode dispose cycle', async () => {
  const harness = createMemoryHarness({
    fetchHandler: path => path === '/api/chat/threads'
      ? { ok: true, status: 200, data: [{ id: 't1', title: 'Après remount' }] }
      : { ok: false, status: 404, data: undefined },
  });
  harness.controller.dispose();
  assert.equal(await harness.controller.loadHistory({ hasNew: false, threadParam: null }), false);

  harness.controller.mount();
  assert.equal(await harness.controller.loadHistory({ hasNew: false, threadParam: null }), true);
  assert.equal(harness.controller.getState().historyReading, 'read');
  assert.equal(harness.controller.getState().threads[0].title, 'Après remount');
});
