import type { CreditStatus } from './backend';

export type AnswerModel = {
  name: string;
  gateway: string;
  provider: string;
  model: string;
  inputCredits: number;
  outputCredits: number;
  inputCreditsPerMillion?: number;
  outputCreditsPerMillion?: number;
};

export type ContextStage = { id: string; summary: string; model: AnswerModel };

export type ChatThread = { id: string; title?: string; updatedAt?: string; snippet?: string };

export type HistoryReading = 'loading' | 'read' | 'failed';

export type SnapshotStatus =
  | 'running'
  | 'complete'
  | 'stopped'
  | 'limited'
  | 'error'
  | 'unavailable'
  | 'context_incompatible';

// `key`: what the message is drawn under when not its identifier, given by the page.
export type SnapshotMessage = {
  id: string;
  key?: string;
  role: string;
  text: string;
  model?: AnswerModel;
  fallback?: boolean;
  context?: ContextStage;
};

export type Snapshot = ChatThread & {
  status: SnapshotStatus;
  preferredModel?: string;
  messages: SnapshotMessage[];
  variantId: string;
  variants: ChatThread[];
  context?: ContextStage;
  unattachedContexts: ContextStage[];
  fallbackModel?: AnswerModel;
  draft?: string;
  discarded?: boolean;
};

export type ChatDelta =
  | { type: 'message_added'; message: SnapshotMessage }
  | { type: 'text_delta'; messageId: string; delta: string }
  | { type: 'status'; status: SnapshotStatus; draft?: string }
  | { type: 'fallback_model'; fallbackModel: AnswerModel }
  | { type: 'context_stage'; context: ContextStage }
  | { type: 'tool_progress'; toolCallId: string; toolName?: string; phase: string; title?: string; data?: unknown; isError?: boolean }
  | { type: 'tool_approval'; toolCallId: string; toolName: string; phase: string; args?: unknown; suspendPayload?: unknown; reason?: string };

export type ChatStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type ChatEventStream = {
  addEventListener(type: 'snapshot' | 'delta', listener: (event: { data: string }) => void): void;
  onerror: (() => void) | null;
  readonly readyState: number;
  close(): void;
};

export type ChatJsonResponse<T> = {
  ok: boolean;
  status: number;
  data: T | undefined;
};

export type ChatTransport = {
  fetchJson<T = unknown>(path: string, init?: RequestInit): Promise<ChatJsonResponse<T>>;
  openEvents(path: string): ChatEventStream;
  storage: ChatStorage;
  randomId?: () => string;
  closedReadyState?: number;
};

type MessageKeyItem = { id: string; key?: string; role: string };
type KeyedConversation = { id: string; variantId: string; messages: MessageKeyItem[] };

// A stopped answer changes identifier when the espace stores it, a moment after « Génération arrêtée. »:
// drawn under its identifier, it would be drawn again, « Copié » erased and the focus of its buttons lost (#374).
export const isVisible = (message: { role: string }) => message.role === 'user' || message.role === 'assistant';
export const keyOf = (message: { id: string; key?: string }) => message.key ?? message.id;

// In the same variant of the same conversation, a message the page already has keeps its key; one it does not
// know takes the key of the message it replaces, at the same place among those shown, once that one is gone.
// No key is ever given twice. What is sent to the espace (« Régénérer », « Modifier ») stays the identifier.
export function keepKeys<Conversation extends KeyedConversation>(
  previous: Conversation | undefined,
  next: Conversation,
): Conversation {
  if (previous?.id !== next.id || previous.variantId !== next.variantId) return next;
  const before = previous.messages.filter(isVisible);
  const known = new Map(before.map(message => [message.id, message]));
  const stillThere = new Set(next.messages.map(message => message.id));
  let place = 0;
  return {
    ...next,
    messages: next.messages.map(message => {
      if (!isVisible(message)) return message;
      const replaced = before[place++];
      const same = known.get(message.id);
      if (same) return { ...message, key: same.key };
      return replaced?.role === message.role && !stillThere.has(replaced.id)
        ? { ...message, key: keyOf(replaced) }
        : message;
    }),
  };
}

