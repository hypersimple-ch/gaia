import { randomUUID } from 'node:crypto';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { Kysely } from 'kysely';
import {
  type AnswerTrace,
  chatStore,
  type ChatRunStatus,
  type ContextStage,
  type ConversationRecord,
} from './chat-store.js';
import {
  type CondensationCheckpoint,
  type ConversationMessage,
  finalizePromptWithSummary,
  inheritCondensationCheckpoint,
  planConversationContext,
  type PlanConversationContextResult,
  type PromptMessage,
  resolveContextBudget,
  runIncrementalCondensation,
} from './conversation-context.js';
import type { CreditsStore } from './credits.js';
import {
  InferenceError,
  type InferenceRoute,
  type InferenceStore,
  type InferenceUsage,
  type ModelTrace,
  type ResolvedRoute,
  routeTrace,
  type StepAttempt,
  type StepSettlement,
} from './inference.js';
import {
  type AdapterMessage,
  type AdapterThread,
  createMastraAdapter,
  type MastraSessionHandle,
} from './mastra-adapter.js';
import type { TenantDatabase } from './store.js';

const GENERALIST_INSTRUCTIONS =
  'Tu es Gaia, assistant généraliste. Aide à rédiger, traduire et synthétiser. Réponds dans la langue demandée.';

type ChatMessage = { id: string; role: string; text: string; model?: AnswerTrace; fallback?: boolean; context?: ContextStage };

type Status = ChatRunStatus;
type Variant = { id: string; title?: string };
type SendOptions = {
  requestId?: string;
  variantId?: string;
  editId?: string;
  regenerateId?: string;
  model?: string;
};
export type SendResult =
  | 'not_found'
  | 'busy'
  | 'limited'
  | 'unavailable'
  | 'context_incompatible'
  | 'accepted'
  | 'invalid_request';

export type TurnCompleteEvent = {
  conversationId: string;
  variantId: string;
  userId: string;
  status: Status;
  userMemoryEnabled: boolean;
  discarded: boolean;
  userMessage?: { id: string; text: string };
  assistantMessage?: { id: string; text: string };
};

export type ChatDelta =
  | { type: 'message_added'; message: ChatMessage }
  | { type: 'text_delta'; messageId: string; delta: string }
  | { type: 'status'; status: Status; draft?: string }
  | { type: 'fallback_model'; fallbackModel: AnswerTrace }
  | { type: 'context_stage'; context: ContextStage }
  | {
      type: 'tool_progress';
      toolCallId: string;
      toolName?: string;
      phase: 'input_start' | 'input_delta' | 'input_end' | 'start' | 'update' | 'end';
      title?: string;
      data?: unknown;
      isError?: boolean;
    }
  | {
      type: 'tool_approval';
      toolCallId: string;
      toolName: string;
      phase: 'required' | 'suspended' | 'cancelled';
      args?: unknown;
      suspendPayload?: unknown;
      reason?: string;
    };

export type ThreadView = {
  id: string;
  title?: string;
  status: Status;
  preferredModel?: string;
  messages: ChatMessage[];
  variantId: string;
  variants: Variant[];
  context?: ContextStage;
  unattachedContexts: ContextStage[];
  fallbackModel?: AnswerTrace;
  draft?: string;
  discarded?: boolean;
};

export type ChatStreamEvent =
  | { event: 'snapshot'; data: ThreadView }
  | { event: 'delta'; data: ChatDelta };

export type ChatSubscription = {
  initial: ThreadView;
  unsubscribe: () => void;
  acknowledgeDiscarded?: () => Promise<void>;
};

export interface PrivateChat {
  list(userId: string, query?: string): Promise<{ id: string; title?: string }[]>;
  createAndSend(
    userId: string,
    content: string,
    options?: Pick<SendOptions, 'requestId' | 'model'>,
  ): Promise<{ status: 'accepted'; id: string } | { status: Exclude<SendResult, 'accepted'> }>;
  rename(userId: string, id: string, title: string): Promise<'accepted' | 'not_found' | 'busy'>;
  remove(userId: string, id?: string): Promise<boolean>;
  read(userId: string, id: string, options?: { includeDiscarded?: boolean }): Promise<{ id: string; title?: string; status: Status; preferredModel?: string; messages: ChatMessage[]; variantId: string; variants: Variant[]; context?: ContextStage; unattachedContexts: ContextStage[]; fallbackModel?: AnswerTrace; draft?: string; discarded?: boolean } | undefined>;
  subscribe(
    userId: string,
    id: string,
    onEvent: (event: ChatStreamEvent) => void,
    onClose?: () => void,
  ): Promise<ChatSubscription | undefined>;
  send(userId: string, id: string, content: string, options?: SendOptions): Promise<SendResult>;
  selectVariant(userId: string, id: string, variantId: string): Promise<'not_found' | 'busy' | 'accepted'>;
  stop(userId: string, id: string): Promise<boolean>;
  abortUser(userId: string): Promise<void>;
  onTurnComplete(listener: (event: TurnCompleteEvent) => void | Promise<void>): () => void;
  start(): Promise<void>;
  close(): Promise<void>;
}

function toChatMessage(message: AdapterMessage): ChatMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    ...(message.model !== undefined ? { model: message.model } : {}),
    ...(message.fallback ? { fallback: true } : {}),
    ...(message.context !== undefined ? { context: message.context } : {}),
  };
}

function createKeyedMap<V>() {
  const outer = new Map<string, Map<string, V>>();
  return {
    get(k1: string, k2: string): V | undefined {
      return outer.get(k1)?.get(k2);
    },
    set(k1: string, k2: string, value: V) {
      let inner = outer.get(k1);
      if (!inner) {
        inner = new Map();
        outer.set(k1, inner);
      }
      inner.set(k2, value);
    },
    delete(k1: string, k2: string) {
      const inner = outer.get(k1);
      if (!inner) return;
      inner.delete(k2);
      if (inner.size === 0) outer.delete(k1);
    },
  };
}

