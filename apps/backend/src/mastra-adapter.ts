import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Agent } from '@mastra/core/agent';
import {
  AgentController,
  type AgentControllerEvent,
  type MastraDBMessage,
  type TokenUsage,
} from '@mastra/core/agent-controller';
import type { MastraModelConfig } from '@mastra/core/llm';
import type { InputProcessor, ProcessLLMRequestArgs } from '@mastra/core/processors';
import { RequestContext } from '@mastra/core/request-context';
import { mastraDBMessageToSignal } from '@mastra/core/signals';
import { MastraCompositeStore } from '@mastra/core/storage';
import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import type { AnswerTrace, ContextStage } from './chat-store.js';
import type { PromptMessage } from './conversation-context.js';

export type AdapterMessage = {
  id: string;
  role: string;
  text: string;
  isUser: boolean;
  isVisible: boolean;
  model?: AnswerTrace;
  fallback?: boolean;
  context?: ContextStage;
  raw: MastraDBMessage;
};

export type AdapterThread = {
  id: string;
  resourceId?: string;
  title?: string;
  updatedAt: Date;
  titlePinned?: boolean;
};

export type MastraAdapterEvent =
  | { type: 'message_start'; message: AdapterMessage }
  | { type: 'text_delta'; messageId: string; delta: string }
  | { type: 'reasoning_delta'; messageId: string; index: number; delta: string }
  | { type: 'message_end'; messageId: string }
  | { type: 'usage_update'; usage: TokenUsage; total?: TokenUsage }
  | {
      type: 'error';
      error: Error;
      finishReason?: string;
      errorType?: string;
      retryable?: boolean;
      retryDelay?: number;
      retryAttempt?: number;
      maxRetries?: number;
    }
  | { type: 'agent_end'; reason: 'complete' | 'aborted' | 'error' | 'suspended'; abortReason?: string }
  | { type: 'tool_start'; threadId?: string; toolCallId: string; toolName: string; args: unknown; title?: string }
  | { type: 'tool_input_start'; threadId?: string; toolCallId: string; toolName: string; title?: string; messageId?: string }
  | { type: 'tool_input_delta'; threadId?: string; toolCallId: string; argsTextDelta: unknown; toolName?: string; messageId?: string }
  | { type: 'tool_input_end'; threadId?: string; toolCallId: string; messageId?: string }
  | { type: 'tool_update'; threadId?: string; toolCallId: string; partialResult: unknown }
  | {
      type: 'tool_end';
      threadId?: string;
      toolCallId: string;
      result: unknown;
      isError: boolean;
      denied?: boolean;
      providerMetadata?: Record<string, unknown>;
    }
  | { type: 'tool_approval_required'; threadId?: string; toolCallId: string; toolName: string; args: unknown }
  | {
      type: 'tool_suspended';
      threadId?: string;
      toolCallId: string;
      toolName: string;
      args: unknown;
      suspendPayload: unknown;
      resumeSchema?: string;
      resourceId?: string;
      runId?: string;
    }
  | {
      type: 'tool_suspension_cancelled';
      threadId?: string;
      toolCallId: string;
      toolName: string;
      reason: string;
      resourceId?: string;
      runId?: string;
    };

export type TurnExecutionBinding = {
  threadId: string;
  userId: string;
  originalIds: Set<string>;
  assembledPrompt: PromptMessage[];
  maxOutputTokens: number;
  createLanguageModel: () => MastraModelConfig;
  onInputPersisted: () => void;
};

export function isUserDbMessage(message: MastraDBMessage): boolean {
  return message.role === 'user' || (message.role === 'signal' && mastraDBMessageToSignal(message).type === 'user');
}

export function isVisibleDbMessage(message: MastraDBMessage): boolean {
  return message.role === 'assistant' || isUserDbMessage(message);
}

export function projectDbMessage(message: MastraDBMessage): AdapterMessage {
  if (message.role === 'signal') {
    const signal = mastraDBMessageToSignal(message);
    const text =
      typeof signal.contents === 'string'
        ? signal.contents
        : signal.contents.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
    const isUser = signal.type === 'user';
    return {
      id: message.id,
      role: isUser ? 'user' : 'signal',
      text,
      isUser,
      isVisible: isUser,
      raw: message,
    };
  }
  const model = message.content.metadata?.gaiaModel as AnswerTrace | undefined;
  const fallback = message.content.metadata?.gaiaFallback ? true : undefined;
  const context = message.content.metadata?.gaiaContext as ContextStage | undefined;
  const text = message.content.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  return {
    id: message.id,
    role: message.role,
    text,
    isUser: message.role === 'user',
    isVisible: message.role === 'assistant' || message.role === 'user',
    ...(model !== undefined ? { model } : {}),
    ...(fallback ? { fallback: true } : {}),
    ...(context !== undefined ? { context } : {}),
    raw: message,
  };
}