export function applyDelta(current: Snapshot | undefined, delta: ChatDelta): Snapshot | undefined {
  if (!current) return current;
  switch (delta.type) {
    case 'message_added':
      if (current.messages.some(message => message.id === delta.message.id)) return current;
      return { ...current, messages: [...current.messages, delta.message] };
    case 'text_delta':
      if (!current.messages.some(message => message.id === delta.messageId)) return current;
      return {
        ...current,
        messages: current.messages.map(message =>
          message.id === delta.messageId ? { ...message, text: message.text + delta.delta } : message,
        ),
      };
    case 'status':
      return { ...current, status: delta.status, ...(delta.draft !== undefined ? { draft: delta.draft } : {}) };
    case 'fallback_model':
      return { ...current, fallbackModel: delta.fallbackModel };
    case 'context_stage':
      return {
        ...current,
        context: delta.context,
        unattachedContexts: current.unattachedContexts.some(stage => stage.id === delta.context.id)
          ? current.unattachedContexts
          : [...current.unattachedContexts, delta.context],
      };
    case 'tool_progress':
    case 'tool_approval':
      return current;
  }
}

export function chatErrorMessage(status?: string, source: 'http' | 'sse' = 'http') {
  if (status === 'limited') return 'Limites atteintes';
  if (status === 'context_incompatible') return 'Contexte incompatible\u00a0: aucune condensation ou route admissible. Votre brouillon est conservé.';
  if (source === 'sse') {
    if (status === 'unavailable') return 'Aucune route compatible disponible. Votre brouillon est conservé\u00a0; le modèle par défaut est sélectionné.';
    if (status === 'stopped') return 'Génération arrêtée.';
    if (status === 'error') return 'La génération a échoué.';
  }
  return 'Génération indisponible. Votre brouillon est conservé.';
}

export function formatConversationStatus(snapshot: Snapshot | undefined, running: boolean) {
  if (snapshot?.status === 'context_incompatible') return 'Contexte incompatible avec les routes approuvées. Votre brouillon est conservé.';
  if (snapshot?.status === 'unavailable') return 'Aucune route compatible disponible. Votre brouillon est conservé\u00a0; le modèle par défaut est sélectionné.';
  if (snapshot?.status === 'error') return 'La génération a échoué.';
  if (snapshot?.status === 'limited') return 'Limites atteintes';
  if (snapshot?.status === 'stopped') return 'Génération arrêtée.';
  if (running) {
    return snapshot?.fallbackModel
      ? `Secours conversationnel\u00a0: ${snapshot.fallbackModel.name}…`
      : 'Gaia réfléchit…';
  }
  return '';
}

export type ChatState = {
  historyReading: HistoryReading;
  ready: boolean;
  threads: ChatThread[];
  selected: string | undefined;
  snapshot: Snapshot | undefined;
  created: string | undefined;
  draft: string;
  editingId: string | undefined;
  pending: boolean;
  error: string;
  connectionLost: boolean;
  credits: CreditStatus;
  running: boolean;
  visibleMessages: SnapshotMessage[];
  writing: boolean;
  answerOver: boolean;
  restoreOnRead: boolean;
  exhausted: boolean;
  percent: number | null;
  status: string;
  loading: boolean;
  activeVariant: number;
  composerStatus: string;
  statusError: boolean;
};

export type SendAction = { editId?: string; regenerateId?: string };

export type ChatControllerOptions = {
  transport: ChatTransport;
  selectionKey: string;
  admin: boolean;
  initialCredits: CreditStatus;
  getModel?: () => { selection?: string; available: boolean };
  onModelPreference?: (preferredModel?: string) => void;
  onModelResetDefault?: () => void | Promise<unknown>;
  onThreadCreated?: (id: string) => void;
  onThreadDiscarded?: (id: string) => void;
  onBeforeSend?: () => void;
};

