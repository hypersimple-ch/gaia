"use client";

import { ActionButton, Button, createCopyController, focusPageTitle, GaiaMarkdown, GaiaSkeleton, GaiaSpinner, GaiaWorkIndicator, Label, markdownToPlainText, Pictogram, TextArea, TextField, Tooltip, TooltipTrigger } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';
import { useConversationScroll } from './conversation-scroll';
import { ChatHistory, ChatSearch, ConversationTitleField, HistoryActions, HistoryDeletion, HistorySearchField, SidebarNewConversation, SidebarSearch, type HistoryAction } from './chat-history';
import { ModelPicker, useModelCatalogue } from './model-picker';
import { CreditNotices } from './credit-notice';
import type { CreditStatus } from '../../lib/backend';
import { formatCreditLabel } from '../../lib/credit-display';
import { WorkspaceSidebar } from './workspace-sidebar';
import { sessionFetch } from '../../lib/session-fetch';
import { chatTabTitle } from '../../lib/page-title';
import { conversationAddress, searchAddress, whereBack, workspacePageOf } from '../../lib/return-rule';
import { currentAddress, workspaceTrail } from '../../lib/workspace-return';
import { createChatController, keyOf, type ChatController, type ChatEventStream, type ChatState, type ChatTransport } from '../../lib/chat-controller';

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

function createBrowserChatTransport(): ChatTransport {
  return {
    async fetchJson<T>(path: string, init?: RequestInit) {
      const response = await sessionFetch(path, init);
      const data = await response.json().catch(() => undefined) as T | undefined;
      return { ok: response.ok, status: response.status, data };
    },
    openEvents(path: string): ChatEventStream {
      const source = new EventSource(path);
      return {
        addEventListener(type, listener) {
          source.addEventListener(type, event => listener({ data: (event as MessageEvent<string>).data }));
        },
        get onerror() {
          return source.onerror as (() => void) | null;
        },
        set onerror(handler) {
          source.onerror = handler ? () => handler() : null;
        },
        get readyState() {
          return source.readyState;
        },
        close() {
          source.close();
        },
      };
    },
    storage: {
      getItem: key => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: key => localStorage.removeItem(key),
    },
    randomId: () => crypto.randomUUID(),
    closedReadyState: typeof EventSource === 'undefined' ? 2 : EventSource.CLOSED,
  };
}