/**
 * Translate raw Mastra `AgentControllerEvent` instances into the typed adapter
 * event stream consumed by the conversation harness.
 */
export function translateMastraEvent(event: AgentControllerEvent): MastraAdapterEvent | undefined {
  switch (event.type) {
    case 'message_start':
      return { type: 'message_start', message: projectDbMessage(event.message) };
    case 'message_update':
      if (event.event.type === 'text-delta') {
        return { type: 'text_delta', messageId: event.id, delta: event.event.delta };
      }
      if (event.event.type === 'reasoning-delta') {
        return { type: 'reasoning_delta', messageId: event.id, index: event.event.index, delta: event.event.delta };
      }
      return undefined;
    case 'message_end':
      return { type: 'message_end', messageId: event.id };
    case 'usage_update':
      return {
        type: 'usage_update',
        usage: event.usage,
        ...(event.total !== undefined ? { total: event.total } : {}),
      };
    case 'error':
      return {
        type: 'error',
        error: event.error,
        ...(event.finishReason !== undefined ? { finishReason: event.finishReason } : {}),
        ...(event.errorType !== undefined ? { errorType: event.errorType } : {}),
        ...(event.retryable !== undefined ? { retryable: event.retryable } : {}),
        ...(event.retryDelay !== undefined ? { retryDelay: event.retryDelay } : {}),
        ...(event.retryAttempt !== undefined ? { retryAttempt: event.retryAttempt } : {}),
        ...(event.maxRetries !== undefined ? { maxRetries: event.maxRetries } : {}),
      };
    case 'agent_end':
      return {
        type: 'agent_end',
        reason: event.reason ?? 'error',
        ...(event.abortReason !== undefined ? { abortReason: event.abortReason } : {}),
      };
    case 'tool_start':
      return {
        type: 'tool_start',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
        ...(event.title !== undefined ? { title: event.title } : {}),
      };
    case 'tool_input_start':
      return {
        type: 'tool_input_start',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        ...(event.title !== undefined ? { title: event.title } : {}),
        ...(event.messageId !== undefined ? { messageId: event.messageId } : {}),
      };
    case 'tool_input_delta':
      return {
        type: 'tool_input_delta',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        argsTextDelta: event.argsTextDelta,
        ...(event.toolName !== undefined ? { toolName: event.toolName } : {}),
        ...(event.messageId !== undefined ? { messageId: event.messageId } : {}),
      };
    case 'tool_input_end':
      return {
        type: 'tool_input_end',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        ...(event.messageId !== undefined ? { messageId: event.messageId } : {}),
      };
    case 'tool_update':
      return {
        type: 'tool_update',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        partialResult: event.partialResult,
      };
    case 'tool_end':
      return {
        type: 'tool_end',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        result: event.result,
        isError: event.isError,
        ...(event.denied !== undefined ? { denied: event.denied } : {}),
        ...(event.providerMetadata !== undefined ? { providerMetadata: event.providerMetadata } : {}),
      };
    case 'tool_approval_required':
      return {
        type: 'tool_approval_required',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
      };
    case 'tool_suspended':
      return {
        type: 'tool_suspended',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
        suspendPayload: event.suspendPayload,
        ...(event.resumeSchema !== undefined ? { resumeSchema: event.resumeSchema } : {}),
        ...(event.resourceId !== undefined ? { resourceId: event.resourceId } : {}),
        ...(event.runId !== undefined ? { runId: event.runId } : {}),
      };
    case 'tool_suspension_cancelled':
      return {
        type: 'tool_suspension_cancelled',
        ...(event.threadId !== undefined ? { threadId: event.threadId } : {}),
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        reason: event.reason,
        ...(event.resourceId !== undefined ? { resourceId: event.resourceId } : {}),
        ...(event.runId !== undefined ? { runId: event.runId } : {}),
      };
    default:
      return undefined;
  }
}

export type MastraSessionHandle = {
  rename(title: string, pin: boolean): Promise<void>;
  listActiveMessages(): Promise<AdapterMessage[]>;
  subscribe(listener: (event: MastraAdapterEvent) => void): () => void;
  sendMessage(content: string, turn: TurnExecutionBinding): Promise<void>;
  abort(): void;
  abortAndSettle(timeoutMs?: number): Promise<void>;
  waitForPartialAssistant(originalIds: Set<string>, partialText: string, timeoutMs?: number): Promise<void>;
  rollbackRejectedMessages(originalIds: Set<string>, timeoutMs?: number): Promise<void>;
};

