"use client";

import { MastraClient } from '@mastra/client-js';
import { useExternalStoreRuntime } from '@assistant-ui/react';
import { ActionButton, Button, focusPageTitle, GaiaMarkdown, GaiaSkeleton, GaiaSpinner, GaiaWorkIndicator, Label, markdownToPlainText, Pictogram, TextArea, TextField, Tooltip, TooltipTrigger } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';
import { useConversationScroll } from './conversation-scroll';
import { ChatHistory, ChatSearch, ConversationTitleField, HistoryActions, HistoryDeletion, HistorySearchField, SidebarNewConversation, SidebarSearch, type HistoryAction, type HistoryReading, type HistoryThread as Thread } from './chat-history';
import { ModelPicker, useModelCatalogue, type AnswerModel } from './model-picker';
import { CreditNotices } from './credit-notice';
import type { CreditStatus } from '../../lib/backend';
import { formatCreditLabel } from '../../lib/credit-display';
import { WorkspaceSidebar } from './workspace-sidebar';
import { sessionFetch } from '../../lib/session-fetch';
import { chatTabTitle } from '../../lib/page-title';
import { conversationAddress, searchAddress, whereBack, workspacePageOf } from '../../lib/return-rule';
import { currentAddress, workspaceTrail } from '../../lib/workspace-return';
import { isVisible, keepKeys, keyOf } from '../../lib/message-keys';

type ContextStage = { id: string; summary: string; model: AnswerModel };
// `key`: what the message is drawn under when not its identifier, given by the page (lib/message-keys).
type SnapshotMessage = { id: string; key?: string; role: string; text: string; model?: AnswerModel; fallback?: boolean; context?: ContextStage };
type Snapshot = Thread & { status: 'running' | 'complete' | 'stopped' | 'limited' | 'error' | 'unavailable' | 'context_incompatible'; preferredModel?: string; messages: SnapshotMessage[]; variantId: string; variants: Thread[]; context?: ContextStage; unattachedContexts: ContextStage[]; fallbackModel?: AnswerModel; draft?: string; discarded?: boolean };
type ChatDelta =
  | { type: 'message_added'; message: SnapshotMessage }
  | { type: 'text_delta'; messageId: string; delta: string }
  | { type: 'status'; status: Snapshot['status']; draft?: string }
  | { type: 'fallback_model'; fallbackModel: AnswerModel }
  | { type: 'context_stage'; context: ContextStage }
  | { type: 'tool_progress'; toolCallId: string; toolName?: string; phase: string; title?: string; data?: unknown; isError?: boolean }
  | { type: 'tool_approval'; toolCallId: string; toolName: string; phase: string; args?: unknown; suspendPayload?: unknown; reason?: string };