export type StepLanguageModelBinding = {
  name: string;
  userId: string;
  usage: InferenceUsage;
  routeId: string;
  initialFallback?: boolean;
  stepAbortSignal: AbortSignal;
  blockAfterAnySettlement?: boolean;
  onAttempt: (attempt: StepAttempt) => void | Promise<void>;
  onDisable: () => void;
  onSettled: (settlement: StepSettlement) => void;
  recordSettlement: (settled: Promise<StepSettlement>) => void;
  setLastError: (error: InferenceError) => void;
  setAttempted?: () => void;
};

/**
 * Build a step-backed OpenAI-compatible language model bound to `inference.executeStep`.
 * Enforces post-settlement step blocking and propagates `InferenceError` (including
 * `credits_exhausted`) when a subsequent step is prevented from running.
 */
export function createStepLanguageModel(inference: InferenceStore, binding: StepLanguageModelBinding) {
  let blocked = false;
  let blockedError: InferenceError | undefined;
  return createOpenAICompatible({
    name: binding.name,
    baseURL: 'https://inference.invalid/v1',
    includeUsage: true,
    transformRequestBody: (body) => ({ ...body, temperature: 0, seed: 42 }),
    fetch: async (_input, init) => {
      if (blocked) {
        if (blockedError) {
          binding.setLastError(blockedError);
          throw blockedError;
        }
        throw new Error('Inference is not authorized for another attempt');
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const signal = init?.signal ? AbortSignal.any([binding.stepAbortSignal, init.signal]) : binding.stepAbortSignal;
      binding.setAttempted?.();
      try {
        const execution = await inference.executeStep({
          userId: binding.userId,
          usage: binding.usage,
          routeId: binding.routeId,
          ...(binding.initialFallback !== undefined ? { initialFallback: binding.initialFallback } : {}),
          body,
          buildBody: (resolved) => ({
            ...body,
            model: resolved.model,
            max_tokens: resolveContextBudget(resolved).maxOutputTokens,
          }),
          signal,
          onAttempt: binding.onAttempt,
          onDisable: binding.onDisable,
          onSettled: (settlement) => {
            if (
              binding.blockAfterAnySettlement ||
              settlement.technicalFailure ||
              settlement.substituted ||
              settlement.exhausted ||
              settlement.aborted
            ) {
              blocked = true;
              if (settlement.exhausted) {
                blockedError = new InferenceError('Crédits IA épuisés.', 'credits_exhausted');
              } else if (settlement.substituted) {
                blockedError = new InferenceError('Le service IA a retourné un modèle non approuvé.', 'model_substituted');
              } else if (settlement.connectionDisabled) {
                blockedError = new InferenceError('Cette connexion d’inférence est désactivée.', 'connection_disabled');
              }
            }
            binding.onSettled(settlement);
          },
        });
        binding.recordSettlement(execution.settled);
        return execution.response;
      } catch (error) {
        blocked = true;
        if (error instanceof InferenceError) {
          blockedError = error;
          binding.setLastError(error);
        }
        throw error;
      }
    },
  }).chatModel('configured-at-runtime');
}

export function privateChat(
  database: Kysely<TenantDatabase>,
  databaseUrl: string,
  deps: { credits: CreditsStore; inference: InferenceStore },
): PrivateChat {
  const { credits, inference } = deps;
  const store = chatStore(database);
  const adapter = createMastraAdapter({ databaseUrl, instructions: GENERALIST_INSTRUCTIONS });

  let initialized: Promise<void> | undefined;
  type RunSubscriber = {
    onEvent: (event: ChatStreamEvent) => void;
    onClose?: () => void;
  };
  type Run = {
    userId: string;
    title?: string;
    cycleId?: string;
    status: Status;
    messages: ChatMessage[];
    context?: ContextStage;
    unattachedContexts: ContextStage[];
    fallbackModel?: AnswerTrace;
    done?: Promise<void>;
    limited: boolean;
    stopRequested: boolean;
    stop: () => void;
    subscribers: Set<RunSubscriber>;
  };
  const runs = new Map<string, Run>();
  const turnCompleteListeners = new Set<(event: TurnCompleteEvent) => void | Promise<void>>();

  function emitDelta(run: Run, delta: ChatDelta) {
    for (const sub of run.subscribers) sub.onEvent({ event: 'delta', data: delta });
  }

  function handleCreditExhaustion(run: Run, settlement: StepSettlement) {
    if (!settlement.exhausted) return;
    if (!run.limited) {
      run.limited = true;
      emitDelta(run, { type: 'status', status: 'limited' });
    }
    for (const other of runs.values()) {
      if (other !== run && other.userId === run.userId && other.cycleId === settlement.cycleId && other.status === 'running') {
        if (!other.limited) {
          other.limited = true;
          emitDelta(other, { type: 'status', status: 'limited' });
        }
        other.stop();
      }
    }
  }

  // Serialize admission and variant selection before the first asynchronous operation.
  const admitting = new Set<string>();
  const inflightCreates = createKeyedMap<ReturnType<PrivateChat['createAndSend']>>();
  const deleted = new Set<string>();

  const readers = new Map<string, number>();
  const purging = new Set<string>();
  const activePurges = new Set<Promise<void>>();
  let closing = false;
  let activeLists = 0;
  let retentionTimer: ReturnType<typeof setInterval> | undefined;

  async function purge() {
    if (closing) return;
    // Only purge after all in-flight readers/admissions and the generation have released the root.
    const pending = await store.listPendingDeletions();
    for (const { id, userId, discardedStatus, discardedAt } of pending) {
      if (activeLists || purging.has(id) || admitting.has(id) || readers.has(id)) continue;
      const run = runs.get(id);
      if (run) {
        run.stop();
        continue;
      }
      purging.add(id);
      try {
        const conv = await store.getConversation(userId, id);
        const variantIds = await store.listVariantIds(id);
        const threadIds = [...new Set([id, ...(conv?.variantIds ?? []), ...variantIds])];
        const existingThreads = new Set((await adapter.listThreads(userId)).map((t) => t.id));
        await adapter.purgeThreads(threadIds.filter((tid) => existingThreads.has(tid)));
        if (discardedStatus) {
          await store.purgeConversation(id);
          const expired = !discardedAt || Date.now() - discardedAt.getTime() >= 60_000;
          if (expired) {
            await store.completePurge(id);
            deleted.delete(id);
          }
        } else {
          await store.completePurge(id);
          deleted.delete(id);
        }
      } catch {
        console.error('Private conversation purge will retry');
      } finally {
        purging.delete(id);
      }
    }
  }

  function schedulePurge() {
    if (closing) return;
    const job = purge()
      .catch(() => {
        console.error('Private conversation purge will retry');
      })
      .finally(() => {
        activePurges.delete(job);
      });
    activePurges.add(job);
  }

  function init() {
    return (initialized ??= (async () => {
      await adapter.init();
      const pending = await store.listPendingDeletions();
      for (const row of pending) deleted.add(row.id);
      await purge();
      retentionTimer = setInterval(schedulePurge, 60_000);
      retentionTimer.unref();
    })());
  }

  function releaseReader(id: string) {
    const count = readers.get(id)! - 1;
    if (count) readers.set(id, count);
    else readers.delete(id);
    if (deleted.has(id)) schedulePurge();
  }

  async function own(
    userId: string,
    id: string,
  ): Promise<{ conversation: ConversationRecord; thread: AdapterThread } | undefined> {
    await init();
    if (deleted.has(id)) return;
    readers.set(id, (readers.get(id) ?? 0) + 1);
    try {
      const conversation = await store.getConversation(userId, id);
      if (!conversation || deleted.has(id)) return undefined;
      const thread = await adapter.getThread(id);
      if (!thread || thread.resourceId !== userId || deleted.has(id)) return undefined;
      return { conversation, thread };
    } finally {
      releaseReader(id);
    }
  }

  async function resetPreferredModel(conversationId: string) {
    await store.updateConversation(conversationId, {
      preferredModel: (await inference.selectChatRoute())?.id ?? '',
    });
  }

  async function findThreadByRequest(userId: string, requestId: string): Promise<string | undefined> {
    const existingId = await store.findThreadByRequest(userId, requestId);
    return existingId && !deleted.has(existingId) ? existingId : undefined;
  }

  async function variants(userId: string, variantIds: string[]): Promise<Variant[]> {
    const threads = await adapter.listThreads(userId);
    const byId = new Map(threads.map((t) => [t.id, t]));
    return variantIds.flatMap((id) => {
      const thread = byId.get(id);
      return thread ? [{ id: thread.id, title: thread.title }] : [];
    });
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
    history: AdapterMessage[];
  };

  async function admitTurn(
    userId: string,
    content: string,
    requestedModel: string | undefined,
    messages: AdapterMessage[],
    sourceCheckpoint?: CondensationCheckpoint,
  ): Promise<
    | { ok: true; admission: Admission }
    | { ok: false; status: 'limited' | 'unavailable' | 'context_incompatible'; resetPreference: boolean }
  > {
    const step = await credits.startStep(userId);
    if (!step) return { ok: false, status: 'limited', resetPreference: false };
    const selectedRoute = await inference.selectChatRoute(requestedModel);
    const knownPreference = selectedRoute
      ? { id: selectedRoute.id, routeId: selectedRoute.id }
      : await inference.knownPreference(requestedModel);
    const history = messages.filter((m) => m.isVisible);
    const contextHistory: ConversationMessage[] = history.map((message) => ({
      id: message.id,
      role: message.role as 'user' | 'assistant',
      text: message.text,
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

    return {
      ok: false,
      status: sawContextIncompatible ? 'context_incompatible' : 'unavailable',
      resetPreference: true,
    };
  }

  async function startRun(params: {
    id: string;
    userId: string;
    content: string;
    options: Pick<SendOptions, 'requestId'>;
    conversation: ConversationRecord;
    currentSession: MastraSessionHandle;
    pinCheckThreadId: string;
    admission: Admission;
    firstTurn: boolean;
  }) {
    const { id, userId, content, options, conversation, currentSession, pinCheckThreadId, admission, firstTurn } = params;
    const {
      primary,
      knownPreference,
      route: approvedRoute,
      resolved: approvedResolved,
      auxiliary,
      resolvedAuxiliary,
      plan,
      history,
    } = admission;
    const variantId = conversation.activeVariantId;
    const abort = new AbortController();
    const storedVariant = await store.getVariant(variantId);
    const unattachedContexts = storedVariant?.unattachedContexts ?? [];
    const initialTrace = routeTrace(approvedResolved);
    const run: Run = {
      userId,
      limited: false,
      stopRequested: false,
      status: 'running',
      messages: history.map(toChatMessage),
      unattachedContexts,
      fallbackModel: primary ? undefined : initialTrace,
      stop: () => {
        if (!closing && !run.stopRequested && !run.limited && !deleted.has(id)) {
          emitDelta(run, { type: 'status', status: 'stopped' });
        }
        run.stopRequested = true;
        abort.abort();
        currentSession.abort();
      },
      subscribers: new Set(),
    };
    const rootThread = await adapter.getThread(pinCheckThreadId);
    let initialTitle = rootThread?.title;
    if (!run.messages.some((message) => message.role === 'user') && !rootThread?.titlePinned) {
      initialTitle = content.trim().replace(/\s+/g, ' ').slice(0, 72);
      await currentSession.rename(initialTitle, false);
    }
    run.title = initialTitle;

    // Record admission durably before inference, so a replay after process death never starts another run.
    const acceptedRequestIds = options.requestId
      ? [...conversation.acceptedRequestIds, options.requestId]
      : conversation.acceptedRequestIds;
    await store.updateConversation(id, {
      preferredModel: knownPreference?.id ?? approvedRoute.id,
      acceptedRequestIds,
    });
    await store.updateVariant(variantId, {
      runStatus: 'running',
      rejectedDraft: content,
      fallbackModel: run.fallbackModel ?? null,
    });

    runs.set(id, run);
    if (deleted.has(id)) run.stop();

    const outcome: { reason: Status; technicalFailure: boolean } = { reason: 'error', technicalFailure: false };
    const originalIds = new Set(run.messages.map((message) => message.id));
    let inputPersisted = false;
    let attempted = false;
    let activeAttempt: StepAttempt | undefined;
    const stepSettlements: Promise<StepSettlement>[] = [];
    let lastSettlement: StepSettlement | undefined;
    let lastError: InferenceError | undefined;
    let assembledPrompt: PromptMessage[] = plan.prompt;

    const unsubscribe = currentSession.subscribe((event) => {
      if (event.type === 'message_start' && event.message.isVisible) {
        const message = toChatMessage(event.message);
        if (message.role === 'assistant') {
          const trace = activeAttempt?.trace ?? initialTrace;
          message.model = trace;
          message.fallback = activeAttempt ? activeAttempt.fallback : !primary;
          message.context = run.context;
        }
        if (!run.messages.some((prior) => prior.id === message.id)) {
          run.messages.push(message);
          emitDelta(run, { type: 'message_added', message: { ...message } });
        }
      }
      if (event.type === 'text_delta') {
        const message = run.messages.find((m) => m.id === event.messageId);
        if (message) {
          message.text += event.delta;
          emitDelta(run, { type: 'text_delta', messageId: event.messageId, delta: event.delta });
        }
      }
      if (event.type === 'tool_input_start') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, toolName: event.toolName, phase: 'input_start', ...(event.title ? { title: event.title } : {}) });
      }
      if (event.type === 'tool_input_delta') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, ...(event.toolName ? { toolName: event.toolName } : {}), phase: 'input_delta', data: event.argsTextDelta });
      }
      if (event.type === 'tool_input_end') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, phase: 'input_end' });
      }
      if (event.type === 'tool_start') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, toolName: event.toolName, phase: 'start', ...(event.title ? { title: event.title } : {}), data: event.args });
      }
      if (event.type === 'tool_update') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, phase: 'update', data: event.partialResult });
      }
      if (event.type === 'tool_end') {
        emitDelta(run, { type: 'tool_progress', toolCallId: event.toolCallId, phase: 'end', data: event.result, isError: event.isError });
      }
      if (event.type === 'tool_approval_required') {
        emitDelta(run, { type: 'tool_approval', toolCallId: event.toolCallId, toolName: event.toolName, phase: 'required', args: event.args });
      }
      if (event.type === 'tool_suspended') {
        emitDelta(run, { type: 'tool_approval', toolCallId: event.toolCallId, toolName: event.toolName, phase: 'suspended', args: event.args, suspendPayload: event.suspendPayload });
      }
      if (event.type === 'tool_suspension_cancelled') {
        emitDelta(run, { type: 'tool_approval', toolCallId: event.toolCallId, toolName: event.toolName, phase: 'cancelled', reason: event.reason });
      }
      if (event.type === 'error' && !run.stopRequested) outcome.technicalFailure = true;
      if (event.type === 'agent_end') {
        outcome.reason =
          event.reason === 'complete' ? 'complete' : event.reason === 'aborted' ? 'stopped' : 'error';
      }
    });

    run.done = (async () => {
      try {
        if (plan.condensation.needed && auxiliary && resolvedAuxiliary) {
          const preCheck = await credits.startStep(userId);
          if (!preCheck) {
            outcome.reason = 'limited';
            return;
          }
          if (abort.signal.aborted) {
            outcome.reason = 'stopped';
            return;
          }
          let auxAttempt: StepAttempt | undefined;
          let auxSettledPromise: Promise<StepSettlement> | undefined;
          let auxError: InferenceError | undefined;
          const condensationModel = createStepLanguageModel(inference, {
            name: 'gaia-condensation',
            userId,
            usage: 'condensation',
            routeId: auxiliary.id,
            stepAbortSignal: abort.signal,
            blockAfterAnySettlement: true,
            onAttempt: (attempt) => {
              auxAttempt = attempt;
              run.cycleId = attempt.cycleId;
            },
            onDisable: () => run.stop(),
            onSettled: (settlement) => {
              run.cycleId = undefined;
              handleCreditExhaustion(run, settlement);
            },
            recordSettlement: (settled) => {
              auxSettledPromise = settled;
            },
            setLastError: (error) => {
              auxError = error;
            },
          });

          let auxSettlement: StepSettlement | undefined;
          try {
            const evictedIds = new Set(plan.condensation.newlyEvictedMessages.map((message) => message.id));
            const newlyEvictedDbMessages = history.filter((message) => evictedIds.has(message.id)).map((m) => m.raw);
            const result = await runIncrementalCondensation({
              model: [{ model: condensationModel, maxRetries: 0 }],
              previousSummary: plan.condensation.previousSummary,
              newlyEvictedMessages: newlyEvictedDbMessages,
              nextCondensedThroughMessageId: plan.condensation.nextCondensedThroughMessageId,
              abortSignal: abort.signal,
            });
            if (auxSettledPromise) auxSettlement = await auxSettledPromise;
            if (
              auxSettlement?.substituted ||
              auxSettlement?.technicalFailure ||
              !result.summary ||
              abort.signal.aborted ||
              run.stopRequested
            ) {
              outcome.reason = abort.signal.aborted || run.stopRequested ? 'stopped' : 'error';
              return;
            }
            const hasUsage =
              Boolean(auxSettlement?.weightedMicrocredits) ||
              Boolean(result.usage?.inputTokens || result.usage?.outputTokens);
            if (!hasUsage) {
              outcome.reason = 'error';
              return;
            }
            const auxTrace = auxSettlement?.trace ?? auxAttempt!.trace;
            run.context = { id: auxAttempt!.eventId, summary: result.summary, model: auxTrace };
            // Completed auxiliary results are user-visible even if there is
            // no conversational answer. Never reuse these artifacts as memory.
            run.unattachedContexts = [...run.unattachedContexts, run.context];
            emitDelta(run, { type: 'context_stage', context: run.context });
            await store.updateVariant(variantId, {
              unattachedContexts: run.unattachedContexts,
              checkpoint: {
                summary: result.summary,
                condensedThroughMessageId: result.condensedThroughMessageId,
              },
            });
            const finalized = finalizePromptWithSummary({
              systemInstructions: GENERALIST_INSTRUCTIONS,
              currentRequest: content,
              summary: result.summary,
              recentMessages: plan.condensation.recentMessages,
              chatLimits: {
                contextWindow: approvedResolved.contextWindow,
                maxOutputTokens: approvedResolved.maxOutputTokens,
              },
            });
            if (!finalized.ok) {
              outcome.reason = 'context_incompatible';
              await resetPreferredModel(id);
              return;
            }
            assembledPrompt = finalized.prompt;
            if (auxSettlement?.exhausted) {
              outcome.reason = 'limited';
              return;
            }
          } catch (error) {
            if (auxSettledPromise && !auxSettlement) {
              auxSettlement = await auxSettledPromise.catch(() => undefined);
            }
            if (auxError?.kind === 'credits_exhausted' || auxSettlement?.exhausted) {
              outcome.reason = 'limited';
              return;
            }
            if (auxError?.kind === 'context_incompatible') {
              outcome.reason = 'context_incompatible';
              await resetPreferredModel(id);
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
        if (!preCheck) {
          outcome.reason = 'limited';
          return;
        }
        if (run.stopRequested) {
          outcome.reason = 'stopped';
          return;
        }

        const inferenceBinding: StepLanguageModelBinding = {
          name: 'gaia-inference',
          userId,
          usage: 'chat',
          routeId: approvedRoute.id,
          initialFallback: !primary,
          stepAbortSignal: abort.signal,
          onAttempt: async (attempt) => {
            activeAttempt = attempt;
            run.cycleId = attempt.cycleId;
            if (attempt.fallback) {
              run.fallbackModel = attempt.trace;
              emitDelta(run, { type: 'fallback_model', fallbackModel: attempt.trace });
              await store.updateVariant(variantId, { fallbackModel: run.fallbackModel });
            }
          },
          onDisable: () => run.stop(),
          onSettled: (settlement) => {
            lastSettlement = settlement;
            run.cycleId = undefined;
            handleCreditExhaustion(run, settlement);
          },
          recordSettlement: (promise) => {
            stepSettlements.push(promise);
          },
          setLastError: (error) => {
            lastError = error;
          },
          setAttempted: () => {
            attempted = true;
          },
        };

        try {
          await currentSession.sendMessage(content, {
            threadId: variantId,
            userId,
            originalIds,
            assembledPrompt,
            maxOutputTokens: resolveContextBudget(approvedResolved).maxOutputTokens,
            createLanguageModel: () => createStepLanguageModel(inference, inferenceBinding),
            onInputPersisted: () => {
              inputPersisted = true;
            },
          });
        } catch {
          if (!run.stopRequested) outcome.reason = 'error';
        }

        if (stepSettlements.length) {
          const settlements = await Promise.all(stepSettlements);
          lastSettlement = settlements.at(-1);
        }

        if (lastError?.kind === 'unavailable' || lastError?.kind === 'context_incompatible') {
          if (run.stopRequested) {
            outcome.reason = 'stopped';
            return;
          }
          await currentSession.rollbackRejectedMessages(originalIds);
          outcome.reason = lastError.kind === 'context_incompatible' ? 'context_incompatible' : 'unavailable';
          await resetPreferredModel(id);
          await store.updateVariant(variantId, { rejectedDraft: content });
          return;
        }
        if (lastError?.kind === 'model_substituted' || lastSettlement?.substituted) {
          outcome.reason = 'error';
          return;
        }

        const stopped =
          (run.stopRequested || lastSettlement?.aborted) &&
          !outcome.technicalFailure &&
          outcome.reason !== 'complete';
        if (stopped) {
          outcome.reason = 'stopped';
          run.cycleId = undefined;
          // abort() can release sendMessage before Mastra flushes the partial.
          // Stream IDs differ from storage IDs: do not manufacture a second message.
          const partial = run.messages.find((message) => message.role === 'assistant' && !originalIds.has(message.id))?.text;
          if (partial) {
            await currentSession.waitForPartialAssistant(originalIds, partial);
          }
        }

        const persisted = await currentSession.listActiveMessages();
        const answers = persisted.filter((message) => message.role === 'assistant' && !originalIds.has(message.id));
        if (outcome.reason === 'complete' && !answers.length) outcome.reason = 'error';
        if (attempted && answers.length && activeAttempt) {
          const finalTrace = lastSettlement?.trace ?? activeAttempt.trace;
          await adapter.updateAssistantMessagesMetadata(
            answers.map((message) => ({
              raw: message.raw,
              model: finalTrace,
              fallback: activeAttempt!.fallback,
              context: run.context,
            })),
          );
        }
        const variantPatch: Parameters<typeof store.updateVariant>[1] = {};
        if (answers.length && run.context) {
          run.unattachedContexts = run.unattachedContexts.filter((stage) => stage.id !== run.context?.id);
          variantPatch.unattachedContexts = run.unattachedContexts;
        }
        if (lastSettlement?.generationId) {
          variantPatch.lastGenerationId = lastSettlement.generationId;
        }
        if (Object.keys(variantPatch).length > 0) {
          await store.updateVariant(variantId, variantPatch);
        }
        run.cycleId = undefined;
        if (
          (lastSettlement?.exhausted || lastError?.kind === 'credits_exhausted') &&
          (outcome.reason === 'complete' || outcome.reason === 'stopped' || lastError?.kind === 'credits_exhausted')
        ) {
          outcome.reason = 'limited';
        }
      } catch {
        if (outcome.reason !== 'context_incompatible' && outcome.reason !== 'limited') outcome.reason = 'error';
      } finally {
        try {
          const alreadyDeleted = deleted.has(id);
          const status = run.limited && outcome.reason !== 'error' ? 'limited' : outcome.reason;
          const visible = (await currentSession.listActiveMessages()).filter((m) => m.isVisible);
          const hasVisibleMessages = visible.length > 0;
          let wasDiscarded = false;
          let terminalView: ThreadView | undefined;
          if (alreadyDeleted) {
            for (const sub of run.subscribers) sub.onClose?.();
            run.subscribers.clear();
          } else if (firstTurn && !hasVisibleMessages) {
            wasDiscarded = true;
            await store.markPendingDeletion(userId, [id], { discarded: { status, draft: content } });
            deleted.add(id);
            terminalView = {
              id,
              status,
              messages: [],
              variantId: id,
              variants: [],
              unattachedContexts: [],
              draft: content,
              discarded: true,
            };
          } else {
            await store.updateVariant(variantId, {
              runStatus: status,
              ...(inputPersisted && outcome.reason !== 'unavailable' && outcome.reason !== 'context_incompatible'
                ? { rejectedDraft: null }
                : {}),
            });
            const persistedConv = await store.getConversation(userId, id);
            const persistedVariant = await store.getVariant(variantId);
            const persistedRoot = await adapter.getThread(id);
            const availableVariants = persistedConv ? await variants(userId, persistedConv.variantIds) : [];
            terminalView = {
              id,
              title: persistedRoot?.title ?? run.title,
              preferredModel: persistedConv?.preferredModel,
              status,
              variantId,
              variants: availableVariants,
              messages: visible.map(toChatMessage),
              unattachedContexts: persistedVariant?.unattachedContexts ?? [],
              draft: persistedVariant?.rejectedDraft,
              fallbackModel: persistedVariant?.fallbackModel,
            };
          }

          if (turnCompleteListeners.size > 0) {
            const newVisible = visible.filter((m) => !originalIds.has(m.id));
            const userMsg = newVisible.find((m) => m.isUser);
            const assistantMsg = newVisible.find((m) => m.role === 'assistant');
            const payload: TurnCompleteEvent = {
              conversationId: id,
              variantId,
              userId,
              status,
              userMemoryEnabled: conversation.userMemoryEnabled,
              discarded: wasDiscarded,
              ...(userMsg ? { userMessage: { id: userMsg.id, text: userMsg.text } } : {}),
              ...(assistantMsg ? { assistantMessage: { id: assistantMsg.id, text: assistantMsg.text } } : {}),
            };
            for (const listener of turnCompleteListeners) {
              try {
                await listener(payload);
              } catch (error) {
                console.error('Private chat onTurnComplete hook failed', error);
              }
            }
          }

          run.status = status;
          if (terminalView) {
            for (const sub of run.subscribers) sub.onEvent({ event: 'snapshot', data: terminalView });
            run.subscribers.clear();
          }
        } finally {
          unsubscribe();
          if (runs.get(id) === run) runs.delete(id);
          if (deleted.has(id)) schedulePurge();
        }
      }
    })().catch(() => {
      /* The run's terminal state is already set; no unhandled rejection. */
    });
    return 'accepted' as const;
  }

  async function readDiscardedView(userId: string, id: string): Promise<ThreadView | undefined> {
    const discarded = await store.getDiscarded(userId, id);
    if (!discarded) return undefined;
    return {
      id,
      status: discarded.status,
      messages: [],
      variantId: id,
      variants: [],
      unattachedContexts: [],
      draft: discarded.draft,
      discarded: true,
    };
  }

  function resolveStoredStatus(priorStatus: Status | undefined): Status {
    if (priorStatus === 'running') return 'error';
    if (
      priorStatus === 'stopped' ||
      priorStatus === 'limited' ||
      priorStatus === 'error' ||
      priorStatus === 'unavailable' ||
      priorStatus === 'context_incompatible'
    ) {
      return priorStatus;
    }
    return 'complete';
  }

  function snapshotLiveRun(
    id: string,
    title: string | undefined,
    conversation: ConversationRecord,
    availableVariants: Variant[],
    live: Run,
  ): ThreadView {
    return {
      id,
      title: live.title ?? title,
      preferredModel: conversation.preferredModel,
      status: live.status,
      variantId: conversation.activeVariantId,
      variants: availableVariants,
      messages: live.messages.map((m) => ({ ...m })),
      context: live.context,
      unattachedContexts: [...live.unattachedContexts],
      fallbackModel: live.fallbackModel,
    };
  }

  async function inspectThread(
    userId: string,
    id: string,
    includeDiscarded: boolean,
    subscribeToLive?: RunSubscriber,
  ): Promise<{ view: ThreadView; liveRun?: Run } | undefined> {
    const fallbackDiscarded = async (): Promise<{ view: ThreadView } | undefined> => {
      if (!includeDiscarded) return undefined;
      const view = await readDiscardedView(userId, id);
      return view ? { view } : undefined;
    };
    const owned = await own(userId, id);
    if (!owned || deleted.has(id)) return fallbackDiscarded();
    readers.set(id, (readers.get(id) ?? 0) + 1);
    try {
      const conversation = await store.getConversation(userId, id);
      if (!conversation || deleted.has(id)) return await fallbackDiscarded();
      const variantId = conversation.activeVariantId;
      const currentSession = await adapter.openSession(userId, variantId);
      const availableVariants = await variants(userId, conversation.variantIds);
      const live = runs.get(id);
      if (live?.status === 'running') {
        if (deleted.has(id)) return await fallbackDiscarded();
        const view = snapshotLiveRun(id, owned.thread.title, conversation, availableVariants, live);
        if (subscribeToLive) live.subscribers.add(subscribeToLive);
        return { view, liveRun: live };
      }
      // A terminal status is published after Mastra persists the response. Read in
      // that order so a settlement cannot pair a terminal state with older messages.
      const variant = await store.getVariant(variantId);
      const messages = (await currentSession.listActiveMessages()).filter((m) => m.isVisible).map(toChatMessage);
      if (deleted.has(id)) return await fallbackDiscarded();
      return {
        view: {
          id,
          title: owned.thread.title,
          preferredModel: conversation.preferredModel,
          status: resolveStoredStatus(variant?.runStatus),
          variantId,
          variants: availableVariants,
          messages,
          unattachedContexts: variant?.unattachedContexts ?? [],
          draft: variant?.rejectedDraft,
          fallbackModel: variant?.fallbackModel,
        },
      };
    } finally {
      releaseReader(id);
    }
  }

  return {
    start: init,

    onTurnComplete(listener) {
      turnCompleteListeners.add(listener);
      return () => {
        turnCompleteListeners.delete(listener);
      };
    },

    async abortUser(userId: string) {
      await init();
      const work = [...runs.values()].flatMap((run) => {
        if (run.userId !== userId) return [];
        run.stop();
        return run.done ? [run.done] : [];
      });
      await Promise.allSettled(work);
    },

    async list(userId: string, query = '') {
      await init();
      activeLists++;
      try {
        const conversations = await store.listConversations(userId);
        const byId = new Map(conversations.filter((c) => !deleted.has(c.id)).map((c) => [c.id, c]));
        const threads = await adapter.listThreads(userId);
        const threadById = new Map(threads.map((t) => [t.id, t]));
        const needle = query.trim().toLocaleLowerCase();
        const result: { id: string; title?: string; updatedAt: string; snippet?: string }[] = [];
        for (const thread of threads) {
          const conv = byId.get(thread.id);
          if (!conv || deleted.has(conv.id)) continue;
          let match = !needle || (thread.title ?? '').toLocaleLowerCase().includes(needle);
          let snippet: string | undefined;
          if (needle) {
            for (const variantId of conv.variantIds) {
              const variantThread = threadById.get(variantId);
              if ((variantThread?.title ?? '').toLocaleLowerCase().includes(needle)) match = true;
              const messages = await adapter.listThreadMessages(variantId, userId);
              for (const message of messages.filter((m) => m.isVisible)) {
                const text = message.text;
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
          if (match && !deleted.has(thread.id)) {
            result.push({
              id: thread.id,
              title: thread.title,
              updatedAt: thread.updatedAt.toISOString(),
              ...(snippet ? { snippet } : {}),
            });
          }
        }
        return result.filter((thread) => !deleted.has(thread.id));
      } finally {
        activeLists--;
        if (deleted.size) schedulePurge();
      }
    },

    async rename(userId, id, title) {
      if (!(await own(userId, id)) || deleted.has(id)) return 'not_found';
      if (admitting.has(id) || runs.has(id)) return 'busy';
      admitting.add(id);
      try {
        const rootSession = await adapter.openSession(userId, id);
        await rootSession.rename(title, true);
        return deleted.has(id) ? 'not_found' : 'accepted';
      } finally {
        admitting.delete(id);
        if (deleted.has(id)) schedulePurge();
      }
    },

    async remove(userId, id) {
      await init();
      const targets = id
        ? (await own(userId, id))
          ? [id]
          : []
        : (await store.listConversations(userId)).filter((c) => !deleted.has(c.id)).map((c) => c.id);
      if (id && !targets.length) return false;
      for (const target of targets) deleted.add(target);
      try {
        await store.markPendingDeletion(userId, targets);
      } catch (error) {
        for (const target of targets) deleted.delete(target);
        throw error;
      }
      const work = targets.flatMap((target) => {
        const run = runs.get(target);
        if (!run) return [];
        run.stop();
        return run.done ? [run.done] : [];
      });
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
          const claimed = await store.claimThreadRequest(userId, options.requestId, id);
          if (!claimed) {
            const existingId = await findThreadByRequest(userId, options.requestId);
            if (existingId) return { status: 'accepted', id: existingId };
            await store.reclaimThreadRequest(userId, options.requestId, id);
          }
        }
        admitting.add(id);
        try {
          const rootSession = await adapter.openSession(userId, id);
          await store.createConversation({
            id,
            userId,
            activeVariantId: id,
            variantIds: [id],
            initialStatus: 'running',
            rejectedDraft: content,
          });
          const conversation = (await store.getConversation(userId, id))!;
          await startRun({
            id,
            userId,
            content,
            options,
            conversation,
            currentSession: rootSession,
            pinCheckThreadId: id,
            admission: decision.admission,
            firstTurn: true,
          });
          return { status: 'accepted', id };
        } catch (error) {
          if (options.requestId) {
            await store.releaseThreadRequest(userId, options.requestId, id).catch(() => {});
          }
          throw error;
        } finally {
          admitting.delete(id);
          if (deleted.has(id)) schedulePurge();
        }
      };
      if (!options.requestId) return execute();
      const requestId = options.requestId;
      const inflight = inflightCreates.get(userId, requestId);
      if (inflight) return inflight;
      const work = execute().finally(() => {
        if (inflightCreates.get(userId, requestId) === work) inflightCreates.delete(userId, requestId);
      });
      inflightCreates.set(userId, requestId, work);
      return work;
    },

    async read(userId: string, id: string, options?: { includeDiscarded?: boolean }) {
      const result = await inspectThread(userId, id, Boolean(options?.includeDiscarded));
      return result?.view;
    },

    async subscribe(
      userId: string,
      id: string,
      onEvent: (event: ChatStreamEvent) => void,
      onClose?: () => void,
    ): Promise<ChatSubscription | undefined> {
      const subscriber: RunSubscriber = { onEvent, onClose };
      const result = await inspectThread(userId, id, true, subscriber);
      if (!result) return undefined;
      return {
        initial: result.view,
        unsubscribe: () => {
          result.liveRun?.subscribers.delete(subscriber);
        },
        acknowledgeDiscarded: async () => {
          await store.consumeDiscarded(userId, id);
          schedulePurge();
        },
      };
    },

    async selectVariant(userId, id, variantId) {
      const owned = await own(userId, id);
      if (!owned || deleted.has(id)) return 'not_found';
      if (admitting.has(id) || runs.has(id)) return 'busy';
      admitting.add(id);
      try {
        const conversation = await store.getConversation(userId, id);
        if (!conversation || !conversation.variantIds.includes(variantId)) return 'not_found';
        await store.updateConversation(id, { activeVariantId: variantId });
        return 'accepted';
      } finally {
        admitting.delete(id);
        if (deleted.has(id)) schedulePurge();
      }
    },

    async send(userId: string, id: string, content: string, options: SendOptions = {}) {
      const owned = await own(userId, id);
      if (!owned || deleted.has(id)) return 'not_found';
      if (admitting.has(id)) return 'busy';
      admitting.add(id);
      try {
        const conversation = await store.getConversation(userId, id);
        if (!conversation) return 'not_found';
        const { activeVariantId: variantId, acceptedRequestIds } = conversation;
        if (options.requestId && acceptedRequestIds.includes(options.requestId)) return 'accepted';
        if (options.variantId && options.variantId !== variantId) return 'busy';
        if (runs.get(id)?.status === 'running') return 'busy';
        const requested = options.model ?? (conversation.preferredModel || undefined);
        let currentSession = await adapter.openSession(userId, variantId);
        const sourceVariant = await store.getVariant(variantId);
        const sourceCheckpoint = sourceVariant?.checkpoint;
        let messages = await currentSession.listActiveMessages();
        let prefix: string[] | undefined;
        if (options.editId || options.regenerateId) {
          const target = messages.findIndex((message) => message.id === (options.editId ?? options.regenerateId));
          if (target < 0 || (options.editId ? !messages[target].isUser : messages[target].role !== 'assistant')) {
            return 'invalid_request';
          }
          let prefixEnd = target;
          if (options.regenerateId) {
            while (prefixEnd >= 0 && !messages[prefixEnd].isUser) prefixEnd--;
            if (prefixEnd < 0) return 'invalid_request';
            content = messages[prefixEnd].text;
          }
          messages = messages.slice(0, prefixEnd);
          prefix = messages.map((message) => message.id);
        }
        const effectiveCheckpoint = prefix
          ? inheritCondensationCheckpoint(sourceCheckpoint, prefix)
          : sourceCheckpoint;
        const decision = await admitTurn(userId, content, requested, messages, effectiveCheckpoint);
        if (!decision.ok) {
          if (decision.status !== 'limited') {
            if (decision.resetPreference) await resetPreferredModel(id);
            await store.updateVariant(variantId, {
              rejectedDraft: content,
              fallbackModel: null,
              runStatus: decision.status,
            });
          }
          return decision.status;
        }
        let { admission } = decision;
        if (prefix) {
          // Mastra copies only the canonical prefix; do not create variants for
          // requests that fail compatibility or catalogue admission.
          const branchId = randomUUID();
          const branch = await adapter.cloneBranch({
            userId,
            sourceThreadId: variantId,
            newThreadId: branchId,
            messageIds: prefix,
          });
          currentSession = await adapter.openSession(userId, branch.threadId);
          const inheritedCheckpoint = inheritCondensationCheckpoint(
            sourceCheckpoint,
            prefix,
            (oldId) => branch.messageIdMap?.[oldId],
          );
          await store.createVariant({
            id: branch.threadId,
            conversationId: id,
            runStatus: 'running',
            checkpoint: inheritedCheckpoint,
          });
          if (admission.plan.condensation.needed && branch.messageIdMap) {
            admission.plan = {
              ...admission.plan,
              condensation: {
                ...admission.plan.condensation,
                newlyEvictedMessages: admission.plan.condensation.newlyEvictedMessages.map((message) => ({
                  ...message,
                  id: branch.messageIdMap![message.id] ?? message.id,
                })),
                nextCondensedThroughMessageId:
                  branch.messageIdMap[admission.plan.condensation.nextCondensedThroughMessageId] ??
                  admission.plan.condensation.nextCondensedThroughMessageId,
                recentMessages: admission.plan.condensation.recentMessages.map((message) => ({
                  ...message,
                  id: branch.messageIdMap![message.id] ?? message.id,
                })),
              },
            };
          }
          conversation.activeVariantId = branch.threadId;
          conversation.variantIds = [...conversation.variantIds, branch.threadId];
          await store.updateConversation(id, {
            activeVariantId: conversation.activeVariantId,
            variantIds: conversation.variantIds,
          });
          admission = {
            ...admission,
            history: (await currentSession.listActiveMessages()).filter((m) => m.isVisible),
          };
        }
        return await startRun({
          id,
          userId,
          content,
          options,
          conversation,
          currentSession,
          pinCheckThreadId: variantId,
          admission,
          firstTurn: false,
        });
      } finally {
        admitting.delete(id);
        if (deleted.has(id)) schedulePurge();
      }
    },

    async close() {
      closing = true;
      clearInterval(retentionTimer);
      for (const run of runs.values()) run.stop();
      await Promise.allSettled([...runs.values()].flatMap((run) => (run.done ? [run.done] : [])));
      await Promise.allSettled([...activePurges]);
      await adapter.close();
    },

    async stop(userId: string, id: string) {
      if (!(await own(userId, id))) return false;
      const run = runs.get(id);
      if (run?.status === 'running') run.stop();
      return true;
    },
  };
}
