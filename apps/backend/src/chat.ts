import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Agent } from '@mastra/core/agent';
import { AgentController, type MastraDBMessage } from '@mastra/core/agent-controller';
import { mastraDBMessageToSignal } from '@mastra/core/signals';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import { sql, type Kysely } from 'kysely';
import { creditsStore } from './credits.js';
import type { TenantDatabase } from './store.js';
import { developmentRoute, modelCatalogue, recordModelAttempt, recordModelReceipt, type ModelTrace, type SelectedModel } from './model-catalogue.js';

// Completion tokens include reasoning tokens when the provider includes them in its usage.
function weightedUsage(input: unknown, output: unknown, model: ModelTrace) {
  return typeof input === 'number' && typeof output === 'number' && Number.isSafeInteger(input) &&
    Number.isSafeInteger(output) && input >= 0 && output >= 0 ? model.inputCredits * input + model.outputCredits * output : 0;
}

type InferenceReceipt = { selection: SelectedModel; record: () => Promise<void>; inputReady: Promise<boolean>; attempted?: boolean; generationId?: string; reportedModel?: string; weighted?: number; substituted?: boolean };
const inferenceReceipt = new AsyncLocalStorage<InferenceReceipt>();

// Cancellation can interrupt the SDK before its final usage event reaches AgentController.
// Capture the provider's own receipt from the same stream, without retaining payload text.
const meteredFetch: typeof fetch = async (input, init) => {
  const receipt = inferenceReceipt.getStore();
  // Controller/SDK retries are not new authorized steps. Never call a provider twice for this turn.
  if (!receipt || receipt.attempted) throw new Error('Inference is not authorized for another attempt');
  receipt.attempted = true;
  // The controller echoes its native user signal before inference, but normally saves it
  // only once the step finishes. Make that same row durable before sending the provider call.
  if (!await Promise.race([receipt.inputReady, delay(5_000, false, { ref: false })])) throw new Error('User input was not persisted');
  await receipt.record();
  const response = await fetch(input, init);
  if (!receipt || !response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return response;
  const decoder = new TextDecoder();
  let pending = '';
  const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, output) {
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let event;
        try { event = JSON.parse(line.slice(5)); } catch { continue; /* SSE terminal marker */ }
        if (typeof event.id === 'string') receipt.generationId ??= event.id;
        if (typeof event.model === 'string') {
          receipt.reportedModel = event.model;
          if (event.model !== receipt.selection.trace.model) {
            receipt.substituted = true;
            throw new Error('Provider returned an unapproved model');
          }
        }
        if (event.usage) receipt.weighted = weightedUsage(event.usage.prompt_tokens, event.usage.completion_tokens, receipt.selection.trace);
      }
      output.enqueue(chunk);
    },
  }));
  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
};

async function cancelledUsage(receipt: InferenceReceipt, key: string | undefined) {
  if (receipt.weighted !== undefined && receipt.weighted > 0) return receipt.weighted;
  if (!key || !receipt.generationId?.startsWith('gen-')) return 0;
  // This read-only lookup may be eventually consistent after an interrupted stream.
  for (const wait of [0, 250, 1000]) {
    await delay(wait);
    try {
      const url = new URL('https://openrouter.ai/api/v1/generation');
      url.searchParams.set('id', receipt.generationId);
      const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(2000) });
      if (!response.ok) continue;
      const { data } = await response.json();
      if (data?.native_tokens_prompt != null && data?.native_tokens_completion != null) {
        return weightedUsage(data.native_tokens_prompt, data.native_tokens_completion, receipt.selection.trace);
      }
    } catch { /* Unknown usage remains Gaia's responsibility; never guess a customer charge. */ }
  }
  return 0;
}

type AnswerTrace = Omit<ModelTrace, 'maxPrice'>;
type ChatMessage = { id: string; role: string; text: string; model?: AnswerTrace };
function publicModel(trace: ModelTrace): AnswerTrace {
  const { maxPrice: _supplierPrice, ...answer } = trace;
  return answer;
}
function isUserMessage(message: MastraDBMessage): boolean {
  return message.role === 'user' || message.role === 'signal' && mastraDBMessageToSignal(message).type === 'user';
}
function visibleMessage(message: MastraDBMessage): boolean {
  return message.role === 'assistant' || isUserMessage(message);
}
function project(message: MastraDBMessage): ChatMessage {
  if (message.role === 'signal') {
    const { contents } = mastraDBMessageToSignal(message);
    return { id: message.id, role: 'user', text: typeof contents === 'string' ? contents : contents.flatMap(part => part.type === 'text' ? [part.text] : []).join('') };
  }
  const model = message.content.metadata?.gaiaModel as ModelTrace | undefined;
  return { id: message.id, role: message.role, model: model && publicModel(model), text: message.content.parts.flatMap(part =>
    part.type === 'text' ? [part.text] : []).join('') };
}