function applyDelta(current: Snapshot | undefined, delta: ChatDelta): Snapshot | undefined {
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

function chatErrorMessage(status?: string, source: 'http' | 'sse' = 'http') {
  if (status === 'limited') return 'Limites atteintes';
  if (status === 'context_incompatible') return 'Contexte incompatible\u00a0: aucune condensation ou route admissible. Votre brouillon est conservé.';
  if (source === 'sse') {
    if (status === 'unavailable') return 'Aucune route compatible disponible. Votre brouillon est conservé\u00a0; le modèle par défaut est sélectionné.';
    if (status === 'stopped') return 'Génération arrêtée.';
    if (status === 'error') return 'La génération a échoué.';
  }
  return 'Génération indisponible. Votre brouillon est conservé.';
}

// On a touch screen, the key Enter goes to the line in the message and the button alone sends (DESIGN.md, #370):
// a keyboard of the screen has no other key for a new line. A tablet with a keyboard follows the same rule.
const entersLines = () => matchMedia('(pointer: coarse)').matches;

function replaceUrl(url: string, syncRouter = false) {
  if (!syncRouter && window.location.pathname + window.location.search === url) return;
  window.history.replaceState(syncRouter ? null : window.history.state, '', url);
}

// A new entry in the history of the browser, known to the router: the Back button leads back to the page before
// (#335, the search and a new conversation).
function pushUrl(url: string) {
  if (currentAddress() !== url) window.history.pushState(null, '', url);
}

// Whether the entry before this one, in the history of the browser, is this address shown by this very page:
// leading back there is then the Back button itself. A browser that does not tell (no Navigation API) gets a
// new entry instead.
function previousEntryIs(address: string) {
  const { navigation } = window as unknown as { navigation?: { currentEntry: { index: number } | null; entries(): { url: string | null; sameDocument: boolean }[] } };
  const index = navigation?.currentEntry?.index ?? -1;
  const previous = index > 0 ? navigation?.entries()[index - 1] : undefined;
  if (!previous?.sameDocument || !previous.url) return false;
  const { pathname, search } = new URL(previous.url);
  return pathname + search === address;
}

export function PrivateChat({ email, admin, collectsFeedback, sidebarCollapsed, initialCredits }: { email: string; admin: boolean; collectsFeedback: boolean; sidebarCollapsed: boolean; initialCredits: CreditStatus }) {
  const catalogue = useModelCatalogue();
  const restoreOnRead = useRef(false);
  // The history: not read yet, read, or its reading failed (#367). Until then, nothing can be written.
  const [historyReading, setHistoryReading] = useState<HistoryReading>('loading');
  const ready = historyReading !== 'loading';
  const [threads, setThreads] = useState<Thread[]>([]);
  const [historyAction, setHistoryAction] = useState<HistoryAction>();
  // A deletion is on its way: the history answers no more until it is read again.
  const [deleting, setDeleting] = useState(false);
  // The conversation renamed where its title is shown: in its row of the history, or in the header.
  const [renaming, setRenaming] = useState<{ id: string; place: 'row' | 'header' }>();
  const headerMenu = useRef<HTMLButtonElement>(null);
  const refocusHeaderMenu = useRef(false);
  const [selected, setSelected] = useState<string>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  // The conversation its first message has just created: nothing older is read for it, so it shows no skeleton.
  const [created, setCreated] = useState<string>();
  // Whether the page « Recherche » is open, in place of the conversation.
  const [searchOpen, setSearchOpenState] = useState(false);
  // What the last press decided, before the page shows it: a field that takes the focus opens the search once.
  const searchOpenDecided = useRef(false);
  const setSearchOpen = (open: boolean) => { searchOpenDecided.current = open; setSearchOpenState(open); };
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const [streamGeneration, setStreamGeneration] = useState(0);
  const [error, setError] = useState('');
  const request = useRef<{ key: string; id: string; variantId: string }>(undefined);
  const threadsRequestSeq = useRef(0);
  const [connectionLost, setConnectionLost] = useState(false);
  const [credits, setCredits] = useState(initialCredits);
  const creditsRequestSeq = useRef(0);
  const percent = credits.personal?.percentUsed ?? null;
  const exhausted = credits.personal?.exhausted ?? false;
  const [copied, setCopied] = useState<string>();
  // Folded, the bar sends the focus where its command leads (#333): the loupe to the field of the page
  // « Recherche », « + » to the field of the message, once the page shows it. After a return (#335) the focus
  // goes where one is back: in a conversation, in the field of the message; on the page « Recherche », in
  // its field where the page shows one, on its title otherwise.
  const searchField = useRef<HTMLInputElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const [focusAsked, setFocusAsked] = useState(0);
  const askFocus = () => setFocusAsked(count => count + 1);
  useEffect(() => {
    if (!focusAsked) return;
    if (!searchOpen) messageField.current?.focus();
    else if (searchField.current?.getClientRects().length) searchField.current.focus();
    else focusPageTitle(document.querySelector<HTMLElement>('.chat-workspace h1'));
    // Only a request for the focus moves it: the page shown is read as it is then.
  }, [focusAsked]);
  // Whether this page was reached by a return, read once when it shows.
  const returned = useRef<boolean>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const running = snapshot?.status === 'running';
  const visibleMessages = (snapshot?.messages ?? []).filter(isVisible);
  const writing = running && visibleMessages.at(-1)?.role === 'assistant' && Boolean(visibleMessages.at(-1)?.text);
  const scroll = useConversationScroll(selected, running);
  // « Réponse terminée. » is said once to screen readers, never shown, when an answer one saw being written ends
  // as it should (#370): an answer stopped or one that failed has its own message, and a conversation that opens
  // over says nothing. It is said no more once another answer starts or another conversation shows.
  const [answer, setAnswer] = useState({ conversation: selected, running, over: false });
  if (answer.conversation !== selected || answer.running !== running) {
    setAnswer({ conversation: selected, running, over: answer.conversation === selected && answer.running && snapshot?.status === 'complete' });
  }
  // The tab of the browser names the conversation shown, from its row of the history while it is read, and
  // follows a rename or another conversation without a new page.
  const shownTitle = searchOpen || !selected ? undefined
    : snapshot?.id === selected ? snapshot.title : threads.find(thread => thread.id === selected)?.title;
  useEffect(() => { document.title = chatTabTitle(shownTitle); }, [shownTitle]);

  async function refreshThreads() {
    const seq = ++threadsRequestSeq.current;
    const response = await sessionFetch('/api/chat/threads');
    if (!response.ok) throw new Error();
    const next: Thread[] = await response.json();
    if (seq === threadsRequestSeq.current) { setThreads(next); setHistoryReading('read'); }
  }
  // The gauge and the notices after an answer, asked by the page itself. Never by `router.refresh()`: the router
  // does not know that the chat changes its address without a new page, and an address changed while it refreshes
  // (the search opened, another conversation) makes it reload the page whole, with what is typed lost (#357).
  async function refreshCredits() {
    const seq = ++creditsRequestSeq.current;
    // What cannot be read keeps what was last known.
    async function read<Part extends keyof CreditStatus>(part: Part, path: string) {
      try {
        const response = await sessionFetch(path);
        if (!response.ok) return;
        const next: CreditStatus[Part] = await response.json();
        if (seq === creditsRequestSeq.current) setCredits(current => ({ ...current, [part]: next }));
      } catch { /* Keep the last known balance */ }
    }
    await Promise.all([read('personal', '/api/credits/me'), admin && read('company', '/api/admin/credits/alert')]);
  }
  const selectionKey = `gaia-chat-selection:${email}`;
  useEffect(() => {
    let disposed = false;
    const params = new URLSearchParams(window.location.search);
    setSearchOpen(params.has('search'));
    returned.current ??= workspaceTrail.arrive(workspacePageOf(currentAddress()));
    void (async () => {
      const seq = ++threadsRequestSeq.current;
      const response = await sessionFetch('/api/chat/threads');
      if (!response.ok) throw new Error();
      const history: Thread[] = await response.json();
      if (disposed) return;
      if (seq === threadsRequestSeq.current) setThreads(history);
      const remembered = params.has('new') ? null : params.get('thread') ?? localStorage.getItem(selectionKey);
      if (params.has('new')) localStorage.removeItem(selectionKey);
      if (history.some(thread => thread.id === remembered)) {
        restoreOnRead.current = true;
        setSelected(remembered!);
        localStorage.setItem(selectionKey, remembered!);
      }
    })().then(() => true, () => false).then(read => {
      if (disposed) return;
      if (!read) setError('Historique indisponible.');
      setHistoryReading(read ? 'read' : 'failed');
      // « + » of the rail on another page leads here: the new conversation opens with the cursor in its field.
      // Back here after a second press on another page: the focus goes where the page says.
      if (returned.current || sidebarCollapsed && params.has('new') && !params.has('search') && window.matchMedia('(width > 48rem)').matches) askFocus();
      returned.current = false;
    });
    return () => { disposed = true; };
  }, [selectionKey, sidebarCollapsed]);
  // The header leaves the page with what replaces the conversation: its title is no longer renamed there.
  const stopRenamingInHeader = () => setRenaming(current => current?.place === 'header' ? undefined : current);
  // Where one is, as an address that leads back here: the conversation shown may come from what the browser
  // remembered, without being in the address.
  const addressOfShown = () => searchOpen ? searchAddress(selected) : conversationAddress(selected);
  // A command opens the search or a new conversation: where one is stays in the history of the browser and in
  // the trail, so that the Back button and a second press lead back to the same place (#335).
  function leaveFor(page: 'search' | 'new') {
    const from = addressOfShown();
    if (currentAddress() !== from) replaceUrl(from, true);
    workspaceTrail.enter(page, from);
  }
  function openSearch() {
    if (searchOpenDecided.current) return;
    stopRenamingInHeader();
    leaveFor('search');
    setSearchOpen(true);
    pushUrl(searchAddress(selected));
  }
  // The conversation shown changes, or a new one starts.
  function showConversation(id?: string) {
    restoreOnRead.current = Boolean(id);
    if (!id) catalogue.restorePreference();
    if (id) localStorage.setItem(selectionKey, id);
    else localStorage.removeItem(selectionKey);
    setSelected(id); setSnapshot(undefined); setCreated(undefined); setDraft(''); setEditingId(undefined);
    setError(''); setConnectionLost(false); request.current = undefined;
  }
  // The chat shows what the address says: after the Back or Forward button of the browser, and after a return.
  function showWhatAddressSays() {
    const params = new URLSearchParams(window.location.search);
    setSearchOpen(params.has('search'));
    if (!params.has('search')) setQuery('');
    stopRenamingInHeader();
    // Until the history is read, the page opening shows the conversation of the address it opened at.
    if (ready) {
      const asked = params.has('new') ? undefined : params.get('thread') ?? selected;
      // A conversation deleted since shows a new one in its place, as when the page opens.
      const id = asked === selected || threads.some(thread => thread.id === asked) ? asked : undefined;
      if (id !== selected) showConversation(id);
    }
    if (workspaceTrail.arrive(workspacePageOf(currentAddress()))) askFocus();
  }
  const onHistory = useRef(showWhatAddressSays);
  onHistory.current = showWhatAddressSays;
  useEffect(() => {
    const listen = () => onHistory.current();
    window.addEventListener('popstate', listen);
    return () => window.removeEventListener('popstate', listen);
  }, []);
  // Back where one was (#335): a second press on the loupe or on « + », the cross of the search, Escape. What
  // decides is lib/return-rule: nothing happens while a message typed or on its way would be lost, nor, by
  // Escape, on a new conversation one did not come to from elsewhere; nor while the page before is on its way
  // (through the history of the browser, or as a new page). True when the page leads back.
  function goBack(page: 'search' | 'new', by: 'press' | 'escape' = 'press') {
    return workspaceTrail.goBack(page, cameFrom => {
      // Until the history is read, the page only leads back where one was: it does not know yet what it shows.
      if (!ready && !cameFrom) return undefined;
      return whereBack({ page, by, cameFrom, unsaved: { message: Boolean(draft.trim()) || pending }, conversations: ready ? threads.map(thread => thread.id) : undefined, shown: selected });
    }, to => {
      if (new URL(to, window.location.href).pathname !== '/') {
        // Another page (the Administration, the Réglages): it puts the focus on its title when it shows.
        window.location.assign(to);
      } else if (previousEntryIs(to)) {
        window.history.back();
      } else {
        pushUrl(to);
        showWhatAddressSays();
      }
    });
  }
  // « + »: a new conversation, with an entry in the history of the browser; pressed again on a new conversation,
  // back where one was.
  function pressNew() {
    if (!selected && !searchOpen) return void goBack('new');
    leaveFor('new');
    navigate(undefined, 'push');
  }
  async function rename(id: string, title: string) {
    const response = await sessionFetch(`/api/chat/threads/${id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }),
    });
    if (!response.ok) throw new Error();
    setThreads(previous => previous.map(thread => thread.id === id ? { ...thread, title } : thread));
    setSnapshot(previous => previous?.id === id ? { ...previous, title } : previous);
    // The history is not asked again: renamed, a conversation counts as changed and would move to the top,
    // under the focus given back to its title. It moves there at the next refresh.
  }
  // Closed by Enter or Escape, the field of the header gives the focus back to the menu of the header.
  useEffect(() => {
    if (renaming || !refocusHeaderMenu.current) return;
    refocusHeaderMenu.current = false;
    headerMenu.current?.focus();
  }, [renaming]);
  function navigate(id?: string, entry: 'replace' | 'push' = 'replace') {
    setSearchOpen(false); setQuery('');
    if (entry === 'push') pushUrl(conversationAddress(id));
    else replaceUrl(conversationAddress(id), true);
    // A conversation is left by no second press: where one was is forgotten.
    workspaceTrail.arrive(id ? undefined : 'new');
    stopRenamingInHeader();
    if (id && id === selected) return;
    showConversation(id);
  }
  useEffect(() => {
    if (!selected) return;
    let disposed = false;
    let observedRun = false;
    const source = new EventSource(`/api/chat/threads/${selected}/events`);
    source.addEventListener('snapshot', event => {
      if (disposed) return;
      const next: Snapshot = JSON.parse(event.data);
      if (next.discarded) {
        source.close();
        restoreOnRead.current = false;
        localStorage.removeItem(selectionKey);
        replaceUrl(conversationAddress(), true);
        workspaceTrail.arrive('new');
        setSelected(undefined);
        setSnapshot(undefined);
        setEditingId(undefined);
        setConnectionLost(false);
        request.current = undefined;
        if (next.draft) setDraft(current => current || next.draft || '');
        setError(chatErrorMessage(next.status, 'sse'));
        if (next.status === 'unavailable' || next.status === 'context_incompatible') void catalogue.resetDefault();
        threadsRequestSeq.current += 1;
        setThreads(previous => previous.filter(thread => thread.id !== next.id));
        void refreshThreads().catch(() => setError('Historique indisponible.'));
        void refreshCredits();
        return;
      }
      if (restoreOnRead.current) {
        catalogue.restorePreference(next.preferredModel);
        restoreOnRead.current = false;
      }
      setSnapshot(previous => keepKeys(previous, next));
      setConnectionLost(false);
      if (next.status === 'running') observedRun = true;
      if (next.status !== 'running' && !pendingRef.current && next.draft) setDraft(current => current || next.draft || '');
      if (!pendingRef.current && (next.status === 'unavailable' || next.status === 'context_incompatible')) void catalogue.resetDefault();
      if (next.status !== 'running') {
        source.close();
        if (observedRun) void refreshThreads().catch(() => setError('Historique indisponible.'));
        void refreshCredits();
      }
    });
    source.addEventListener('delta', event => {
      if (disposed) return;
      const delta: ChatDelta = JSON.parse(event.data);
      setConnectionLost(false);
      setSnapshot(current => applyDelta(current, delta));
      if (delta.type === 'status' && delta.draft && !pendingRef.current) {
        setDraft(current => current || delta.draft || '');
      }
    });
    source.onerror = () => {
      if (disposed) return;
      setConnectionLost(true);
      // A stream the interface refused (401 when the session ended) closes for good without giving its status:
      // the page asks once for the session, and goes to the connexion screen if it is no longer valid.
      if (source.readyState === EventSource.CLOSED) void sessionFetch('/api/credits/me').catch(() => {});
    };
    return () => { disposed = true; source.close(); };
  }, [selected, streamGeneration]);

  async function send(content: string, action: { editId?: string; regenerateId?: string } = {}) {
    if ((!content && !action.regenerateId) || pending || running || exhausted || selected && !snapshot || !catalogue.available || restoreOnRead.current) return;
    setPending(true); setError('');
    // A message, a modification or « Régénérer » sent from anywhere leads to the end, where the answer comes.
    scroll.toEnd();
    try {
      const key = JSON.stringify([selected ?? 'new', content, action, catalogue.selection]);
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID(), variantId: snapshot?.variantId ?? selected ?? '' };
      const response = selected
        ? await sessionFetch(`/api/agent-controller/gaia-chat/sessions/${selected}/messages`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: content, requestId: request.current.id, variantId: request.current.variantId, model: catalogue.selection, ...action }),
          })
        : await sessionFetch('/api/chat/threads', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: content, requestId: request.current.id, ...(catalogue.selection ? { model: catalogue.selection } : {}) }),
          });
      if (!response.ok) {
        const body = await response.json().catch(() => undefined);
        if (body?.error === 'unavailable' || body?.error === 'context_incompatible') { request.current = undefined; void catalogue.resetDefault(); }
        setError(chatErrorMessage(typeof body?.error === 'string' ? body.error : undefined, 'http'));
        return;
      }
      if (!selected) {
        const { id } = await response.json() as { id: string };
        localStorage.setItem(selectionKey, id);
        replaceUrl(conversationAddress(id), true);
        workspaceTrail.arrive(undefined);
        setCreated(id);
        setSelected(id);
      } else {
        setStreamGeneration(count => count + 1);
      }
      request.current = undefined;
      setDraft(''); setEditingId(undefined);
      void refreshThreads().catch(() => setError('Historique indisponible.'));
    } catch { setError(chatErrorMessage()); }
    finally { setPending(false); }
  }
  async function selectVariant(id: string) {
    if (!selected || pending || running) return;
    setPending(true); setError('');
    try {
      const response = await sessionFetch(`/api/chat/threads/${selected}/variants/${id}/select`, { method: 'POST' });
      if (!response.ok) throw new Error();
      setStreamGeneration(count => count + 1);
      setDraft(''); setEditingId(undefined); request.current = undefined;
    } catch { setError('Variante indisponible.'); }
    finally { setPending(false); }
  }
  async function stop() {
    if (!selected) return;
    try {
      const client = new MastraClient({ baseUrl: window.location.origin, credentials: 'same-origin', retries: 0 });
      await client.getAgentController('gaia-chat').session(selected).abort();
    } catch { setError('Arrêt non confirmé.'); }
  }
  const runtime = useExternalStoreRuntime({
    messages: visibleMessages,
    convertMessage: message => ({ id: message.id, role: message.role === 'user' ? 'user' : 'assistant', content: message.text }),
    isRunning: running,
    onNew: async message => send(message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join(''), editingId ? { editId: editingId } : {}),
    onCancel: stop,
  });
  function submitDraft() { if (draft.trim() && !pending && !running && !exhausted && catalogue.available && !restoreOnRead.current) runtime.thread.append(draft.trim()); }
  const status = snapshot?.status === 'context_incompatible' ? 'Contexte incompatible avec les routes approuvées. Votre brouillon est conservé.' : snapshot?.status === 'unavailable' ? 'Aucune route compatible disponible. Votre brouillon est conservé\u00a0; le modèle par défaut est sélectionné.' : snapshot?.status === 'error' ? 'La génération a échoué.' : snapshot?.status === 'limited' ? 'Limites atteintes' : snapshot?.status === 'stopped' ? 'Génération arrêtée.' : running ? snapshot?.fallbackModel ? `Secours conversationnel\u00a0: ${snapshot.fallbackModel.name}…` : 'Gaia réfléchit…' : '';

  const empty = !selected && !snapshot || Boolean(snapshot && !snapshot.messages.length && !status);
  // A conversation chosen whose messages are still read (#367): a skeleton stands for them. Not once its reading
  // has failed, which the status says.
  const loading = Boolean(selected && !snapshot && !connectionLost && selected !== created);
  const activeVariant = snapshot?.variants.findIndex(variant => variant.id === snapshot.variantId) ?? -1;
  const composerStatus = error || (connectionLost ? 'Connexion à la conversation interrompue.' : running ? '' : exhausted ? 'Limites atteintes' : status);
  const statusError = Boolean(error || connectionLost || snapshot?.status === 'error' || snapshot?.status === 'limited' || snapshot?.status === 'unavailable' || snapshot?.status === 'context_incompatible' || exhausted);
  // The message one modifies is ringed, and those after it fade (#369): sending it makes them again.
  const modifiedAt = editingId ? visibleMessages.findIndex(message => message.id === editingId) : -1;
  // The choice between the variants of the conversation (« 1 / 2 ») follows « Régénérer », in the row of the last
  // answer (#369). Until the first word of a new answer, the last message is one's own: it stays under the
  // conversation, to the right.
  const lastIsAnswer = visibleMessages.at(-1)?.role === 'assistant';
  const variantChoice = snapshot && snapshot.variants.length > 1 && <nav className="chat-variants" aria-label="Variantes de conversation">
    <Button className="chat-copy" aria-label="Variante précédente" isDisabled={pending || running || activeVariant < 1} onPress={() => selectVariant(snapshot.variants[activeVariant - 1].id)}><Pictogram name="gauche" /></Button>
    <span>{activeVariant + 1} / {snapshot.variants.length}</span>
    <Button className="chat-copy" aria-label="Variante suivante" isDisabled={pending || running || activeVariant < 0 || activeVariant >= snapshot.variants.length - 1} onPress={() => selectVariant(snapshot.variants[activeVariant + 1].id)}><Pictogram name="droite" /></Button>
  </nav>;
  const composer = <form className="chat-composer" onSubmit={event => { event.preventDefault(); submitDraft(); }}>
    {/* « Revenir en bas » (#368), first in the block of the message: Tab takes it after the conversation. Pressed
        with a mouse or a key, it gives the cursor to the message; with a finger it does not, which would open the
        keyboard of the screen over the end one asked for. */}
    {scroll.far && <TooltipTrigger><Button type="button" className="chat-to-end gaia-floating" aria-label="Revenir en bas" onPress={event => { scroll.toEnd(); if (event.pointerType !== 'touch') messageField.current?.focus(); }}><Pictogram name="bas" /></Button><Tooltip className="chat-tooltip">Revenir en bas</Tooltip></TooltipTrigger>}
    <div className="chat-credit-notices">
      {credits.personal && <CreditNotices alerts={credits.personal.alerts} scope="individual" />}
      {credits.company && <CreditNotices alerts={credits.company.alerts} scope="company" />}
    </div>
    <div className="chat-composer-status" data-error={statusError || undefined} role="status">{composerStatus && <>{statusError && <Pictogram name="alerte" className="gaia-text-pictogram" />}<span>{composerStatus === 'Limites atteintes' ? <><strong>{composerStatus}</strong><small>Les crédits IA disponibles sont épuisés.</small></> : composerStatus}</span></>}</div>
    {editingId && <p className="chat-editing">Modification d’un message <ActionButton variant="ghost" size="sm" type="button" onPress={() => { setEditingId(undefined); setDraft(''); }}>Annuler la modification</ActionButton></p>}
    <div className="chat-composer-box gaia-floating">
      <TextField isDisabled={!ready} isReadOnly={exhausted} value={draft} onChange={setDraft} className="chat-field"><Label className="chat-visually-hidden">Votre message</Label><TextArea ref={messageField} placeholder="Écrivez votre demande" rows={1} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !entersLines()) { event.preventDefault(); submitDraft(); } }} /></TextField>
      <div className="chat-actions">
        <ModelPicker models={catalogue.models} selection={catalogue.selection} onSelection={catalogue.setSelection} loaded={catalogue.loaded} failed={catalogue.failed} refreshing={catalogue.refreshing} disabled={pending || running || exhausted || restoreOnRead.current || Boolean(selected && !snapshot)} onRefresh={catalogue.refresh} />
        {running ? <TooltipTrigger><Button type="button" className="chat-send" aria-label="Arrêter" onPress={() => runtime.thread.cancelRun()}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor"/></svg></Button><Tooltip className="chat-tooltip">Arrêter</Tooltip></TooltipTrigger> : <TooltipTrigger><Button className="chat-send" type="submit" aria-label={pending ? 'Envoi…' : editingId ? 'Envoyer la modification' : 'Envoyer'} isPending={pending} isDisabled={!ready || !draft.trim() || exhausted || !catalogue.available || restoreOnRead.current || Boolean(selected && !snapshot)}>{pending ? <GaiaSpinner /> : <Pictogram name="haut" />}</Button><Tooltip className="chat-tooltip">{editingId ? 'Envoyer la modification' : 'Envoyer'}</Tooltip></TooltipTrigger>}
      </div>
    </div>
  </form>;
  return <div className="private-chat">
    <WorkspaceSidebar email={email} admin={admin} collectsFeedback={collectsFeedback} creditLabel={formatCreditLabel(percent)} defaultCollapsed={sidebarCollapsed}
      // Escape leads back from what opens for a moment: the search, a new conversation still empty.
      onEscape={() => searchOpen ? goBack('search', 'escape') : !selected && goBack('new', 'escape')}
      railTop={[
        { id: 'search', label: 'Rechercher', icon: 'loupe', current: searchOpen, onPress: () => { if (searchOpen) goBack('search'); else openSearch(); } },
        { id: 'new', label: 'Nouvelle conversation', icon: 'plus', variant: 'new', disabled: !ready || pending, onPress: () => { const opens = Boolean(selected) || searchOpen; pressNew(); if (opens) askFocus(); } },
      ]}>
      {/* Typing in the field, or pressing it while it has the focus, opens the search as taking the focus does.
          In the drawer of a phone, « Rechercher » is pressed as in the rail: a second press leads back. */}
      <SidebarSearch query={query} active={searchOpen} onChange={value => { setQuery(value); if (value) openSearch(); }} onOpen={openSearch} onClose={() => goBack('search')}
        onPress={() => { if (searchOpen) goBack('search'); else { openSearch(); askFocus(); } }} />
      <SidebarNewConversation disabled={!ready || pending} onPress={fromDrawer => { const opens = Boolean(selected) || searchOpen; pressNew(); if (fromDrawer && opens) askFocus(); }} />
      <ChatHistory threads={threads} reading={historyReading} selected={searchOpen ? undefined : selected} disabled={!ready || pending || deleting} navigate={navigate} setAction={setHistoryAction}
        renaming={renaming?.place === 'row' ? renaming.id : undefined} onRename={thread => setRenaming({ id: thread.id, place: 'row' })}
        onRenameClose={id => setRenaming(current => current?.place === 'row' && current.id === id ? undefined : current)} rename={rename} />
    </WorkspaceSidebar>
    {/* Out of the bar, which leaves the page for the drawer of a phone and comes back: « Conversation supprimée. »
        is still said once the drawer is closed. */}
    <HistoryDeletion action={historyAction} setAction={setHistoryAction} busy={deleting} setBusy={setDeleting} refresh={refreshThreads}
      onRemove={id => { setThreads(previous => previous.filter(thread => id && thread.id !== id)); if (!id || id === selected) navigate(); }} />
    <main className={`chat-workspace${empty && !searchOpen ? ' chat-workspace-empty' : ''}`} aria-label="Chat privé">
      {searchOpen ? <><header className="chat-header"><h1>Recherche</h1></header><div className="chat-search-panel"><HistorySearchField query={query} active onChange={setQuery} onOpen={openSearch} onClose={() => goBack('search')} inline inputRef={searchField} /><ChatSearch query={query} threads={threads} navigate={navigate} disabled={!ready || pending} /></div></> : empty ? <div className="chat-empty"><h1>Que voulez-vous faire&nbsp;?</h1>{composer}<p className="chat-ideas">{['Résumer un texte', 'Comparer deux textes', 'Traduire un courrier'].map(idea => <Button key={idea} isDisabled={!ready || exhausted} onPress={() => setDraft(`${idea}\u00a0: `)}>{idea}</Button>)}</p></div> : <>
      <header className="chat-header">
        {snapshot && renaming?.place === 'header' && renaming.id === snapshot.id
          ? <ConversationTitleField title={snapshot.title || ''} onSave={title => rename(snapshot.id, title)}
            onClose={how => { refocusHeaderMenu.current = how === 'keyboard'; stopRenamingInHeader(); }} />
          : <><h1>{shownTitle || 'Conversation privée'}</h1>
            {snapshot && <HistoryActions thread={snapshot} triggerRef={headerMenu} disabled={pending} onRename={() => setRenaming({ id: snapshot.id, place: 'header' })} onDelete={() => setHistoryAction({ kind: 'delete', thread: snapshot })} />}</>}
      </header>
      <div className="chat-messages" role="log" aria-live="off" aria-busy={loading || undefined} {...scroll.log}>
        {/* A bubble to the right, then five lines, as a question and its answer. */}
        {loading && <div className="chat-skeleton" aria-hidden="true"><GaiaSkeleton className="chat-skeleton-bubble" /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /></div>}
        {visibleMessages.map((message, index) => {
          const isWriting = writing && index === visibleMessages.length - 1;
          return <article key={keyOf(message)} className={`chat-message chat-${message.role}${index === modifiedAt ? ' chat-message-modified' : modifiedAt >= 0 && index > modifiedAt ? ' chat-message-remade' : ''}`} aria-label={message.role === 'user' ? 'Vous' : 'Gaia'}>
            {message.role === 'user' ? <p className="chat-message-text">{message.text}</p> : <div className="chat-message-text chat-message-markdown"><GaiaMarkdown streaming={isWriting} cursor={isWriting ? <span className="chat-writing-cursor" aria-hidden="true" /> : undefined} onCopyError={() => setError('Copie impossible.')}>{message.text}</GaiaMarkdown></div>}
            {message.fallback && <p role="status">Secours conversationnel utilisé&nbsp;: votre préférence de modèle est conservée.</p>}
            {message.context && <details><summary>Début de la conversation résumé</summary><p>{message.context.summary}</p></details>}
            <div className="chat-message-toolbar">
              <div className="chat-message-controls">
              {/* A copy made, « copier » draws a tick for two seconds (#369); « Copié » is said to screen readers, by
                  a status that is there before, and shows no more over the answer. */}
              {message.role === 'assistant' && message.text && <><span className="chat-visually-hidden" role="status">{copied === keyOf(message) ? 'Copié' : ''}</span><TooltipTrigger><Button type="button" className="chat-copy" aria-label="Copier" onPress={async () => { try { await navigator.clipboard.writeText(markdownToPlainText(message.text)); setCopied(keyOf(message)); clearTimeout(copyTimer.current); copyTimer.current = setTimeout(() => setCopied(undefined), 2000); } catch { setError('Copie impossible.'); } }}><Pictogram name={copied === keyOf(message) ? 'coche' : 'copier'} /></Button><Tooltip className="chat-tooltip">Copier</Tooltip></TooltipTrigger></>}
              {message.role === 'user' ? <TooltipTrigger><Button className="chat-copy" aria-label="Modifier" isDisabled={pending || running || exhausted} onPress={() => { setEditingId(message.id); setDraft(message.text); }}><Pictogram name="crayon" /></Button><Tooltip className="chat-tooltip">Modifier</Tooltip></TooltipTrigger> : <TooltipTrigger><Button className="chat-copy" aria-label="Régénérer" isDisabled={pending || running || exhausted || !catalogue.available} onPress={() => send('', { regenerateId: message.id })}><Pictogram name="refaire" /></Button><Tooltip className="chat-tooltip">Refaire la réponse</Tooltip></TooltipTrigger>}
              {lastIsAnswer && index === visibleMessages.length - 1 && variantChoice}
              </div>
            </div>
          </article>;
        })}
        {snapshot?.unattachedContexts.filter(stage => !snapshot.messages.some(message => message.context?.id === stage.id)).map(stage => <details className="chat-context" key={stage.id}><summary>Début de la conversation résumé</summary><p>{stage.summary}</p></details>)}
        {running && (writing && !snapshot?.fallbackModel
          // From the first word the cursor shows that Gaia writes: the status says nothing more, true or false.
          ? <p className="chat-visually-hidden" role="status" />
          : <p className="chat-generation" role="status">{!writing && <GaiaWorkIndicator />}{status}</p>)}
        {snapshot?.fallbackModel && !running && !snapshot.messages.at(-1)?.fallback && <p role="status">Secours conversationnel&nbsp;: {snapshot.fallbackModel.name}</p>}
        {!lastIsAnswer && variantChoice}
      </div>
      {composer}
      </>}
      {/* Outside the messages, which stay silent while Gaia writes word after word. */}
      <p className="chat-visually-hidden" role="status">{answer.over ? 'Réponse terminée.' : ''}</p>
    </main>
  </div>;
}