export type MastraAdapter = ReturnType<typeof createMastraAdapter>;

/**
 * Isolated Mastra integration boundary owning `PostgresStore`, `Memory`,
 * `AgentController`, session lifecycle, clean abort/settle, deferred thread
 * purge, and typed event translation.
 */
export function createMastraAdapter(config: { databaseUrl: string; instructions: string }) {
  const postgres = new PostgresStore({
    id: 'gaia-chat-postgres',
    connectionString: config.databaseUrl,
    schemaName: 'gaia_chat',
  });
  let closing = false;
  postgres.pool.on('error', (error) => {
    if (!closing) console.error('Mastra postgres pool error', error);
  });
  // The generalist does not write background tasks, goals, notifications,
  // scoring or observability. Only its canonical memory is durable.
  const storage = new MastraCompositeStore({
    id: 'gaia-chat',
    domains: { memory: postgres.stores.memory },
  });
  const memory = new Memory({
    storage,
    options: { lastMessages: 20, semanticRecall: false, observationalMemory: false, generateTitle: false },
  });

  const turns = new Map<string, TurnExecutionBinding>();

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
        .filter((message) => isVisibleDbMessage(message) && !turn.originalIds.has(message.id))
        .map((message) => ({ ...message, threadId: turn.threadId, resourceId: turn.userId }));
      if (toPersist.length > 0) {
        await memory.saveMessages({ messages: toPersist });
        turn.onInputPersisted();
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

  const controller = new AgentController({
    id: 'gaia-chat',
    storage,
    memory,
    agent: new Agent({
      id: 'generalist',
      name: 'Gaia',
      instructions: config.instructions,
      inputProcessors: [messageHistoryProcessor],
      model: ({ requestContext }) => {
        const turnId = requestContext.get('gaiaTurnId');
        if (typeof turnId !== 'string') throw new Error('No authorized turn');
        const turn = turns.get(turnId);
        if (!turn) throw new Error('Unknown authorized turn');
        return turn.createLanguageModel();
      },
      maxRetries: 0,
    }),
    modes: [{ id: 'chat', availableTools: [] }],
    maxSteps: 1,
    includeDefaultGateways: false,
    modelFallbacks: false,
    registerAgents: false,
    disableBuiltinTools: ['ask_user', 'submit_plan', 'task_write', 'task_update', 'task_complete', 'task_check', 'subagent'],
  });

  let initialized: Promise<void> | undefined;

  function init(): Promise<void> {
    return (initialized ??= controller.init());
  }

  async function openSession(userId: string, threadId: string): Promise<MastraSessionHandle> {
    await init();
    const rawSession = await controller.createSession({
      id: threadId,
      resourceId: userId,
      ownerId: userId,
      threadId,
    });
    return {
      async rename(title: string, pin: boolean) {
        await rawSession.thread.rename({ title, pin });
      },
      async listActiveMessages() {
        const raw = await rawSession.thread.listActiveMessages();
        return raw.map(projectDbMessage);
      },
      subscribe(listener: (event: MastraAdapterEvent) => void) {
        return rawSession.subscribe((event) => {
          const translated = translateMastraEvent(event);
          if (translated) listener(translated);
        });
      },
      async sendMessage(content: string, turn: TurnExecutionBinding) {
        const turnId = randomUUID();
        turns.set(turnId, turn);
        try {
          const requestContext = new RequestContext();
          requestContext.set('gaiaTurnId', turnId);
          await rawSession.sendMessage({ content, untilIdle: true, requestContext });
        } finally {
          turns.delete(turnId);
        }
      },
      abort() {
        rawSession.abort();
      },
      async abortAndSettle(timeoutMs = 10_000) {
        await rawSession.abortSettled({ untilIdle: true, timeoutMs });
      },
      async waitForPartialAssistant(originalIds: Set<string>, partialText: string, timeoutMs = 10_000) {
        if (!partialText) return;
        const deadline = Date.now() + timeoutMs;
        for (let pause = 10; ; pause = Math.min(pause * 2, 250)) {
          const history = await rawSession.thread.listActiveMessages();
          if (
            history.some(
              (message) =>
                message.role === 'assistant' &&
                !originalIds.has(message.id) &&
                projectDbMessage(message).text.startsWith(partialText),
            )
          ) {
            return;
          }
          if (Date.now() >= deadline) throw new Error('Interrupted response was not persisted');
          await delay(pause);
        }
      },
      async rollbackRejectedMessages(originalIds: Set<string>, timeoutMs = 10_000) {
        await rawSession.abortSettled({ untilIdle: true, timeoutMs });
        const memoryStore = (await storage.getStore('memory'))!;
        const deadline = Date.now() + timeoutMs;
        let rejected: MastraDBMessage[];
        for (;;) {
          rejected = (await rawSession.thread.listActiveMessages()).filter(
            (message) => isVisibleDbMessage(message) && !originalIds.has(message.id),
          );
          if (
            rejected.some((message) => message.role === 'assistant') &&
            !(await memoryStore.getSignalRun({ threadId })) &&
            rawSession.run.getRunId() === null &&
            !rawSession.stream.isActive()
          ) {
            break;
          }
          if (Date.now() >= deadline) throw new Error('Rejected request has not settled');
          await delay(25);
        }
        const ids = rejected.map((message) => message.id);
        await memoryStore.cancelPendingSignals({ threadId, ids });
        await memory.deleteMessages(ids);
      },
    };
  }

  return {
    init,
    openSession,

    async getThread(threadId: string): Promise<AdapterThread | undefined> {
      await init();
      const thread = await memory.getThreadById({ threadId });
      if (!thread) return undefined;
      return {
        id: thread.id,
        resourceId: thread.resourceId,
        title: thread.title,
        updatedAt: thread.updatedAt,
        titlePinned: Boolean(thread.metadata?.titlePinned),
      };
    },

    async listThreads(userId: string): Promise<AdapterThread[]> {
      await init();
      const { threads } = await memory.listThreads({ filter: { resourceId: userId }, page: 0, perPage: false });
      return threads.map((thread) => ({
        id: thread.id,
        resourceId: thread.resourceId,
        title: thread.title,
        updatedAt: thread.updatedAt,
        titlePinned: Boolean(thread.metadata?.titlePinned),
      }));
    },

    async listThreadMessages(threadId: string, userId: string): Promise<AdapterMessage[]> {
      await init();
      const { messages } = await memory.recall({
        threadId,
        resourceId: userId,
        perPage: false,
        hideSignals: false,
      });
      return messages.map(projectDbMessage);
    },

    async cloneBranch(params: {
      userId: string;
      sourceThreadId: string;
      newThreadId: string;
      messageIds: string[];
    }): Promise<{ threadId: string; messageIdMap?: Record<string, string>; messages: AdapterMessage[] }> {
      await init();
      const branch = await memory.cloneThread({
        sourceThreadId: params.sourceThreadId,
        newThreadId: params.newThreadId,
        resourceId: params.userId,
        options: { messageFilter: { messageIds: params.messageIds.length ? params.messageIds : [params.newThreadId] } },
      });
      return {
        threadId: branch.thread.id,
        messageIdMap: branch.messageIdMap,
        messages: branch.clonedMessages.map(projectDbMessage),
      };
    },

    async updateAssistantMessagesMetadata(
      updates: { raw: MastraDBMessage; model: AnswerTrace; fallback: boolean; context?: ContextStage }[],
    ): Promise<void> {
      if (!updates.length) return;
      await memory.updateMessages({
        messages: updates.map(({ raw, model, fallback, context }) => ({
          id: raw.id,
          content: {
            ...raw.content,
            metadata: {
              ...raw.content.metadata,
              gaiaModel: model,
              gaiaFallback: fallback,
              ...(context !== undefined ? { gaiaContext: context } : {}),
            },
          },
        })),
      });
    },

    async purgeThreads(threadIds: string[]): Promise<void> {
      await init();
      for (const threadId of threadIds) {
        const live = await controller.getSession(threadId);
        if (live) {
          // An abort can resolve sendMessage before the native stream has
          // finished writing. Do not release its session or delete storage
          // while Mastra still owns a live run.
          await live.abortSettled({ untilIdle: true, timeoutMs: 10_000 });
          if (live.stream.isActive() || live.run.getRunId() !== null) {
            throw new Error('Conversation run has not settled');
          }
        }
        await controller.deleteSession({ sessionId: threadId });
        // The only durable Mastra domain is memory: its supported thread
        // deletion removes messages, signals and thread-scoped derivatives.
        await memory.deleteThread(threadId);
      }
    },

    async close(): Promise<void> {
      closing = true;
      if (initialized) {
        await initialized;
        await controller.getMastra()?.shutdown();
      }
      await postgres.close();
    },
  };
}