type Status = 'running' | 'complete' | 'stopped' | 'error' | 'limited';
type Variant = { id: string; title?: string };
type ConversationState = { variantId: string; variantIds: string[]; acceptedIds: string[] };
type SendOptions = { requestId?: string; variantId?: string; editId?: string; regenerateId?: string; model?: string };
type SendResult = 'not_found' | 'busy' | 'limited' | 'unavailable' | 'accepted' | 'invalid_request';
export interface PrivateChat {
  list(userId: string, query?: string): Promise<{ id: string; title?: string }[]>;
  create(userId: string): Promise<{ id: string }>;
  rename(userId: string, id: string, title: string): Promise<'accepted' | 'not_found' | 'busy'>;
  remove(userId: string, id?: string): Promise<boolean>;
  read(userId: string, id: string): Promise<{ id: string; title?: string; status: Status; preferredModel?: string; messages: ChatMessage[]; variantId: string; variants: Variant[] } | undefined>;
  send(userId: string, id: string, content: string, options?: SendOptions): Promise<SendResult>;
  selectVariant(userId: string, id: string, variantId: string): Promise<'not_found' | 'busy' | 'accepted'>;
  stop(userId: string, id: string): Promise<boolean>;
  start(): Promise<void>;
  close(): Promise<void>;
}