export function PrivateChat({ email, admin, collectsFeedback, sidebarCollapsed, initialCredits }: { email: string; admin: boolean; collectsFeedback: boolean; sidebarCollapsed: boolean; initialCredits: CreditStatus }) {
  const catalogue = useModelCatalogue();
  const catalogueRef = useRef(catalogue);
  catalogueRef.current = catalogue;

  const selectionKey = `gaia-chat-selection:${email}`;
  const controllerRef = useRef<ChatController>(undefined);
  if (!controllerRef.current) {
    controllerRef.current = createChatController({
      transport: createBrowserChatTransport(),
      selectionKey,
      admin,
      initialCredits,
      getModel: () => ({ selection: catalogueRef.current.selection, available: catalogueRef.current.available }),
      onModelPreference: preferredModel => catalogueRef.current.restorePreference(preferredModel),
      onModelResetDefault: () => catalogueRef.current.resetDefault(),
      onThreadCreated: id => {
        replaceUrl(conversationAddress(id), true);
        workspaceTrail.arrive(undefined);
      },
      onThreadDiscarded: () => {
        replaceUrl(conversationAddress(), true);
        workspaceTrail.arrive('new');
      },
      onBeforeSend: () => scrollRef.current?.toEnd(),
    });
  }
  const controller = controllerRef.current;
  const [state, setState] = useState<ChatState>(() => controller.getState());
  useEffect(() => {
    controller.mount();
    setState(controller.getState());
    const unsubscribe = controller.subscribe(() => setState(controller.getState()));
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const {
    historyReading, ready, threads, selected, snapshot, draft, editingId, pending,
    credits, running, visibleMessages, writing, answerOver, restoreOnRead, exhausted,
    percent, status, loading, activeVariant, composerStatus, statusError,
  } = state;

  const scroll = useConversationScroll(selected, running);
  const scrollRef = useRef(scroll);
  scrollRef.current = scroll;

  const [historyAction, setHistoryAction] = useState<HistoryAction>();
  // A deletion is on its way: the history answers no more until it is read again.
  const [deleting, setDeleting] = useState(false);
  // The conversation renamed where its title is shown: in its row of the history, or in the header.
  const [renaming, setRenaming] = useState<{ id: string; place: 'row' | 'header' }>();
  const headerMenu = useRef<HTMLButtonElement>(null);
  const refocusHeaderMenu = useRef(false);
  // Whether the page « Recherche » is open, in place of the conversation.
  const [searchOpen, setSearchOpenState] = useState(false);
  // What the last press decided, before the page shows it: a field that takes the focus opens the search once.
  const searchOpenDecided = useRef(false);
  const setSearchOpen = (open: boolean) => { searchOpenDecided.current = open; setSearchOpenState(open); };
  const [query, setQuery] = useState('');

  const [copied, setCopied] = useState<string>();
  const copyingKeyRef = useRef<string>(undefined);
  const copyControllerRef = useRef<ReturnType<typeof createCopyController>>(undefined);
  if (!copyControllerRef.current) {
    copyControllerRef.current = createCopyController({
      writeClipboard: text => navigator.clipboard.writeText(text),
      onChange: next => {
        if (next.copied) setCopied(copyingKeyRef.current);
        else {
          setCopied(undefined);
          if (next.fallback) controller.setError(next.fallback);
        }
      },
    });
  }
  useEffect(() => {
    const copy = copyControllerRef.current!;
    copy.mount();
    return () => copy.dispose();
  }, []);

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

  // The tab of the browser names the conversation shown, from its row of the history while it is read, and
  // follows a rename or another conversation without a new page.
  const shownTitle = searchOpen || !selected ? undefined
    : snapshot?.id === selected ? snapshot.title : threads.find(thread => thread.id === selected)?.title;
  useEffect(() => { document.title = chatTabTitle(shownTitle); }, [shownTitle]);

  useEffect(() => {
    let disposed = false;
    const params = new URLSearchParams(window.location.search);
    setSearchOpen(params.has('search'));
    returned.current ??= workspaceTrail.arrive(workspacePageOf(currentAddress()));
    void controller.loadHistory({ hasNew: params.has('new'), threadParam: params.get('thread') }).then(() => {
      if (disposed) return;
      // « + » of the rail on another page leads here: the new conversation opens with the cursor in its field.
      // Back here after a second press on another page: the focus goes where the page says.
      if (returned.current || sidebarCollapsed && params.has('new') && !params.has('search') && window.matchMedia('(width > 48rem)').matches) askFocus();
      returned.current = false;
    });
    return () => { disposed = true; };
  }, [controller, sidebarCollapsed]);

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
      if (id !== selected) controller.selectConversation(id);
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
  // Back where one was (#335): a second press on the loupe or on « + », the cross of the search, Escape.
  function goBack(page: 'search' | 'new', by: 'press' | 'escape' = 'press') {
    return workspaceTrail.goBack(page, cameFrom => {
      if (!ready && !cameFrom) return undefined;
      return whereBack({ page, by, cameFrom, unsaved: { message: Boolean(draft.trim()) || pending }, conversations: ready ? threads.map(thread => thread.id) : undefined, shown: selected });
    }, to => {
      if (new URL(to, window.location.href).pathname !== '/') {
        window.location.assign(to);
      } else if (previousEntryIs(to)) {
        window.history.back();
      } else {
        pushUrl(to);
        showWhatAddressSays();
      }
    });
  }
  function pressNew() {
    if (!selected && !searchOpen) return void goBack('new');
    leaveFor('new');
    navigate(undefined, 'push');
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
    workspaceTrail.arrive(id ? undefined : 'new');
    stopRenamingInHeader();
    if (id && id === selected) return;
    controller.selectConversation(id);
  }
  function submitDraft() {
    if (draft.trim() && !pending && !running && !exhausted && catalogue.available && !restoreOnRead) {
      void controller.submitDraft();
    }
  }

  const empty = !selected && !snapshot || Boolean(snapshot && !snapshot.messages.length && !status);
  // The message one modifies is ringed, and those after it fade (#369): sending it makes them again.
  const modifiedAt = editingId ? visibleMessages.findIndex(message => message.id === editingId) : -1;
  // The choice between the variants of the conversation (« 1 / 2 ») follows « Régénérer », in the row of the last
  // answer (#369). Until the first word of a new answer, the last message is one's own: it stays under the
  // conversation, to the right.
  const lastIsAnswer = visibleMessages.at(-1)?.role === 'assistant';
  const variantChoice = snapshot && snapshot.variants.length > 1 && <nav className="chat-variants" aria-label="Variantes de conversation">
    <Button className="chat-copy" aria-label="Variante précédente" isDisabled={pending || running || activeVariant < 1} onPress={() => void controller.selectVariant(snapshot.variants[activeVariant - 1].id)}><Pictogram name="gauche" /></Button>
    <span>{activeVariant + 1} / {snapshot.variants.length}</span>
    <Button className="chat-copy" aria-label="Variante suivante" isDisabled={pending || running || activeVariant < 0 || activeVariant >= snapshot.variants.length - 1} onPress={() => void controller.selectVariant(snapshot.variants[activeVariant + 1].id)}><Pictogram name="droite" /></Button>
  </nav>;
  const composer = <form className="chat-composer" onSubmit={event => { event.preventDefault(); submitDraft(); }}>
    {scroll.far && <TooltipTrigger><Button type="button" className="chat-to-end gaia-floating" aria-label="Revenir en bas" onPress={event => { scroll.toEnd(); if (event.pointerType !== 'touch') messageField.current?.focus(); }}><Pictogram name="bas" /></Button><Tooltip className="chat-tooltip">Revenir en bas</Tooltip></TooltipTrigger>}
    <div className="chat-credit-notices">
      {credits.personal && <CreditNotices alerts={credits.personal.alerts} scope="individual" />}
      {credits.company && <CreditNotices alerts={credits.company.alerts} scope="company" />}
    </div>
    <div className="chat-composer-status" data-error={statusError || undefined} role="status">{composerStatus && <>{statusError && <Pictogram name="alerte" className="gaia-text-pictogram" />}<span>{composerStatus === 'Limites atteintes' ? <><strong>{composerStatus}</strong><small>Les crédits IA disponibles sont épuisés.</small></> : composerStatus}</span></>}</div>
    {editingId && <p className="chat-editing">Modification d’un message <ActionButton variant="ghost" size="sm" type="button" onPress={() => controller.setEditing(undefined)}>Annuler la modification</ActionButton></p>}
    <div className="chat-composer-box gaia-floating">
      <TextField isDisabled={!ready} isReadOnly={exhausted} value={draft} onChange={value => controller.setDraft(value)} className="chat-field"><Label className="chat-visually-hidden">Votre message</Label><TextArea ref={messageField} placeholder="Écrivez votre demande" rows={1} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !entersLines()) { event.preventDefault(); submitDraft(); } }} /></TextField>
      <div className="chat-actions">
        <ModelPicker models={catalogue.models} selection={catalogue.selection} onSelection={catalogue.setSelection} loaded={catalogue.loaded} failed={catalogue.failed} refreshing={catalogue.refreshing} disabled={pending || running || exhausted || restoreOnRead || Boolean(selected && !snapshot)} onRefresh={catalogue.refresh} />
        {running ? <TooltipTrigger><Button type="button" className="chat-send" aria-label="Arrêter" onPress={() => void controller.stop()}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor"/></svg></Button><Tooltip className="chat-tooltip">Arrêter</Tooltip></TooltipTrigger> : <TooltipTrigger><Button className="chat-send" type="submit" aria-label={pending ? 'Envoi…' : editingId ? 'Envoyer la modification' : 'Envoyer'} isPending={pending} isDisabled={!ready || !draft.trim() || exhausted || !catalogue.available || restoreOnRead || Boolean(selected && !snapshot)}>{pending ? <GaiaSpinner /> : <Pictogram name="haut" />}</Button><Tooltip className="chat-tooltip">{editingId ? 'Envoyer la modification' : 'Envoyer'}</Tooltip></TooltipTrigger>}
      </div>
    </div>
  </form>;
  return <div className="private-chat">
    <WorkspaceSidebar email={email} admin={admin} collectsFeedback={collectsFeedback} creditLabel={formatCreditLabel(percent)} defaultCollapsed={sidebarCollapsed}
      onEscape={() => searchOpen ? goBack('search', 'escape') : !selected && goBack('new', 'escape')}
      railTop={[
        { id: 'search', label: 'Rechercher', icon: 'loupe', current: searchOpen, onPress: () => { if (searchOpen) goBack('search'); else openSearch(); } },
        { id: 'new', label: 'Nouvelle conversation', icon: 'plus', variant: 'new', disabled: !ready || pending, onPress: () => { const opens = Boolean(selected) || searchOpen; pressNew(); if (opens) askFocus(); } },
      ]}>
      <SidebarSearch query={query} active={searchOpen} onChange={value => { setQuery(value); if (value) openSearch(); }} onOpen={openSearch} onClose={() => goBack('search')}
        onPress={() => { if (searchOpen) goBack('search'); else { openSearch(); askFocus(); } }} />
      <SidebarNewConversation disabled={!ready || pending} onPress={fromDrawer => { const opens = Boolean(selected) || searchOpen; pressNew(); if (fromDrawer && opens) askFocus(); }} />
      <ChatHistory threads={threads} reading={historyReading} selected={searchOpen ? undefined : selected} disabled={!ready || pending || deleting} navigate={navigate} setAction={setHistoryAction}
        renaming={renaming?.place === 'row' ? renaming.id : undefined} onRename={thread => setRenaming({ id: thread.id, place: 'row' })}
        onRenameClose={id => setRenaming(current => current?.place === 'row' && current.id === id ? undefined : current)} rename={(id, title) => controller.rename(id, title)} />
    </WorkspaceSidebar>
    <HistoryDeletion action={historyAction} setAction={setHistoryAction} busy={deleting} setBusy={setDeleting} refresh={() => controller.refreshThreads()}
      onRemove={id => { controller.removeThreadLocal(id); if (!id || id === selected) navigate(); }} />
    <main className={`chat-workspace${empty && !searchOpen ? ' chat-workspace-empty' : ''}`} aria-label="Chat privé">
      {searchOpen ? <><header className="chat-header"><h1>Recherche</h1></header><div className="chat-search-panel"><HistorySearchField query={query} active onChange={setQuery} onOpen={openSearch} onClose={() => goBack('search')} inline inputRef={searchField} /><ChatSearch query={query} threads={threads} navigate={navigate} disabled={!ready || pending} /></div></> : empty ? <div className="chat-empty"><h1>Que voulez-vous faire&nbsp;?</h1>{composer}<p className="chat-ideas">{['Résumer un texte', 'Comparer deux textes', 'Traduire un courrier'].map(idea => <Button key={idea} isDisabled={!ready || exhausted} onPress={() => controller.setDraft(`${idea}\u00a0: `)}>{idea}</Button>)}</p></div> : <>
      <header className="chat-header">
        {snapshot && renaming?.place === 'header' && renaming.id === snapshot.id
          ? <ConversationTitleField title={snapshot.title || ''} onSave={title => controller.rename(snapshot.id, title)}
            onClose={how => { refocusHeaderMenu.current = how === 'keyboard'; stopRenamingInHeader(); }} />
          : <><h1>{shownTitle || 'Conversation privée'}</h1>
            {snapshot && <HistoryActions thread={snapshot} triggerRef={headerMenu} disabled={pending} onRename={() => setRenaming({ id: snapshot.id, place: 'header' })} onDelete={() => setHistoryAction({ kind: 'delete', thread: snapshot })} />}</>}
      </header>
      <div className="chat-messages" role="log" aria-live="off" aria-busy={loading || undefined} {...scroll.log}>
        {loading && <div className="chat-skeleton" aria-hidden="true"><GaiaSkeleton className="chat-skeleton-bubble" /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /></div>}
        {visibleMessages.map((message, index) => {
          const isWriting = writing && index === visibleMessages.length - 1;
          const messageKey = keyOf(message);
          return <article key={messageKey} className={`chat-message chat-${message.role}${index === modifiedAt ? ' chat-message-modified' : modifiedAt >= 0 && index > modifiedAt ? ' chat-message-remade' : ''}`} aria-label={message.role === 'user' ? 'Vous' : 'Gaia'}>
            {message.role === 'user' ? <p className="chat-message-text">{message.text}</p> : <div className="chat-message-text chat-message-markdown"><GaiaMarkdown streaming={isWriting} cursor={isWriting ? <span className="chat-writing-cursor" aria-hidden="true" /> : undefined} onCopyError={() => controller.setError('Copie impossible.')}>{message.text}</GaiaMarkdown></div>}
            {message.fallback && <p role="status">Secours conversationnel utilisé&nbsp;: votre préférence de modèle est conservée.</p>}
            {message.context && <details><summary>Début de la conversation résumé</summary><p>{message.context.summary}</p></details>}
            <div className="chat-message-toolbar">
              <div className="chat-message-controls">
              {message.role === 'assistant' && message.text && <><span className="chat-visually-hidden" role="status">{copied === messageKey ? 'Copié' : ''}</span><TooltipTrigger><Button type="button" className="chat-copy" aria-label="Copier" onPress={() => { copyingKeyRef.current = messageKey; void copyControllerRef.current?.copy(markdownToPlainText(message.text), { fallbackMessage: 'Copie impossible.' }); }}><Pictogram name={copied === messageKey ? 'coche' : 'copier'} /></Button><Tooltip className="chat-tooltip">Copier</Tooltip></TooltipTrigger></>}
              {message.role === 'user' ? <TooltipTrigger><Button className="chat-copy" aria-label="Modifier" isDisabled={pending || running || exhausted} onPress={() => controller.setEditing({ id: message.id, text: message.text })}><Pictogram name="crayon" /></Button><Tooltip className="chat-tooltip">Modifier</Tooltip></TooltipTrigger> : <TooltipTrigger><Button className="chat-copy" aria-label="Régénérer" isDisabled={pending || running || exhausted || !catalogue.available} onPress={() => void controller.regenerate(message.id)}><Pictogram name="refaire" /></Button><Tooltip className="chat-tooltip">Refaire la réponse</Tooltip></TooltipTrigger>}
              {lastIsAnswer && index === visibleMessages.length - 1 && variantChoice}
              </div>
            </div>
          </article>;
        })}
        {snapshot?.unattachedContexts.filter(stage => !snapshot.messages.some(message => message.context?.id === stage.id)).map(stage => <details className="chat-context" key={stage.id}><summary>Début de la conversation résumé</summary><p>{stage.summary}</p></details>)}
        {running && (writing && !snapshot?.fallbackModel
          ? <p className="chat-visually-hidden" role="status" />
          : <p className="chat-generation" role="status">{!writing && <GaiaWorkIndicator />}{status}</p>)}
        {snapshot?.fallbackModel && !running && !snapshot.messages.at(-1)?.fallback && <p role="status">Secours conversationnel&nbsp;: {snapshot.fallbackModel.name}</p>}
        {!lastIsAnswer && variantChoice}
      </div>
      {composer}
      </>}
      <p className="chat-visually-hidden" role="status">{answerOver ? 'Réponse terminée.' : ''}</p>
    </main>
  </div>;
}