function deriveState(
  raw: {
    historyReading: HistoryReading;
    threads: ChatThread[];
    selected: string | undefined;
    snapshot: Snapshot | undefined;
    created: string | undefined;
    draft: string;
    editingId: string | undefined;
    pending: boolean;
    error: string;
    connectionLost: boolean;
    credits: CreditStatus;
    restoreOnRead: boolean;
  },
  answerOver: boolean,
): ChatState {
  const ready = raw.historyReading !== 'loading';
  const running = raw.snapshot?.status === 'running';
  const visibleMessages = (raw.snapshot?.messages ?? []).filter(isVisible);
  const lastVisible = visibleMessages.at(-1);
  const writing = running && lastVisible?.role === 'assistant' && Boolean(lastVisible?.text);
  const percent = raw.credits.personal?.percentUsed ?? null;
  const exhausted = raw.credits.personal?.exhausted ?? false;
  const status = formatConversationStatus(raw.snapshot, running);
  const loading = Boolean(raw.selected && !raw.snapshot && !raw.connectionLost && raw.selected !== raw.created);
  const activeVariant = raw.snapshot?.variants.findIndex(variant => variant.id === raw.snapshot?.variantId) ?? -1;
  const composerStatus = raw.error || (raw.connectionLost ? 'Connexion à la conversation interrompue.' : running ? '' : exhausted ? 'Limites atteintes' : status);
  const statusError = Boolean(
    raw.error
    || raw.connectionLost
    || raw.snapshot?.status === 'error'
    || raw.snapshot?.status === 'limited'
    || raw.snapshot?.status === 'unavailable'
    || raw.snapshot?.status === 'context_incompatible'
    || exhausted,
  );
  return {
    ...raw,
    ready,
    running,
    visibleMessages,
    writing,
    answerOver,
    exhausted,
    percent,
    status,
    loading,
    activeVariant,
    composerStatus,
    statusError,
  };
}