export function privateChat(database: Kysely<TenantDatabase>, databaseUrl: string): PrivateChat {
  const credits = creditsStore(database);
  const key = process.env.GAIA_DEV_OPENROUTER_KEY;
  const testUrl = process.env.NODE_ENV === 'test' ? process.env.GAIA_TEST_INFERENCE_URL : undefined;
  if (testUrl && new URL(testUrl).hostname !== '127.0.0.1') throw new Error('Test inference must be loopback');
  const catalogue = modelCatalogue(database);
  const model = createOpenAICompatible({
    name: 'gaia-development', baseURL: testUrl ?? 'https://openrouter.ai/api/v1', apiKey: testUrl ? undefined : key,
    includeUsage: true, fetch: meteredFetch,
    transformRequestBody: body => {
      const selection = inferenceReceipt.getStore()?.selection;
      if (!selection) throw new Error('No authorized model');
      const { route } = selection;
      return { ...body, model: route.model, temperature: 0, seed: 42, max_tokens: 512,
        reasoning: { enabled: false }, provider: { only: [route.provider], order: [route.provider],
          allow_fallbacks: false, require_parameters: true, max_price: route.maxPrice } };
    },
  }).chatModel(developmentRoute.model);
  const storage = new PostgresStore({ id: 'gaia-chat', connectionString: databaseUrl, schemaName: 'gaia_chat' });
  const memory = new Memory({ storage, options: { lastMessages: 20, semanticRecall: false, observationalMemory: false, generateTitle: false } });
  const controller = new AgentController({ id: 'gaia-chat', storage, memory,
    agent: new Agent({ id: 'generalist', name: 'Gaia', instructions: 'Tu es Gaia, assistant généraliste. Aide à rédiger, traduire et synthétiser. Réponds dans la langue demandée.', model, maxRetries: 0 }),
    modes: [{ id: 'chat', availableTools: [] }], maxSteps: 1,
    includeDefaultGateways: false, modelFallbacks: false, registerAgents: false,
    disableBuiltinTools: ['ask_user', 'submit_plan', 'task_write', 'task_update', 'task_complete', 'task_check', 'subagent'],
  });
  let initialized: Promise<void> | undefined;
  type Run = { userId: string; status: Status; messages: ChatMessage[]; limited: boolean; stopRequested: boolean; stop: () => void; }; 
  const runs = new Map<string, Run>();
  // Serialize admission and variant selection before the first asynchronous operation.
  const admitting = new Set<string>();
  const deleted = new Set<string>();
  const readers = new Map<string, number>();
  const purging = new Set<string>();
  let activeLists = 0;
  let retentionTimer: ReturnType<typeof setInterval> | undefined;
  async function purge() {
    // Only purge after all in-flight readers/admissions and the generation have released the root.
    const pending = await sql<{ id: string; user_id: string }>`select id, user_id from gaia_chat.gaia_pending_deletion`.execute(database);
    for (const { id, user_id } of pending.rows) {
      if (activeLists || purging.has(id) || admitting.has(id) || readers.has(id)) continue;
      const run = runs.get(id);
      if (run) { run.stop(); continue; }
      purging.add(id);
      try {
        const { threads } = await memory.listThreads({ filter: { resourceId: user_id }, page: 0, perPage: false });
        for (const thread of threads.filter(t => t.id === id || t.metadata?.gaiaConversationId === id)) {
          const live = await controller.getSession(thread.id);
          if (live) {
            // An abort can resolve sendMessage before the native stream has
            // finished writing. Do not release its session or delete storage
            // while Mastra still owns a live run.
            await live.abortSettled({ untilIdle: true, timeoutMs: 10_000 });
            if (live.stream.isActive() || live.run.getRunId() !== null) throw new Error('Conversation run has not settled');
          }
          await controller.deleteSession({ sessionId: thread.id });
          // Mastra's memory API removes canonical messages, queues, vectors and
          // thread-scoped observations, but not independent controller storage.
          await database.transaction().execute(async trx => {
            await sql`delete from gaia_chat.mastra_thread_state where "threadId" = ${thread.id}`.execute(trx);
            await sql`delete from gaia_chat.mastra_notifications where "threadId" = ${thread.id}`.execute(trx);
            await sql`delete from gaia_chat.mastra_background_tasks where thread_id = ${thread.id}`.execute(trx);
            await sql`delete from gaia_chat.mastra_scorers where "threadId" = ${thread.id}`.execute(trx);
            await sql`delete from gaia_chat.mastra_ai_spans where "threadId" = ${thread.id} or "sessionId" = ${thread.id}`.execute(trx);
          });
          await memory.deleteThread(thread.id);
        }
        await sql`delete from gaia_chat.gaia_pending_deletion where id = ${id}`.execute(database);
        deleted.delete(id);
      } catch {
        console.error('Private conversation purge will retry');
      } finally { purging.delete(id); }
    }
  }
  function schedulePurge() { void purge().catch(() => { console.error('Private conversation purge will retry'); }); }
  function init() {
    return initialized ??= (async () => {
      await controller.init();
      await sql`create table if not exists gaia_chat.gaia_pending_deletion (id text primary key, user_id text not null)`.execute(database);
      const pending = await sql<{ id: string }>`select id from gaia_chat.gaia_pending_deletion`.execute(database);
      for (const row of pending.rows) deleted.add(row.id);
      await purge();
      retentionTimer = setInterval(schedulePurge, 60_000);
      retentionTimer.unref();
    })();
  }
  async function own(userId: string, id: string) {
    await init();
    if (deleted.has(id)) return;
    readers.set(id, (readers.get(id) ?? 0) + 1);
    try {
      const thread = await memory.getThreadById({ threadId: id });
      return !deleted.has(id) && thread?.resourceId === userId && !thread.metadata?.gaiaConversationId ? thread : undefined;
    } finally {
      releaseReader(id);
    }
  }
  function releaseReader(id: string) {
    const count = readers.get(id)! - 1;
    if (count) readers.set(id, count); else readers.delete(id);
    if (deleted.has(id)) schedulePurge();
  }
  async function session(userId: string, id: string) {
    return controller.createSession({ id, resourceId: userId, ownerId: userId, threadId: id });
  }
  async function selected(userId: string, id: string) {
    const root = await session(userId, id);
    const state = await root.thread.getSetting({ key: 'gaiaConversationState' }) as ConversationState | undefined;
    return { root, state: state ?? { variantId: id, variantIds: [id], acceptedIds: [] } };
  }
  async function variants(userId: string, state: ConversationState): Promise<Variant[]> {
    const { threads } = await memory.listThreads({ filter: { resourceId: userId }, page: 0, perPage: false });
    return state.variantIds.flatMap(id => threads.filter(thread => thread.id === id).map(({ id, title }) => ({ id, title })));
  }
  return {
    start: init,
    async list(userId: string, query = '') {
      await init();
      activeLists++;
      try {
        const { threads } = await memory.listThreads({ filter: { resourceId: userId }, page: 0, perPage: false });
        const needle = query.trim().toLocaleLowerCase();
        const result: { id: string; title?: string }[] = [];
        for (const thread of threads.filter(t => !t.metadata?.gaiaConversationId)) {
          if (deleted.has(thread.id)) continue;
          let match = !needle || (thread.title ?? '').toLocaleLowerCase().includes(needle);
          if (!match) {
            for (const variant of threads.filter(t => t.id === thread.id || t.metadata?.gaiaConversationId === thread.id)) {
              if ((variant.title ?? '').toLocaleLowerCase().includes(needle)) { match = true; break; }
              const { messages } = await memory.recall({ threadId: variant.id, resourceId: userId, perPage: false, hideSignals: false });
              if (messages.filter(visibleMessage).some(m => project(m).text.toLocaleLowerCase().includes(needle))) { match = true; break; }
            }
          }
          if (match && !deleted.has(thread.id)) result.push({ id: thread.id, title: thread.title });
        }
        return result.filter(thread => !deleted.has(thread.id));
      } finally { activeLists--; if (deleted.size) schedulePurge(); }
    },
    async rename(userId, id, title) {
      if (!await own(userId, id) || deleted.has(id)) return 'not_found';
      if (admitting.has(id) || runs.has(id)) return 'busy';
      admitting.add(id);
      try {
        const root = await session(userId, id);
        await root.thread.rename({ title, pin: true });
        return deleted.has(id) ? 'not_found' : 'accepted';
      } finally { admitting.delete(id); if (deleted.has(id)) schedulePurge(); }
    },
    async remove(userId, id) {
      await init();
      const targets = id ? (await own(userId, id) ? [id] : []) : (await memory.listThreads({ filter: { resourceId: userId }, page: 0, perPage: false })).threads.filter(t => !t.metadata?.gaiaConversationId && !deleted.has(t.id)).map(t => t.id);
      if (id && !targets.length) return false;
      for (const target of targets) deleted.add(target);
      try {
        await database.transaction().execute(async trx => {
          for (const target of targets) await sql`insert into gaia_chat.gaia_pending_deletion (id, user_id) values (${target}, ${userId}) on conflict do nothing`.execute(trx);
        });
      } catch (error) {
        for (const target of targets) deleted.delete(target);
        throw error;
      }
      for (const target of targets) runs.get(target)?.stop();
      await purge();
      return true;
    },
    async create(userId: string) {
      await init();
      const id = randomUUID();
      await session(userId, id);
      return { id };
    },
    async read(userId: string, id: string) {
      const thread = await own(userId, id);
      if (!thread || deleted.has(id)) return;
      readers.set(id, (readers.get(id) ?? 0) + 1);
      try {
        const { root, state } = await selected(userId, id);
        const preferred = await root.thread.getSetting({ key: 'gaiaPreferredModel' });
        const preferredModel = typeof preferred === 'string' ? preferred : undefined;
        const { variantId } = state;
        const current = await session(userId, variantId);
        const availableVariants = await variants(userId, state);
        const live = runs.get(id);
        if (live?.status === 'running') {
          return deleted.has(id) ? undefined : { id, title: thread.title, preferredModel, status: live.status, variantId, variants: availableVariants, messages: live.messages };
        }
        // A terminal status is published after Mastra persists the response. Read in
        // that order so a settlement cannot pair a terminal state with older messages.
        const priorStatus = await current.thread.getSetting({ key: 'gaiaRunStatus' });
        const storedStatus: Status = priorStatus === 'running' ? 'error' : priorStatus === 'stopped' || priorStatus === 'limited' || priorStatus === 'error' ? priorStatus : 'complete';
        const messages = (await current.thread.listActiveMessages()).filter(visibleMessage).map(project);
        return deleted.has(id) ? undefined : { id, title: thread.title, preferredModel, status: storedStatus, variantId, variants: availableVariants, messages };
      } finally { releaseReader(id); }
    },
    async selectVariant(userId, id, variantId) {
      if (!await own(userId, id) || deleted.has(id)) return 'not_found';
      if (admitting.has(id) || runs.has(id)) return 'busy';
      admitting.add(id);
      try {
        const { root, state } = await selected(userId, id);
        if (!state.variantIds.includes(variantId)) return 'not_found';
        await root.thread.setSetting({ key: 'gaiaConversationState', value: { ...state, variantId } });
        return 'accepted';
      } finally { admitting.delete(id); if (deleted.has(id)) schedulePurge(); }
    },
    async send(userId: string, id: string, content: string, options: SendOptions = {}) {
      if (!await own(userId, id) || deleted.has(id)) return 'not_found';
      if (admitting.has(id)) return 'busy';
      admitting.add(id);
      try {
      const { root, state } = await selected(userId, id);
      const { variantId, acceptedIds } = state;
      if (options.requestId && acceptedIds.includes(options.requestId)) return 'accepted';
      if (options.variantId && options.variantId !== variantId) return 'busy';
      if (runs.get(id)?.status === 'running') return 'busy';
      const step = await credits.startStep(userId);
      if (!step) return 'limited';
      const preferred = await root.thread.getSetting({ key: 'gaiaPreferredModel' });
      const selection = await catalogue.select(options.model ?? (typeof preferred === 'string' ? preferred : undefined));
      if (!selection) return 'unavailable';
      let current = await session(userId, variantId);
      if (options.editId || options.regenerateId) {
        const history = await current.thread.listActiveMessages();
        const target = history.findIndex(message => message.id === (options.editId ?? options.regenerateId));
        if (target < 0 || (options.editId ? !isUserMessage(history[target]) : history[target].role !== 'assistant')) return 'invalid_request';
        let prefixEnd = target;
        if (options.regenerateId) {
          while (prefixEnd >= 0 && !isUserMessage(history[prefixEnd])) prefixEnd--;
          if (prefixEnd < 0) return 'invalid_request';
          content = project(history[prefixEnd]).text;
        }
        // Mastra owns and copies the canonical prefix; no secondary transcript is stored.
        const prefix = history.slice(0, prefixEnd).map(message => message.id);
        const branchId = randomUUID();
        const branch = await memory.cloneThread({
          sourceThreadId: variantId, newThreadId: branchId, resourceId: userId,
          metadata: { gaiaConversationId: id, gaiaRunStatus: 'running' },
          options: { messageFilter: { messageIds: prefix.length ? prefix : [branchId] } },
        });
        current = await session(userId, branch.thread.id);
        state.variantId = branch.thread.id;
        state.variantIds = [...state.variantIds, branch.thread.id];
      }
      const run: Run = { userId, limited: false, stopRequested: false, status: 'running', messages: (await current.thread.listActiveMessages()).filter(visibleMessage).map(project), stop: () => { run.stopRequested = true; current.abort(); } };
      if (!run.messages.some(message => message.role === 'user') && !(await memory.getThreadById({ threadId: variantId }))?.metadata?.titlePinned) {
        const title = content.trim().replace(/\s+/g, ' ').slice(0, 72);
        await current.thread.rename({ title, pin: false });
      }
      await current.thread.setSetting({ key: 'gaiaRunStatus', value: 'running' });
      // Record admission durably before inference, so a replay after process death never starts another run.
      if (options.requestId) state.acceptedIds = [...acceptedIds, options.requestId];
      await root.thread.setSetting({ key: 'gaiaPreferredModel', value: selection.trace.id });
      await root.thread.setSetting({ key: 'gaiaConversationState', value: state });
      runs.set(id, run);
      if (deleted.has(id)) run.stop();
      let weighted = 0;
      const outcome: { reason: Status; technicalFailure: boolean } = { reason: 'error', technicalFailure: false };
      const originalIds = new Set(run.messages.map(message => message.id));
      let inputSaved = false;
      let resolveInput!: (saved: boolean) => void;
      const inputReady = new Promise<boolean>(resolve => { resolveInput = resolve; });
      const eventId = randomUUID();
      const receipt: InferenceReceipt = { selection, record: () => recordModelAttempt(database, eventId, selection.trace), inputReady };
      const unsubscribe = current.subscribe(event => {
        if (event.type === 'message_start' && visibleMessage(event.message)) {
          const message = project(event.message);
          if (message.role === 'assistant') message.model = publicModel(selection.trace);
          if (!run.messages.some(prior => prior.id === message.id)) run.messages.push(message);
          if (!inputSaved && isUserMessage(event.message) && !originalIds.has(message.id)) {
            inputSaved = true;
            void memory.saveMessages({ messages: [{ ...event.message, threadId: state.variantId, resourceId: userId }] })
              .then(() => resolveInput(true), () => resolveInput(false));
          }
        }
        if (event.type === 'message_update' && event.event.type === 'text-delta') {
          const message = run.messages.find(m => m.id === event.id);
          if (message) message.text += event.event.delta;
        }
        if (event.type === 'error' && !run.stopRequested) outcome.technicalFailure = true;
        if (event.type === 'usage_update') weighted = weightedUsage(event.usage.promptTokens, event.usage.completionTokens, selection.trace);
        if (event.type === 'agent_end') outcome.reason = event.reason === 'complete' ? 'complete' : event.reason === 'aborted' ? 'stopped' : 'error';
      });
      void (async () => {
        try {
          const authorized = await credits.startStep(userId);
          if (!authorized) { outcome.reason = 'limited'; return; }
          if (run.stopRequested) { outcome.reason = 'stopped'; return; }
          try { await inferenceReceipt.run(receipt, () => current.sendMessage({ content, untilIdle: true })); }
          catch { if (!run.stopRequested) outcome.reason = 'error'; }
          if (receipt.substituted) { outcome.reason = 'error'; return; }
          if (run.stopRequested && !outcome.technicalFailure && outcome.reason !== 'complete') {
            outcome.reason = 'stopped';
            // abort() can release sendMessage before Mastra flushes the partial.
            // Stream IDs differ from storage IDs: do not manufacture a second message.
            const partial = run.messages.find(message => message.role === 'assistant' && !originalIds.has(message.id))?.text;
            if (partial) {
              const deadline = Date.now() + 10_000;
              for (let pause = 10; ; pause = Math.min(pause * 2, 250)) {
                const history = await current.thread.listActiveMessages();
                if (history.some(message => message.role === 'assistant' && !originalIds.has(message.id) &&
                  project(message).text.startsWith(partial))) break;
                if (Date.now() >= deadline) throw new Error('Interrupted response was not persisted');
                await delay(pause);
              }
            }
            if (!weighted) weighted = await cancelledUsage(receipt, testUrl ? undefined : key);
          }
          const persisted = await current.thread.listActiveMessages();
          const answers = persisted.filter(message => message.role === 'assistant' && !originalIds.has(message.id));
          if (outcome.reason === 'complete' && !answers.length) outcome.reason = 'error';
          if (receipt.attempted && answers.length) await memory.updateMessages({ messages: answers.map(message => ({
            id: message.id, content: { ...message.content, metadata: { ...message.content.metadata, gaiaModel: { ...selection.trace, generationId: receipt.generationId } } },
          })) });
          if (receipt.generationId) await current.thread.setSetting({ key: 'gaiaLastGenerationId', value: receipt.generationId });
          if (weighted > 0 && (outcome.reason === 'complete' || outcome.reason === 'stopped')) {
            const { gateway, provider, model: version } = selection.trace;
            const settlement = await credits.recordUsage(authorized, { id: eventId, model: `${gateway}/${version}@${provider}`, weightedCredits: weighted });
            if (settlement.exhausted) {
              outcome.reason = 'limited';
              for (const [threadId, other] of runs) {
                if (threadId !== id && other.userId === userId && other.status === 'running') {
                  other.limited = true;
                  other.stop();
                }
              }
            }
          }
        } catch { outcome.reason = 'error'; }
        finally {
          if (inputSaved) await receipt.inputReady;
          unsubscribe();
          if (receipt.generationId || receipt.reportedModel) await recordModelReceipt(database, eventId, receipt).catch(() => {});
          const status = run.limited ? 'limited' : outcome.reason;
          try { await current.thread.setSetting({ key: 'gaiaRunStatus', value: status }); }
          finally { run.status = status; if (runs.get(id) === run) runs.delete(id); if (deleted.has(id)) schedulePurge(); }
        }
      })().catch(() => { /* The run's terminal state is already set; no unhandled rejection. */ });
      return 'accepted';
      } finally { admitting.delete(id); if (deleted.has(id)) schedulePurge(); }
    },
    async close() {
      clearInterval(retentionTimer);
      for (const run of runs.values()) run.stop();
      if (initialized) {
        await initialized;
        await controller.getMastra()?.shutdown();
      }
      await storage.close();
    },
    async stop(userId: string, id: string) {
      if (!await own(userId, id)) return false;
      const run = runs.get(id);
      if (run?.status === 'running') run.stop();
      return true;
    },
  };
}
