import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Agent } from '@mastra/core/agent';
import { AgentController, type MastraDBMessage } from '@mastra/core/agent-controller';
import type { InputProcessor, ProcessLLMRequestArgs } from '@mastra/core/processors';
import { RequestContext } from '@mastra/core/request-context';
import { mastraDBMessageToSignal } from '@mastra/core/signals';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import { MastraCompositeStore } from '@mastra/core/storage';
import { sql, type Kysely } from 'kysely';
import {
  type CondensationCheckpoint, type ConversationMessage, finalizePromptWithSummary,
  inheritCondensationCheckpoint, planConversationContext, type PlanConversationContextResult,
  type PromptMessage, resolveContextBudget, runIncrementalCondensation,
} from './conversation-context.js';
import type { CreditsStore } from './credits.js';
import {
  InferenceError, type InferenceRoute, type InferenceStore,
  type ModelTrace, type ResolvedRoute, type StepAttempt, type StepSettlement,
} from './inference.js';
import type { TenantDatabase } from './store.js';

const GENERALIST_INSTRUCTIONS = 'Tu es Gaia, assistant généraliste. Aide à rédiger, traduire et synthétiser. Réponds dans la langue demandée.';

type AnswerTrace = ModelTrace;
type ContextStage = { id: string; summary: string; model: AnswerTrace };
type StoredCondensationCheckpoint = CondensationCheckpoint & { model: AnswerTrace; stageId: string };
type ChatMessage = { id: string; role: string; text: string; model?: AnswerTrace; fallback?: boolean; context?: ContextStage };
function publicModel(trace: ModelTrace): AnswerTrace {
  return trace;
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
  return { id: message.id, role: message.role, model: model && publicModel(model), ...(message.content.metadata?.gaiaFallback ? { fallback: true } : {}), context: message.content.metadata?.gaiaContext as ContextStage | undefined, text: message.content.parts.flatMap(part =>
    part.type === 'text' ? [part.text] : []).join('') };
}

type Status = 'running' | 'complete' | 'stopped' | 'error' | 'limited' | 'unavailable' | 'context_incompatible';
type Variant = { id: string; title?: string };
type ConversationState = { variantId: string; variantIds: string[]; acceptedIds: string[] };
type SendOptions = { requestId?: string; variantId?: string; editId?: string; regenerateId?: string; model?: string };
export type SendResult = 'not_found' | 'busy' | 'limited' | 'unavailable' | 'context_incompatible' | 'accepted' | 'invalid_request';
export interface PrivateChat {
  list(userId: string, query?: string): Promise<{ id: string; title?: string }[]>;
  createAndSend(userId: string, content: string, options?: Pick<SendOptions, 'requestId' | 'model'>): Promise<{ status: 'accepted'; id: string } | { status: Exclude<SendResult, 'accepted'> }>;
  rename(userId: string, id: string, title: string): Promise<'accepted' | 'not_found' | 'busy'>;
  remove(userId: string, id?: string): Promise<boolean>;
  read(userId: string, id: string, options?: { includeDiscarded?: boolean }): Promise<{ id: string; title?: string; status: Status; preferredModel?: string; messages: ChatMessage[]; variantId: string; variants: Variant[]; context?: ContextStage; unattachedContexts: ContextStage[]; fallbackModel?: AnswerTrace; draft?: string; discarded?: boolean } | undefined>;
  send(userId: string, id: string, content: string, options?: SendOptions): Promise<SendResult>;
  selectVariant(userId: string, id: string, variantId: string): Promise<'not_found' | 'busy' | 'accepted'>;
  stop(userId: string, id: string): Promise<boolean>;
  start(): Promise<void>;
  close(): Promise<void>;
}

function createKeyedMap<V>() {
  const outer = new Map<string, Map<string, V>>();
  return {
    get(k1: string, k2: string): V | undefined { return outer.get(k1)?.get(k2); },
    set(k1: string, k2: string, value: V) {
      let inner = outer.get(k1);
      if (!inner) { inner = new Map(); outer.set(k1, inner); }
      inner.set(k2, value);
    },
    delete(k1: string, k2: string) {
      const inner = outer.get(k1);
      if (!inner) return;
      inner.delete(k2);
      if (inner.size === 0) outer.delete(k1);
    },
    prune(shouldDelete: (value: V) => boolean) {
      for (const [k1, inner] of outer) {
        for (const [k2, value] of inner) if (shouldDelete(value)) inner.delete(k2);
        if (inner.size === 0) outer.delete(k1);
      }
    },
  };
}

function traceFromResolved(resolved: ResolvedRoute): ModelTrace {
  return {
    id: resolved.id,
    name: resolved.name,
    gateway: 'stored',
    provider: 'stored',
    model: resolved.model,
    inputCredits: 0,
    outputCredits: 0,
    inputCreditsPerMillion: resolved.inputCreditsPerMillion,
    outputCreditsPerMillion: resolved.outputCreditsPerMillion,
    connectionId: resolved.connectionId,
    connectionLabel: resolved.connectionLabel,
  };
}