export function createChatController(options: ChatControllerOptions) {
  const { transport, selectionKey, admin } = options;
  const randomId = transport.randomId ?? (() => crypto.randomUUID());
  const closedReadyState = transport.closedReadyState ?? 2;
  const listeners = new Set<() => void>();

  let disposed = false;
  let activeStream: ChatEventStream | undefined;
  let threadsRequestSeq = 0;
  let creditsRequestSeq = 0;
  let pendingRequest: { key: string; id: string; variantId: string } | undefined;
  let answerTrack = { conversation: undefined as string | undefined, running: false, over: false };

  let raw = {
    historyReading: 'loading' as HistoryReading,
    threads: [] as ChatThread[],
    selected: undefined as string | undefined,
    snapshot: undefined as Snapshot | undefined,
    created: undefined as string | undefined,
    draft: '',
    editingId: undefined as string | undefined,
    pending: false,
    error: '',
    connectionLost: false,
    credits: options.initialCredits,
    restoreOnRead: false,
  };

  let state: ChatState = deriveState(raw, false);

  function notify() {
    const running = raw.snapshot?.status === 'running';
    if (answerTrack.conversation !== raw.selected || answerTrack.running !== running) {
      answerTrack = {
        conversation: raw.selected,
        running,
        over: answerTrack.conversation === raw.selected && answerTrack.running && raw.snapshot?.status === 'complete',
      };
    }
    state = deriveState(raw, answerTrack.over);
    for (const listener of listeners) listener();
  }

  function update(patch: Partial<typeof raw>) {
    if (disposed) return;
    raw = { ...raw, ...patch };
    notify();
  }

  function closeStream() {
    if (activeStream) {
      activeStream.close();
      activeStream = undefined;
    }
  }

  function modelState() {
    return options.getModel?.() ?? { selection: undefined, available: true };
  }

  async function refreshThreads() {
    const seq = ++threadsRequestSeq;
    const response = await transport.fetchJson<ChatThread[]>('/api/chat/threads');
    if (!response.ok || !Array.isArray(response.data)) throw new Error();
    if (!disposed && seq === threadsRequestSeq) {
      update({ threads: response.data, historyReading: 'read' });
    }
  }

  async function refreshCredits() {
    const seq = ++creditsRequestSeq;
    async function read<Part extends keyof CreditStatus>(part: Part, path: string) {
      try {
        const response = await transport.fetchJson<CreditStatus[Part]>(path);
        if (!response.ok || response.data === undefined) return;
        if (!disposed && seq === creditsRequestSeq) {
          update({ credits: { ...raw.credits, [part]: response.data } });
        }
      } catch {
        // Keep the last known balance.
      }
    }
    await Promise.all([
      read('personal', '/api/credits/me'),
      admin ? read('company', '/api/admin/credits/alert') : Promise.resolve(),
    ]);
  }

  function openStream(threadId: string) {
    closeStream();
    if (disposed) return;
    let observedRun = false;
    const source = transport.openEvents(`/api/chat/threads/${threadId}/events`);
    activeStream = source;

    source.addEventListener('snapshot', event => {
      if (disposed || activeStream !== source) return;
      const next: Snapshot = JSON.parse(event.data);
      if (next.discarded) {
        closeStream();
        transport.storage.removeItem(selectionKey);
        options.onThreadDiscarded?.(next.id);
        pendingRequest = undefined;
        threadsRequestSeq += 1;
        update({
          restoreOnRead: false,
          selected: undefined,
          snapshot: undefined,
          created: undefined,
          editingId: undefined,
          connectionLost: false,
          draft: raw.draft || next.draft || '',
          error: chatErrorMessage(next.status, 'sse'),
          threads: raw.threads.filter(thread => thread.id !== next.id),
        });
        if (next.status === 'unavailable' || next.status === 'context_incompatible') {
          void options.onModelResetDefault?.();
        }
        void refreshThreads().catch(() => update({ error: 'Historique indisponible.' }));
        void refreshCredits();
        return;
      }

      if (raw.restoreOnRead) {
        options.onModelPreference?.(next.preferredModel);
      }

      const nextSnapshot = keepKeys(raw.snapshot, next);
      const nextDraft = next.status !== 'running' && !raw.pending && next.draft
        ? (raw.draft || next.draft)
        : raw.draft;

      if (next.status === 'running') observedRun = true;

      update({
        restoreOnRead: false,
        snapshot: nextSnapshot,
        connectionLost: false,
        draft: nextDraft,
      });

      if (!raw.pending && (next.status === 'unavailable' || next.status === 'context_incompatible')) {
        void options.onModelResetDefault?.();
      }
      if (next.status !== 'running') {
        closeStream();
        if (observedRun) {
          void refreshThreads().catch(() => update({ error: 'Historique indisponible.' }));
        }
        void refreshCredits();
      }
    });

    source.addEventListener('delta', event => {
      if (disposed || activeStream !== source) return;
      const delta: ChatDelta = JSON.parse(event.data);
      const nextSnapshot = applyDelta(raw.snapshot, delta);
      const nextDraft = delta.type === 'status' && delta.draft && !raw.pending
        ? (raw.draft || delta.draft)
        : raw.draft;
      update({
        connectionLost: false,
        snapshot: nextSnapshot,
        draft: nextDraft,
      });
    });

    source.onerror = () => {
      if (disposed || activeStream !== source) return;
      update({ connectionLost: true });
      // A stream the interface refused (401 when the session ended) closes for good without giving its status:
      // the page asks once for the session, and goes to the connexion screen if it is no longer valid.
      if (source.readyState === closedReadyState) {
        void transport.fetchJson('/api/credits/me').catch(() => {});
      }
    };
  }

  async function loadHistory(params: { hasNew: boolean; threadParam: string | null }): Promise<boolean> {
    try {
      const seq = ++threadsRequestSeq;
      const response = await transport.fetchJson<ChatThread[]>('/api/chat/threads');
      if (!response.ok || !Array.isArray(response.data)) throw new Error();
      if (disposed) return false;
      const history = response.data;
      const nextThreads = seq === threadsRequestSeq ? history : raw.threads;
      const remembered = params.hasNew ? null : params.threadParam ?? transport.storage.getItem(selectionKey);
      if (params.hasNew) transport.storage.removeItem(selectionKey);
      if (remembered && history.some(thread => thread.id === remembered)) {
        transport.storage.setItem(selectionKey, remembered);
        update({ threads: nextThreads, historyReading: 'read', restoreOnRead: true, selected: remembered });
        openStream(remembered);
      } else {
        update({ threads: nextThreads, historyReading: 'read' });
      }
      return true;
    } catch {
      if (!disposed) update({ error: 'Historique indisponible.', historyReading: 'failed' });
      return false;
    }
  }

  function selectConversation(id?: string) {
    closeStream();
    pendingRequest = undefined;
    if (!id) {
      options.onModelPreference?.();
      transport.storage.removeItem(selectionKey);
    } else {
      transport.storage.setItem(selectionKey, id);
    }
    update({
      restoreOnRead: Boolean(id),
      selected: id,
      snapshot: undefined,
      created: undefined,
      draft: '',
      editingId: undefined,
      error: '',
      connectionLost: false,
    });
    if (id) openStream(id);
  }

  async function rename(id: string, title: string) {
    const response = await transport.fetchJson(`/api/chat/threads/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!response.ok) throw new Error();
    if (disposed) return;
    update({
      threads: raw.threads.map(thread => thread.id === id ? { ...thread, title } : thread),
      snapshot: raw.snapshot?.id === id ? { ...raw.snapshot, title } : raw.snapshot,
    });
  }

  async function send(content: string, action: SendAction = {}) {
    const { selection, available } = modelState();
    if (
      (!content && !action.regenerateId)
      || state.pending
      || state.running
      || state.exhausted
      || (state.selected && !state.snapshot)
      || !available
      || state.restoreOnRead
    ) {
      return;
    }
    const targetId = raw.selected;
    update({ pending: true, error: '' });
    options.onBeforeSend?.();
    try {
      const key = JSON.stringify([targetId ?? 'new', content, action, selection]);
      if (pendingRequest?.key !== key) {
        pendingRequest = { key, id: randomId(), variantId: raw.snapshot?.variantId ?? targetId ?? '' };
      }
      const response = targetId
        ? await transport.fetchJson<{ error?: string }>(`/api/agent-controller/gaia-chat/sessions/${targetId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: content,
              requestId: pendingRequest.id,
              variantId: pendingRequest.variantId,
              model: selection,
              ...action,
            }),
          })
        : await transport.fetchJson<{ id?: string; error?: string }>('/api/chat/threads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: content,
              requestId: pendingRequest.id,
              ...(selection ? { model: selection } : {}),
            }),
          });
      if (!response.ok) {
        const errCode = typeof response.data?.error === 'string' ? response.data.error : undefined;
        if (errCode === 'unavailable' || errCode === 'context_incompatible') {
          pendingRequest = undefined;
          void options.onModelResetDefault?.();
        }
        update({ error: chatErrorMessage(errCode, 'http') });
        return;
      }
      pendingRequest = undefined;
      if (!targetId) {
        const id = (response.data as { id: string }).id;
        transport.storage.setItem(selectionKey, id);
        options.onThreadCreated?.(id);
        update({ created: id, selected: id, draft: '', editingId: undefined });
        openStream(id);
      } else {
        update({ draft: '', editingId: undefined });
        openStream(targetId);
      }
      void refreshThreads().catch(() => update({ error: 'Historique indisponible.' }));
    } catch {
      update({ error: chatErrorMessage() });
    } finally {
      update({ pending: false });
    }
  }

  async function submitDraft() {
    const content = raw.draft.trim();
    if (!content) return;
    await send(content, raw.editingId ? { editId: raw.editingId } : {});
  }

  async function selectVariant(id: string) {
    if (!raw.selected || state.pending || state.running) return;
    const targetId = raw.selected;
    update({ pending: true, error: '' });
    try {
      const response = await transport.fetchJson(`/api/chat/threads/${targetId}/variants/${id}/select`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error();
      pendingRequest = undefined;
      update({ draft: '', editingId: undefined });
      openStream(targetId);
    } catch {
      update({ error: 'Variante indisponible.' });
    } finally {
      update({ pending: false });
    }
  }

  async function stop() {
    if (!raw.selected) return;
    try {
      const response = await transport.fetchJson(`/api/agent-controller/gaia-chat/sessions/${raw.selected}/abort`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error();
    } catch {
      update({ error: 'Arrêt non confirmé.' });
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadHistory,
    refreshThreads,
    refreshCredits,
    selectConversation,
    setDraft(draft: string) {
      update({ draft });
    },
    setEditing(message: { id: string; text: string } | undefined) {
      update(message ? { editingId: message.id, draft: message.text } : { editingId: undefined, draft: '' });
    },
    setError(error: string) {
      update({ error });
    },
    removeThreadLocal(id?: string) {
      update({ threads: raw.threads.filter(thread => id && thread.id !== id) });
    },
    rename,
    send,
    submitDraft,
    regenerate(messageId: string) {
      return send('', { regenerateId: messageId });
    },
    selectVariant,
    stop,
    mount() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      closeStream();
      listeners.clear();
    },
  };
}

export type ChatController = ReturnType<typeof createChatController>;