export function privateChat(
  database: Kysely<TenantDatabase>,
  databaseUrl: string,
  deps: { credits: CreditsStore; inference: InferenceStore },
): PrivateChat {
  const { credits, inference } = deps;

  type TurnContext = {
    userId: string;
    threadId: string;
    routeId: string;
    alreadyFallback: boolean;
    assembledPrompt: PromptMessage[];
    maxOutputTokens: number;
    originalIds: Set<string>;
    inputPersisted: boolean;
    stepAbortSignal: AbortSignal;
    onAttempt: (attempt: StepAttempt) => void | Promise<void>;
    onDisable: () => void;
    onSettled: (settlement: StepSettlement) => void;
    recordSettlement: (settled: Promise<StepSettlement>) => void;
    setLastError: (error: InferenceError) => void;
    setAttempted: () => void;
  };
  const turns = new Map<string, TurnContext>();

  function createTurnLanguageModel(turn: TurnContext) {
    let blocked = false;
    return createOpenAICompatible({
      name: 'gaia-inference',
      baseURL: 'https://inference.invalid/v1',
      includeUsage: true,
      transformRequestBody: body => ({ ...body, temperature: 0, seed: 42 }),
      fetch: async (_input, init) => {
        if (blocked) throw new Error('Inference is not authorized for another attempt');
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const signal = init?.signal ? AbortSignal.any([turn.stepAbortSignal, init.signal]) : turn.stepAbortSignal;
        turn.setAttempted();
        try {
          const execution = await inference.executeStep({
            userId: turn.userId,
            usage: 'chat',
            routeId: turn.routeId,
            initialFallback: turn.alreadyFallback,
            body,
            buildBody: resolved => ({
              ...body,
              model: resolved.model,
              max_tokens: resolveContextBudget(resolved).maxOutputTokens,
            }),
            signal,
            onAttempt: turn.onAttempt,
            onDisable: turn.onDisable,
            onSettled: settlement => {
              if (settlement.technicalFailure || settlement.substituted || settlement.exhausted || settlement.aborted) {
                blocked = true;
              }
              turn.onSettled(settlement);
            },
          });
          turn.recordSettlement(execution.settled);
          return execution.response;
        } catch (error) {
          blocked = true;
          if (error instanceof InferenceError) turn.setLastError(error);
          throw error;
        }
      },
    }).chatModel('configured-at-runtime');
  }

  const postgres = new PostgresStore({ id: 'gaia-chat-postgres', connectionString: databaseUrl, schemaName: 'gaia_chat' });
  // The generalist does not write background tasks, goals, notifications,
  // scoring or observability. Only its canonical memory is durable.
  const storage = new MastraCompositeStore({ id: 'gaia-chat', domains: { memory: postgres.stores.memory } });
  const memory = new Memory({ storage, options: { lastMessages: 20, semanticRecall: false, observationalMemory: false, generateTitle: false } });
  // Register under id 'message-history' to disable Mastra's fixed 20-message
  // input recall while keeping MessageHistory output persistence enabled.
  const messageHistoryProcessor: InputProcessor = {
    id: 'message-history',
    async processInput({ messageList, requestContext }) {
      const turnId = requestContext?.get('gaiaTurnId');
      const turn = typeof turnId === 'string' ? turns.get(turnId) : undefined;
      if (!turn) return messageList;
      const inputMessages = messageList.get.input.db();
      const toPersist = inputMessages
        .filter(message => visibleMessage(message) && !turn.originalIds.has(message.id))
        .map(message => ({ ...message, threadId: turn.threadId, resourceId: turn.userId }));
      if (toPersist.length > 0) {
        await memory.saveMessages({ messages: toPersist });
        turn.inputPersisted = true;
      }
      return messageList;
    },
    processInputStep({ requestContext }) {
      const turnId = requestContext?.get('gaiaTurnId');
      const turn = typeof turnId === 'string' ? turns.get(turnId) : undefined;
      if (!turn) return;
      return {
        modelSettings: {
          maxOutputTokens: turn.maxOutputTokens,
          temperature: 0,
        },
      };
    },
    processLLMRequest({ stepNumber, requestContext }) {
      const turnId = requestContext?.get('gaiaTurnId');
      const turn = typeof turnId === 'string' ? turns.get(turnId) : undefined;
      if (!turn || stepNumber !== 0) return;
      return { prompt: turn.assembledPrompt as ProcessLLMRequestArgs['prompt'] };
    },
  };
  const controller = new AgentController({ id: 'gaia-chat', storage, memory,
    agent: new Agent({
      id: 'generalist',
      name: 'Gaia',
      instructions: GENERALIST_INSTRUCTIONS,
      inputProcessors: [messageHistoryProcessor],
      model: ({ requestContext }) => {
        const turnId = requestContext.get('gaiaTurnId');
        if (typeof turnId !== 'string') throw new Error('No authorized turn');
        const turn = turns.get(turnId);
        if (!turn) throw new Error('Unknown authorized turn');
        return createTurnLanguageModel(turn);
      },
      maxRetries: 0,
    }),
    modes: [{ id: 'chat', availableTools: [] }], maxSteps: 1,
    includeDefaultGateways: false, modelFallbacks: false, registerAgents: false,
    disableBuiltinTools: ['ask_user', 'submit_plan', 'task_write', 'task_update', 'task_complete', 'task_check', 'subagent'],
  });
  let initialized: Promise<void> | undefined;
  type Run = { userId: string; cycleId?: string; status: Status; messages: ChatMessage[]; context?: ContextStage; unattachedContexts: ContextStage[]; fallbackModel?: AnswerTrace; done?: Promise<void>; limited: boolean; stopRequested: boolean; stop: () => void; };
  const runs = new Map<string, Run>();
  function limitOtherRuns(run: Run, cycleId: string) {
    for (const other of runs.values()) if (other !== run && other.userId === run.userId && other.cycleId === cycleId && other.status === 'running') {
      other.limited = true;
      other.stop();
    }
  }
  // Serialize admission and variant selection before the first asynchronous operation.
  const admitting = new Set<string>();
  const inflightCreates = createKeyedMap<ReturnType<PrivateChat['createAndSend']>>();
  const deleted = new Set<string>();
  type ThreadView = NonNullable<Awaited<ReturnType<PrivateChat['read']>>>;
  const discardedSnapshots = createKeyedMap<{ expiresAt: number; view: ThreadView }>();
  function recordDiscardedSnapshot(userId: string, id: string, status: Status, draft: string) {
    const now = Date.now();
    discardedSnapshots.prune(entry => entry.expiresAt <= now);
    discardedSnapshots.set(userId, id, {
      expiresAt: now + 60_000,
      view: { id, status, messages: [], variantId: id, variants: [], unattachedContexts: [], draft, discarded: true },
    });
  }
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
          // The only durable Mastra domain is memory: its supported thread
          // deletion removes messages, signals and thread-scoped derivatives.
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
      await sql`create table if not exists gaia_chat.gaia_thread_request (
        user_id text not null,
        request_id text not null,
        thread_id text not null,
        primary key (user_id, request_id)
      )`.execute(database);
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
  async function resetPreferredModel(thread: Awaited<ReturnType<typeof session>>['thread']) {
    await thread.setSetting({ key: 'gaiaPreferredModel', value: (await inference.selectChatRoute())?.id ?? '' });
  }
  async function findThreadByRequest(userId: string, requestId: string): Promise<string | undefined> {
    const existing = await sql<{ thread_id: string }>`select thread_id from gaia_chat.gaia_thread_request where user_id = ${userId} and request_id = ${requestId}`.execute(database);
    const existingId = existing.rows[0]?.thread_id;
    return existingId && !deleted.has(existingId) ? existingId : undefined;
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
  type PlannedAdmission = Extract<PlanConversationContextResult, { ok: true }>;
  type Admission = {
    primary: InferenceRoute | undefined;
    knownPreference: { id: string; routeId: string } | undefined;
    route: InferenceRoute;
    resolved: ResolvedRoute;
    auxiliary: InferenceRoute | undefined;
    resolvedAuxiliary: ResolvedRoute | undefined;
    plan: PlannedAdmission;
    history: MastraDBMessage[];
  };
  async function admitTurn(
    userId: string,
    content: string,
    requestedModel: string | undefined,
    messages: MastraDBMessage[],
    sourceCheckpoint?: StoredCondensationCheckpoint,
  ): Promise<{ ok: true; admission: Admission } | { ok: false; status: 'limited' | 'unavailable' | 'context_incompatible'; resetPreference: boolean }> {
    const step = await credits.startStep(userId);
    if (!step) return { ok: false, status: 'limited', resetPreference: false };
    const selectedRoute = await inference.selectChatRoute(requestedModel);
    const knownPreference = selectedRoute ? { id: selectedRoute.id, routeId: selectedRoute.id } : await inference.knownPreference(requestedModel);
    const history = messages.filter(visibleMessage);
    const contextHistory: ConversationMessage[] = history.map(message => ({
      id: message.id,
      role: project(message).role as 'user' | 'assistant',
      text: project(message).text,
    }));
    const condensationRoute = await inference.selectCondensationRoute();
    const condensationLimits = condensationRoute
      ? { contextWindow: condensationRoute.contextWindow, maxOutputTokens: condensationRoute.maxOutputTokens }
      : undefined;

    type CandidateEval =
      | { kind: 'ok'; resolved: ResolvedRoute; resolvedAuxiliary: ResolvedRoute | undefined; plan: PlannedAdmission }
      | { kind: 'unavailable' }
      | { kind: 'context_incompatible' };

    const evaluateCandidate = async (candidate: InferenceRoute): Promise<CandidateEval> => {
      let resolved: ResolvedRoute;
      try {
        resolved = await inference.resolve(candidate.id);
      } catch (error) {
        if (error instanceof InferenceError && (error.kind === 'connection_disabled' || error.kind === 'not_found')) {
          return { kind: 'unavailable' };
        }
        throw error;
      }
      const plan = planConversationContext({
        systemInstructions: GENERALIST_INSTRUCTIONS,
        currentRequest: content,
        checkpoint: sourceCheckpoint,
        history: contextHistory,
        chatLimits: { contextWindow: resolved.contextWindow, maxOutputTokens: resolved.maxOutputTokens },
        condensationLimits,
      });
      if (!plan.ok) return { kind: 'context_incompatible' };
      let resolvedAuxiliary: ResolvedRoute | undefined;
      if (plan.condensation.needed && condensationRoute) {
        try {
          resolvedAuxiliary = await inference.resolve(condensationRoute.id);
        } catch (error) {
          if (error instanceof InferenceError && (error.kind === 'connection_disabled' || error.kind === 'not_found')) {
            return { kind: 'unavailable' };
          }
          throw error;
        }
      }
      return { kind: 'ok', resolved, resolvedAuxiliary, plan };
    };

    let sawContextIncompatible = false;
    if (selectedRoute) {
      const result = await evaluateCandidate(selectedRoute);
      if (result.kind === 'ok') {
        return {
          ok: true,
          admission: {
            primary: selectedRoute,
            knownPreference,
            route: selectedRoute,
            resolved: result.resolved,
            auxiliary: result.plan.condensation.needed ? condensationRoute : undefined,
            resolvedAuxiliary: result.resolvedAuxiliary,
            plan: result.plan,
            history,
          },
        };
      }
      if (result.kind === 'unavailable') return { ok: false, status: 'unavailable', resetPreference: false };
      sawContextIncompatible = true;
    }

    const excludeId = selectedRoute?.id ?? knownPreference?.routeId;
    if (excludeId && (sawContextIncompatible || knownPreference)) {
      const candidates = await inference.fallbackRoutes(excludeId);
      for (const candidate of candidates) {
        const result = await evaluateCandidate(candidate);
        if (result.kind === 'unavailable') continue;
        if (result.kind === 'context_incompatible') {
          sawContextIncompatible = true;
          continue;
        }
        return {
          ok: true,
          admission: {
            primary: undefined,
            knownPreference,
            route: candidate,
            resolved: result.resolved,
            auxiliary: result.plan.condensation.needed ? condensationRoute : undefined,
            resolvedAuxiliary: result.resolvedAuxiliary,
            plan: result.plan,
            history,
          },
        };
      }
    }

    return { ok: false, status: sawContextIncompatible ? 'context_incompatible' : 'unavailable', resetPreference: true };
  }
  type SessionHandle = Awaited<ReturnType<typeof session>>;
  async function startRun(params: { id: string; userId: string; content: string; options: Pick<SendOptions, 'requestId'>; root: SessionHandle; current: SessionHandle; state: ConversationState; pinCheckThreadId: string; admission: Admission; firstTurn: boolean }) {
    const { id, userId, content, options, root, current, state, pinCheckThreadId, admission, firstTurn } = params;
    const { primary, knownPreference, route: approvedRoute, resolved: approvedResolved, auxiliary, resolvedAuxiliary, plan, history } = admission;
    const abort = new AbortController();
    const unattachedContexts = (await current.thread.getSetting({ key: 'gaiaUnattachedContexts' }) as ContextStage[] | undefined) ?? [];
    const initialTrace = traceFromResolved(approvedResolved);
    const run: Run = { userId, limited: false, stopRequested: false, status: 'running', messages: history.map(project), unattachedContexts, fallbackModel: primary ? undefined : publicModel(initialTrace), stop: () => { run.stopRequested = true; abort.abort(); current.abort(); } };
    if (!run.messages.some(message => message.role === 'user') && !(await memory.getThreadById({ threadId: pinCheckThreadId }))?.metadata?.titlePinned) {
      const title = content.trim().replace(/\s+/g, ' ').slice(0, 72);
      await current.thread.rename({ title, pin: false });
    }
    await current.thread.setSetting({ key: 'gaiaRunStatus', value: 'running' });
    // Record admission durably before inference, so a replay after process death never starts another run.
    if (options.requestId) state.acceptedIds = [...state.acceptedIds, options.requestId];
    await root.thread.setSetting({ key: 'gaiaPreferredModel', value: knownPreference?.id ?? approvedRoute.id });
    await current.thread.setSetting({ key: 'gaiaRejectedDraft', value: content });
    await current.thread.setSetting({ key: 'gaiaFallbackModel', value: run.fallbackModel ?? null });
    await root.thread.setSetting({ key: 'gaiaConversationState', value: state });
    runs.set(id, run);
    if (deleted.has(id)) run.stop();
    const outcome: { reason: Status; technicalFailure: boolean } = { reason: 'error', technicalFailure: false };
    const originalIds = new Set(run.messages.map(message => message.id));
    let inputPersisted = false;
    let attempted = false;
    let activeAttempt: StepAttempt | undefined;
    const stepSettlements: Promise<StepSettlement>[] = [];
    let lastSettlement: StepSettlement | undefined;
    let lastError: InferenceError | undefined;
    let assembledPrompt: PromptMessage[] = plan.prompt;

    const unsubscribe = current.subscribe(event => {
      if (event.type === 'message_start' && visibleMessage(event.message)) {
        const message = project(event.message);
        if (message.role === 'assistant') {
          const trace = activeAttempt?.trace ?? initialTrace;
          message.model = publicModel(trace);
          message.fallback = activeAttempt ? activeAttempt.fallback : !primary;
          message.context = run.context;
        }
        if (!run.messages.some(prior => prior.id === message.id)) run.messages.push(message);
      }
      if (event.type === 'message_update' && event.event.type === 'text-delta') {
        const message = run.messages.find(m => m.id === event.id);
        if (message) message.text += event.event.delta;
      }
      if (event.type === 'error' && !run.stopRequested) outcome.technicalFailure = true;
      if (event.type === 'agent_end') outcome.reason = event.reason === 'complete' ? 'complete' : event.reason === 'aborted' ? 'stopped' : 'error';
    });

    run.done = (async () => {
      try {
        if (plan.condensation.needed && auxiliary && resolvedAuxiliary) {
          const preCheck = await credits.startStep(userId);
          if (!preCheck) { outcome.reason = 'limited'; return; }
          if (abort.signal.aborted) { outcome.reason = 'stopped'; return; }
          let auxAttempt: StepAttempt | undefined;
          let auxSettledPromise: Promise<StepSettlement> | undefined;
          let auxError: InferenceError | undefined;
          let auxBlocked = false;
          const condensationModel = createOpenAICompatible({
            name: 'gaia-condensation',
            baseURL: 'https://inference.invalid/v1',
            includeUsage: true,
            transformRequestBody: body => ({ ...body, temperature: 0, seed: 42 }),
            fetch: async (_input, init) => {
              if (auxBlocked) throw new Error('Inference is not authorized for another attempt');
              const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
              const signal = init?.signal ? AbortSignal.any([abort.signal, init.signal]) : abort.signal;
              try {
                const execution = await inference.executeStep({
                  userId,
                  usage: 'condensation',
                  routeId: auxiliary.id,
                  body,
                  buildBody: resolved => ({
                    ...body,
                    model: resolved.model,
                    max_tokens: resolveContextBudget(resolved).maxOutputTokens,
                  }),
                  signal,
                  onAttempt: attempt => { auxAttempt = attempt; run.cycleId = attempt.cycleId; },
                  onDisable: () => run.stop(),
                  onSettled: settlement => {
                    auxBlocked = true;
                    run.cycleId = undefined;
                    if (settlement.exhausted) limitOtherRuns(run, settlement.cycleId);
                  },
                });
                auxSettledPromise = execution.settled;
                return execution.response;
              } catch (error) {
                auxBlocked = true;
                if (error instanceof InferenceError) auxError = error;
                throw error;
              }
            },
          }).chatModel('configured-at-runtime');

          let auxSettlement: StepSettlement | undefined;
          try {
            const evictedIds = new Set(plan.condensation.newlyEvictedMessages.map(message => message.id));
            const newlyEvictedDbMessages = history.filter(message => evictedIds.has(message.id));
            const result = await runIncrementalCondensation({
              model: [{ model: condensationModel, maxRetries: 0 }],
              previousSummary: plan.condensation.previousSummary,
              newlyEvictedMessages: newlyEvictedDbMessages,
              nextCondensedThroughMessageId: plan.condensation.nextCondensedThroughMessageId,
              abortSignal: abort.signal,
            });
            if (auxSettledPromise) auxSettlement = await auxSettledPromise;
            if (auxSettlement?.substituted || auxSettlement?.technicalFailure || !result.summary || abort.signal.aborted || run.stopRequested) {
              outcome.reason = abort.signal.aborted || run.stopRequested ? 'stopped' : 'error';
              return;
            }
            const hasUsage = Boolean(auxSettlement?.weightedMicrocredits) || Boolean(result.usage?.inputTokens || result.usage?.outputTokens);
            if (!hasUsage) { outcome.reason = 'error'; return; }
            const auxTrace = auxSettlement?.trace ?? auxAttempt!.trace;
            run.context = { id: auxAttempt!.eventId, summary: result.summary, model: publicModel(auxTrace) };
            // Completed auxiliary results are user-visible even if there is
            // no conversational answer. Never reuse these artifacts as memory.
            run.unattachedContexts = [...run.unattachedContexts, run.context];
            await current.thread.setSetting({ key: 'gaiaUnattachedContexts', value: run.unattachedContexts });
            const checkpoint: StoredCondensationCheckpoint = {
              summary: result.summary,
              condensedThroughMessageId: result.condensedThroughMessageId,
              model: publicModel(auxTrace),
              stageId: auxAttempt!.eventId,
            };
            await current.thread.setSetting({ key: 'gaiaCondensationCheckpoint', value: checkpoint });
            const finalized = finalizePromptWithSummary({
              systemInstructions: GENERALIST_INSTRUCTIONS,
              currentRequest: content,
              summary: result.summary,
              recentMessages: plan.condensation.recentMessages,
              chatLimits: { contextWindow: approvedResolved.contextWindow, maxOutputTokens: approvedResolved.maxOutputTokens },
            });
            if (!finalized.ok) {
              outcome.reason = 'context_incompatible';
              await resetPreferredModel(root.thread);
              return;
            }
            assembledPrompt = finalized.prompt;
            if (auxSettlement?.exhausted) {
              outcome.reason = 'limited';
              return;
            }
          } catch (error) {
            if (auxSettledPromise && !auxSettlement) auxSettlement = await auxSettledPromise.catch(() => undefined);
            if (auxError?.kind === 'credits_exhausted' || auxSettlement?.exhausted) {
              outcome.reason = 'limited';
              return;
            }
            if (auxError?.kind === 'context_incompatible') {
              outcome.reason = 'context_incompatible';
              await resetPreferredModel(root.thread);
              return;
            }
            if (auxError?.kind === 'connection_disabled' || abort.signal.aborted || run.stopRequested) {
              outcome.reason = 'stopped';
              return;
            }
            if (auxError?.kind === 'model_substituted' || auxSettlement?.substituted) {
              outcome.reason = 'error';
              return;
            }
            throw error;
          } finally {
            run.cycleId = undefined;
          }
        }

        if (outcome.reason === 'limited') return;
        const preCheck = await credits.startStep(userId);
        if (!preCheck) { outcome.reason = 'limited'; return; }
        if (run.stopRequested) { outcome.reason = 'stopped'; return; }

        const turnId = randomUUID();
        const turn: TurnContext = {
          userId,
          threadId: state.variantId,
          routeId: approvedRoute.id,
          alreadyFallback: !primary,
          assembledPrompt,
          maxOutputTokens: resolveContextBudget(approvedResolved).maxOutputTokens,
          originalIds,
          inputPersisted: false,
          stepAbortSignal: abort.signal,
          onAttempt: async attempt => {
            activeAttempt = attempt;
            run.cycleId = attempt.cycleId;
            if (attempt.fallback) {
              run.fallbackModel = attempt.trace;
              await current.thread.setSetting({ key: 'gaiaFallbackModel', value: run.fallbackModel });
            }
          },
          onDisable: () => run.stop(),
          onSettled: settlement => {
            lastSettlement = settlement;
            run.cycleId = undefined;
            if (settlement.exhausted) limitOtherRuns(run, settlement.cycleId);
          },
          recordSettlement: promise => { stepSettlements.push(promise); },
          setLastError: error => { lastError = error; },
          setAttempted: () => { attempted = true; },
        };
        turns.set(turnId, turn);
        try {
          const requestContext = new RequestContext();
          requestContext.set('gaiaTurnId', turnId);
          await current.sendMessage({ content, untilIdle: true, requestContext });
        } catch {
          if (!run.stopRequested) outcome.reason = 'error';
        } finally {
          inputPersisted = turn.inputPersisted;
          turns.delete(turnId);
        }

        if (stepSettlements.length) {
          const settlements = await Promise.all(stepSettlements);
          lastSettlement = settlements.at(-1);
        }

        if (lastError?.kind === 'unavailable' || lastError?.kind === 'context_incompatible') {
          if (run.stopRequested) { outcome.reason = 'stopped'; return; }
          await current.abortSettled({ untilIdle: true, timeoutMs: 10_000 });
          const store = (await storage.getStore('memory'))!;
          const deadline = Date.now() + 10_000;
          let rejected: MastraDBMessage[];
          for (;;) {
            rejected = (await current.thread.listActiveMessages()).filter(message => visibleMessage(message) && !originalIds.has(message.id));
            if (rejected.some(message => message.role === 'assistant') && !await store.getSignalRun({ threadId: state.variantId }) && current.run.getRunId() === null && !current.stream.isActive()) break;
            if (Date.now() >= deadline) throw new Error('Rejected request has not settled');
            await delay(25);
          }
          const ids = rejected.map(message => message.id);
          await store.cancelPendingSignals({ threadId: state.variantId, ids });
          await memory.deleteMessages(ids);
          outcome.reason = lastError.kind === 'context_incompatible' ? 'context_incompatible' : 'unavailable';
          await resetPreferredModel(root.thread);
          await current.thread.setSetting({ key: 'gaiaRejectedDraft', value: content });
          return;
        }
        if (lastError?.kind === 'model_substituted' || lastSettlement?.substituted) {
          outcome.reason = 'error';
          return;
        }
        const stopped = (run.stopRequested || lastSettlement?.aborted) && !outcome.technicalFailure && outcome.reason !== 'complete';
        if (stopped) {
          outcome.reason = 'stopped';
          run.cycleId = undefined;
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
        }
        const persisted = await current.thread.listActiveMessages();
        const answers = persisted.filter(message => message.role === 'assistant' && !originalIds.has(message.id));
        if (outcome.reason === 'complete' && !answers.length) outcome.reason = 'error';
        if (attempted && answers.length && activeAttempt) {
          const finalTrace = lastSettlement?.trace ?? activeAttempt.trace;
          await memory.updateMessages({ messages: answers.map(message => ({
            id: message.id, content: { ...message.content, metadata: { ...message.content.metadata, gaiaModel: finalTrace, gaiaFallback: activeAttempt!.fallback, gaiaContext: run.context } },
          })) });
        }
        if (answers.length && run.context) {
          run.unattachedContexts = run.unattachedContexts.filter(stage => stage.id !== run.context?.id);
          await current.thread.setSetting({ key: 'gaiaUnattachedContexts', value: run.unattachedContexts });
        }
        if (lastSettlement?.generationId) await current.thread.setSetting({ key: 'gaiaLastGenerationId', value: lastSettlement.generationId });
        run.cycleId = undefined;
        if ((lastSettlement?.exhausted || lastError?.kind === 'credits_exhausted') &&
          (outcome.reason === 'complete' || outcome.reason === 'stopped' || lastError?.kind === 'credits_exhausted')) {
          outcome.reason = 'limited';
        }
      } catch {
        if (outcome.reason !== 'context_incompatible' && outcome.reason !== 'limited') outcome.reason = 'error';
      } finally {
        try {
          const status = run.limited && outcome.reason !== 'error' ? 'limited' : outcome.reason;
          const hasVisibleMessages = (await current.thread.listActiveMessages()).some(visibleMessage);
          if (firstTurn && !hasVisibleMessages) {
            deleted.add(id);
            recordDiscardedSnapshot(userId, id, status, content);
            await database.transaction().execute(async trx => {
              await sql`insert into gaia_chat.gaia_pending_deletion (id, user_id) values (${id}, ${userId}) on conflict do nothing`.execute(trx);
              await sql`delete from gaia_chat.gaia_thread_request where user_id = ${userId} and thread_id = ${id}`.execute(trx);
            });
          } else {
            if (inputPersisted && outcome.reason !== 'unavailable' && outcome.reason !== 'context_incompatible') await current.thread.setSetting({ key: 'gaiaRejectedDraft', value: null });
            await current.thread.setSetting({ key: 'gaiaRunStatus', value: status });
          }
          run.status = status;
        } finally {
          unsubscribe();
          if (runs.get(id) === run) runs.delete(id);
          if (deleted.has(id)) schedulePurge();
        }
      }
    })().catch(() => { /* The run's terminal state is already set; no unhandled rejection. */ });
    return 'accepted' as const;
  }
  return {
    start: init,
    async list(userId: string, query = '') {
      await init();
      activeLists++;
      try {
        const { threads } = await memory.listThreads({ filter: { resourceId: userId }, page: 0, perPage: false });
        const needle = query.trim().toLocaleLowerCase();
        const result: { id: string; title?: string; updatedAt: string; snippet?: string }[] = [];
        for (const thread of threads.filter(t => !t.metadata?.gaiaConversationId)) {
          if (deleted.has(thread.id)) continue;
          let match = !needle || (thread.title ?? '').toLocaleLowerCase().includes(needle);
          let snippet: string | undefined;
          if (needle) {
            for (const variant of threads.filter(t => t.id === thread.id || t.metadata?.gaiaConversationId === thread.id)) {
              if ((variant.title ?? '').toLocaleLowerCase().includes(needle)) match = true;
              const { messages } = await memory.recall({ threadId: variant.id, resourceId: userId, perPage: false, hideSignals: false });
              for (const message of messages.filter(visibleMessage)) {
                const text = project(message).text;
                const index = text.toLocaleLowerCase().indexOf(needle);
                if (index < 0) continue;
                match = true;
                const start = Math.max(0, index - 80);
                const end = Math.min(text.length, index + needle.length + 120, start + 240);
                snippet = `${start ? '… ' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
                break;
              }
              if (snippet) break;
            }
          }
          if (match && !deleted.has(thread.id)) result.push({ id: thread.id, title: thread.title, updatedAt: thread.updatedAt.toISOString(), ...(snippet ? { snippet } : {}) });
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
          for (const target of targets) {
            await sql`insert into gaia_chat.gaia_pending_deletion (id, user_id) values (${target}, ${userId}) on conflict do nothing`.execute(trx);
            await sql`delete from gaia_chat.gaia_thread_request where user_id = ${userId} and thread_id = ${target}`.execute(trx);
          }
        });
      } catch (error) {
        for (const target of targets) deleted.delete(target);
        throw error;
      }
      const work = targets.flatMap(target => { const run = runs.get(target); if (!run) return []; run.stop(); return run.done ? [run.done] : []; });
      await Promise.allSettled(work);
      await purge();
      return true;
    },
    async createAndSend(userId: string, content: string, options: Pick<SendOptions, 'requestId' | 'model'> = {}) {
      const execute = async (): ReturnType<PrivateChat['createAndSend']> => {
        await init();
        if (options.requestId) {
          const existingId = await findThreadByRequest(userId, options.requestId);
          if (existingId) return { status: 'accepted', id: existingId };
        }
        const decision = await admitTurn(userId, content, options.model, []);
        if (!decision.ok) return { status: decision.status };
        const id = randomUUID();
        if (options.requestId) {
          const inserted = await sql<{ thread_id: string }>`insert into gaia_chat.gaia_thread_request (user_id, request_id, thread_id) values (${userId}, ${options.requestId}, ${id}) on conflict (user_id, request_id) do nothing returning thread_id`.execute(database);
          if (!inserted.rows.length) {
            const existingId = await findThreadByRequest(userId, options.requestId);
            if (existingId) return { status: 'accepted', id: existingId };
            await sql`update gaia_chat.gaia_thread_request set thread_id = ${id} where user_id = ${userId} and request_id = ${options.requestId}`.execute(database);
          }
        }
        admitting.add(id);
        try {
          const root = await session(userId, id);
          const state: ConversationState = { variantId: id, variantIds: [id], acceptedIds: [] };
          await startRun({ id, userId, content, options, root, current: root, state, pinCheckThreadId: id, admission: decision.admission, firstTurn: true });
          return { status: 'accepted', id };
        } catch (error) {
          if (options.requestId) {
            await sql`delete from gaia_chat.gaia_thread_request where user_id = ${userId} and request_id = ${options.requestId} and thread_id = ${id}`.execute(database).catch(() => {});
          }
          throw error;
        } finally { admitting.delete(id); if (deleted.has(id)) schedulePurge(); }
      };
      if (!options.requestId) return execute();
      const requestId = options.requestId;
      const inflight = inflightCreates.get(userId, requestId);
      if (inflight) return inflight;
      const work = execute().finally(() => { if (inflightCreates.get(userId, requestId) === work) inflightCreates.delete(userId, requestId); });
      inflightCreates.set(userId, requestId, work);
      return work;
    },
    async read(userId: string, id: string, options?: { includeDiscarded?: boolean }) {
      const thread = await own(userId, id);
      if (!thread || deleted.has(id)) {
        if (options?.includeDiscarded) {
          const entry = discardedSnapshots.get(userId, id);
          if (entry) {
            if (entry.expiresAt > Date.now()) return entry.view;
            discardedSnapshots.delete(userId, id);
          }
        }
        return;
      }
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
          return deleted.has(id) ? undefined : { id, title: thread.title, preferredModel, status: live.status, variantId, variants: availableVariants, messages: live.messages, context: live.context, unattachedContexts: live.unattachedContexts, fallbackModel: live.fallbackModel };
        }
        // A terminal status is published after Mastra persists the response. Read in
        // that order so a settlement cannot pair a terminal state with older messages.
        const priorStatus = await current.thread.getSetting({ key: 'gaiaRunStatus' });
        const storedStatus: Status = priorStatus === 'running' ? 'error' : priorStatus === 'stopped' || priorStatus === 'limited' || priorStatus === 'error' || priorStatus === 'unavailable' || priorStatus === 'context_incompatible' ? priorStatus : 'complete';
        const messages = (await current.thread.listActiveMessages()).filter(visibleMessage).map(project);
        const unattachedContexts = (await current.thread.getSetting({ key: 'gaiaUnattachedContexts' }) as ContextStage[] | undefined) ?? [];
        const draft = await current.thread.getSetting({ key: 'gaiaRejectedDraft' }) as string | undefined;
        const fallbackModel = await current.thread.getSetting({ key: 'gaiaFallbackModel' }) as AnswerTrace | undefined;
        return deleted.has(id) ? undefined : { id, title: thread.title, preferredModel, status: storedStatus, variantId, variants: availableVariants, messages, unattachedContexts, draft, fallbackModel };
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
        const preferred = await root.thread.getSetting({ key: 'gaiaPreferredModel' });
        const requested = options.model ?? (typeof preferred === 'string' && preferred ? preferred : undefined);
        let current = await session(userId, variantId);
        const sourceCheckpoint = await current.thread.getSetting({ key: 'gaiaCondensationCheckpoint' }) as StoredCondensationCheckpoint | undefined;
        let messages = await current.thread.listActiveMessages();
        let prefix: string[] | undefined;
        if (options.editId || options.regenerateId) {
          const target = messages.findIndex(message => message.id === (options.editId ?? options.regenerateId));
          if (target < 0 || (options.editId ? !isUserMessage(messages[target]) : messages[target].role !== 'assistant')) return 'invalid_request';
          let prefixEnd = target;
          if (options.regenerateId) {
            while (prefixEnd >= 0 && !isUserMessage(messages[prefixEnd])) prefixEnd--;
            if (prefixEnd < 0) return 'invalid_request';
            content = project(messages[prefixEnd]).text;
          }
          messages = messages.slice(0, prefixEnd);
          prefix = messages.map(message => message.id);
        }
        const effectiveCheckpoint = prefix ? inheritCondensationCheckpoint(sourceCheckpoint, prefix) : sourceCheckpoint;
        const decision = await admitTurn(userId, content, requested, messages, effectiveCheckpoint);
        if (!decision.ok) {
          if (decision.status !== 'limited') {
            if (decision.resetPreference) await resetPreferredModel(root.thread);
            await current.thread.setSetting({ key: 'gaiaRejectedDraft', value: content });
            await current.thread.setSetting({ key: 'gaiaFallbackModel', value: null });
            await current.thread.setSetting({ key: 'gaiaRunStatus', value: decision.status });
          }
          return decision.status;
        }
        let { admission } = decision;
        if (prefix) {
          // Mastra copies only the canonical prefix; do not create variants for
          // requests that fail compatibility or catalogue admission.
          const branchId = randomUUID();
          const branch = await memory.cloneThread({
            sourceThreadId: variantId, newThreadId: branchId, resourceId: userId,
            metadata: { gaiaConversationId: id, gaiaRunStatus: 'running' },
            options: { messageFilter: { messageIds: prefix.length ? prefix : [branchId] } },
          });
          current = await session(userId, branch.thread.id);
          const inheritedCheckpoint = inheritCondensationCheckpoint(
            sourceCheckpoint,
            prefix,
            oldId => branch.messageIdMap?.[oldId],
          );
          if (inheritedCheckpoint) {
            await current.thread.setSetting({ key: 'gaiaCondensationCheckpoint', value: inheritedCheckpoint });
          }
          if (admission.plan.condensation.needed && branch.messageIdMap) {
            admission.plan = {
              ...admission.plan,
              condensation: {
                ...admission.plan.condensation,
                newlyEvictedMessages: admission.plan.condensation.newlyEvictedMessages.map(message => ({
                  ...message,
                  id: branch.messageIdMap![message.id] ?? message.id,
                })),
                nextCondensedThroughMessageId:
                  branch.messageIdMap[admission.plan.condensation.nextCondensedThroughMessageId]
                  ?? admission.plan.condensation.nextCondensedThroughMessageId,
                recentMessages: admission.plan.condensation.recentMessages.map(message => ({
                  ...message,
                  id: branch.messageIdMap![message.id] ?? message.id,
                })),
              },
            };
          }
          state.variantId = branch.thread.id;
          state.variantIds = [...state.variantIds, branch.thread.id];
          admission = { ...admission, history: (await current.thread.listActiveMessages()).filter(visibleMessage) };
        }
        return await startRun({ id, userId, content, options, root, current, state, pinCheckThreadId: variantId, admission, firstTurn: false });
      } finally { admitting.delete(id); if (deleted.has(id)) schedulePurge(); }
    },
    async close() {
      clearInterval(retentionTimer);
      for (const run of runs.values()) run.stop();
      await Promise.allSettled([...runs.values()].flatMap(run => run.done ? [run.done] : []));
      if (initialized) {
        await initialized;
        await controller.getMastra()?.shutdown();
      }
      await postgres.close();
    },
    async stop(userId: string, id: string) {
      if (!await own(userId, id)) return false;
      const run = runs.get(id);
      if (run?.status === 'running') run.stop();
      return true;
    },
  };
}
