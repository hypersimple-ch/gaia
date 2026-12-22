"use client";

import { ActionToast, Button, GaiaModal, GaiaSkeleton, GaiaSpinner, GaiaTitleField, Input, Label, Menu, MenuItem, MenuTrigger, Pictogram, Popover, SearchField, Separator, useGaiaSidebarDrawer, type GaiaTitleFieldClose } from '@gaia/ui';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { writtenNumber } from '@gaia/provisioning/format';

import { groupHistory, historyDate, type HistoryThread } from './history-groups';
import { sessionFetch } from '../../lib/session-fetch';
export type { HistoryThread } from './history-groups';
export type HistoryAction = { kind: 'delete'; thread: HistoryThread } | { kind: 'all' };
/** The history of the bar: not read yet, read, or its reading failed. */
export type HistoryReading = 'loading' | 'read' | 'failed';

/** The field that renames a conversation where its title is shown, in its row or in the header (DESIGN.md). */
export function ConversationTitleField({ title, multiline, onSave, onClose }: { title: string; multiline?: boolean; onSave: (title: string) => Promise<void>; onClose: (how: GaiaTitleFieldClose) => void }) {
  return <GaiaTitleField title={title} label="Titre de la conversation" errorMessage="Renommage non confirmé. Réessayez." multiline={multiline} onSave={onSave} onClose={onClose} />;
}

export function HistoryActions({ thread, onRename, onDelete, disabled, triggerRef }: { thread: HistoryThread; onRename: () => void; onDelete: () => void; disabled?: boolean; triggerRef?: RefObject<HTMLButtonElement | null> }) {
  return <MenuTrigger>
    <Button ref={triggerRef} className="chat-history-menu" aria-label={`Actions sur ${thread.title || 'Sans titre'}`} isDisabled={disabled}><Pictogram name="plus3" /></Button>
    <Popover className="chat-history-popover gaia-floating"><Menu onAction={key => { if (key === 'rename') onRename(); else onDelete(); }}>
      <MenuItem id="rename"><Pictogram name="crayon" />Renommer</MenuItem>
      <Separator className="gaia-dropdown-separator" />
      <MenuItem id="delete" data-destructive><Pictogram name="corbeille" />Supprimer</MenuItem>
    </Menu></Popover>
  </MenuTrigger>;
}

export function HistorySearchField({ query, active, onChange, onOpen, onClose, inline = false, disabled, inputRef }: { query: string; active: boolean; onChange: (query: string) => void; onOpen: () => void; onClose: () => void; inline?: boolean; disabled?: boolean; inputRef?: RefObject<HTMLInputElement | null> }) {
  const ownRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownRef;
  // The field of the page « Recherche » takes the cursor where the page shows it: on a phone, and on a computer
  // when the bar is folded into its rail (private-chat.css). Elsewhere it is not displayed, and the cursor
  // stays in the field of the bar.
  useEffect(() => {
    if (inline) input.current?.focus();
  }, [inline, input]);
  return <SearchField className={`chat-history-search${inline ? ' chat-history-search-inline' : ''}`} value={query} onChange={onChange} data-active={active || undefined} isDisabled={disabled}>
    <Label className="chat-visually-hidden">Rechercher une conversation</Label>
    <Pictogram name="loupe" />
    {/* Escape closes the search (#335), with what was typed in it: the text of a search is not kept. */}
    <Input ref={input} placeholder="Rechercher" onFocus={onOpen} onClick={onOpen} onKeyDown={event => {
      if (event.key !== 'Escape' || !active || event.nativeEvent.isComposing) return;
      event.preventDefault();
      onClose();
    }} />
    {active && <Button slot={null} aria-label="Effacer la recherche" onPress={onClose}><Pictogram name="croix" /></Button>}
  </SearchField>;
}

type SearchFieldProps = Parameters<typeof HistorySearchField>[0];

/**
 * « Rechercher » at the top of the bar. Beside the page, it is the field of the search: taking the focus opens
 * the page « Recherche ». In the drawer of a phone (#348) it is a command drawn as that field at rest
 * (DESIGN.md, list-search-field), as on the Réglages and the Administration: the drawer gives the focus to its
 * first command when the keyboard opens it, so only a press opens the search. It closes the drawer; the field
 * of the page « Recherche » takes the cursor.
 */
export function SidebarSearch({ onPress, ...field }: SearchFieldProps & { onPress: () => void }) {
  const drawer = useGaiaSidebarDrawer();
  if (!drawer) return <HistorySearchField {...field} />;
  return <Button className="workspace-nav-link" isDisabled={field.disabled} onPress={() => { drawer.close(); onPress(); }}><Pictogram name="loupe" />Rechercher</Button>;
}

/**
 * « Nouvelle conversation » of the open bar. In the drawer of a phone (#348) it closes the drawer and says it
 * was pressed from there: the cursor then goes to the message, as from the rail of a folded bar.
 */
export function SidebarNewConversation({ disabled, onPress }: { disabled: boolean; onPress: (fromDrawer: boolean) => void }) {
  const drawer = useGaiaSidebarDrawer();
  return <Button className="chat-new" isDisabled={disabled} onPress={() => { drawer?.close(); onPress(drawer !== null); }}><Pictogram name="plus" />Nouvelle conversation</Button>;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return text;
  const pieces = [];
  let start = 0;
  for (;;) {
    const at = text.toLocaleLowerCase().indexOf(needle, start);
    if (at < 0) break;
    pieces.push(text.slice(start, at), <mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    start = at + needle.length;
  }
  return <>{pieces}{text.slice(start)}</>;
}

export function ChatSearch({ query, threads, navigate, disabled }: { query: string; threads: HistoryThread[]; navigate: (id?: string) => void; disabled?: boolean }) {
  const [matches, setMatches] = useState<HistoryThread[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!query.trim()) { setMatches(undefined); return; }
    const controller = new AbortController();
    setError(false);
    setMatches(undefined);
    sessionFetch(`/api/chat/threads?q=${encodeURIComponent(query)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const result: HistoryThread[] = await response.json();
      if (!controller.signal.aborted) setMatches(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [query, threads]);
  return <div className="chat-search-results">
    <p className="chat-search-count" role="status">{query.trim() && !error && matches === undefined && <GaiaSpinner />}{!query.trim() ? 'Recherchez dans les titres et les messages de vos conversations.' : error ? 'Recherche indisponible.' : matches === undefined ? 'Recherche…' : !matches.length ? 'Aucune conversation trouvée.' : `${writtenNumber(matches.length)} conversation${matches.length > 1 ? 's contiennent' : ' contient'} «\u00a0${query.trim()}\u00a0».`}</p>
    {query.trim() && !error && matches && matches.length > 0 && <div className="chat-results-list">{matches.map(thread => <Button className="chat-result" key={thread.id} onPress={() => navigate(thread.id)} isDisabled={disabled}><strong><Highlight text={thread.title || 'Sans titre'} query={query} /></strong>{thread.updatedAt && <time dateTime={thread.updatedAt}>{historyDate(thread.updatedAt)}</time>}{thread.snippet && <span className="chat-result-snippet"><Highlight text={thread.snippet} query={query} /></span>}</Button>)}</div>}
    <p className="chat-search-help">{query.trim() && matches?.length === 0 && 'Vérifiez l’orthographe ou essayez un autre mot. '}La recherche porte sur les titres de vos conversations, vos demandes et les réponses de Gaia.</p>
  </div>;
}

// A row of the history: the title that opens the conversation and its menu, or, while it is renamed, the field
// in its place. Closed by Enter or Escape, the field gives the focus back to the title.
function HistoryRow({ thread, selected, disabled, navigate, renaming, onRename, onRenameClose, onDelete, rename }: {
  thread: HistoryThread; selected: boolean; disabled: boolean; navigate: (id?: string) => void; renaming: boolean;
  onRename: () => void; onRenameClose: () => void; onDelete: () => void; rename: (id: string, title: string) => Promise<void>;
}) {
  const titleButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (renaming || !refocus.current) return;
    refocus.current = false;
    titleButton.current?.focus();
  }, [renaming]);
  return <div className="chat-history-row" data-selected={selected || undefined} data-sidebar-current={selected && !renaming || undefined} data-editing={renaming || undefined}>
    {renaming
      ? <ConversationTitleField multiline title={thread.title || ''} onSave={title => rename(thread.id, title)} onClose={how => { refocus.current = how === 'keyboard'; onRenameClose(); }} />
      : <>
        <Button ref={titleButton} aria-current={selected ? 'page' : undefined} onPress={() => navigate(thread.id)} isDisabled={disabled}>{thread.title || 'Sans titre'}</Button>
        <HistoryActions thread={thread} onRename={onRename} onDelete={onDelete} disabled={disabled} />
      </>}
  </div>;
}

export function ChatHistory({ threads, reading, selected, disabled, navigate, setAction, renaming, onRename, onRenameClose, rename }: {
  threads: HistoryThread[]; reading: HistoryReading; selected?: string; disabled: boolean; navigate: (id?: string) => void;
  /** A deletion is asked: its dialog and what it says stand out of the bar (HistoryDeletion). */
  setAction: (action?: HistoryAction) => void;
  /** The conversation renamed in its row, if one is. */
  renaming?: string; onRename: (thread: HistoryThread) => void; onRenameClose: (id: string) => void;
  rename: (id: string, title: string) => Promise<void>;
}) {
  // In the drawer of a phone (#348), a conversation chosen closes the drawer; its menu « … », its title being
  // renamed and the dialogs of deletion leave it open under them.
  const drawer = useGaiaSidebarDrawer();
  const choose = (id?: string) => { drawer?.close(); navigate(id); };
  return <>
    <div className="chat-history">
      {/* Not read yet (#367): three lines of skeleton. Its sentence is for a history read and empty: a reading
          that failed shows neither, « Historique indisponible. » says it above the message. */}
      {reading === 'loading' ? <div className="chat-history-skeleton" aria-hidden="true"><GaiaSkeleton /><GaiaSkeleton /><GaiaSkeleton /></div>
        : reading === 'read' && !threads.length && <><h2>Conversations</h2><p className="chat-history-status">Vos conversations apparaîtront ici.</p></>}
      <nav aria-label="Historique privé">
      {groupHistory(threads).map(group => <section key={group.label}>
        <h2>{group.label}</h2>
        {group.threads.map(thread => <HistoryRow key={thread.id} thread={thread} selected={selected === thread.id} disabled={disabled} navigate={choose}
          renaming={renaming === thread.id} onRename={() => onRename(thread)} onRenameClose={() => onRenameClose(thread.id)}
          onDelete={() => setAction({ kind: 'delete', thread })} rename={rename} />)}
      </section>)}
      </nav>
    </div>
    <Button className="chat-delete-all" isDisabled={!threads.length || disabled} onPress={() => setAction({ kind: 'all' })}>Supprimer toutes les conversations</Button>
  </>;
}

/**
 * The deletion of a conversation, or of all of them, asked from the history or from the header of a
 * conversation: the dialog that confirms it, then the notification that says it is done. It stands out of the
 * bar: what the bar holds leaves the page for the drawer of a phone and comes back (#348), and what is said here
 * (the notification, a refusal, a deletion on its way) would leave with it. `busy` is kept by the page, which
 * holds the history still meanwhile.
 */
export function HistoryDeletion({ action, setAction, busy, setBusy, refresh, onRemove }: {
  action?: HistoryAction; setAction: (action?: HistoryAction) => void;
  busy: boolean; setBusy: (busy: boolean) => void;
  refresh: () => Promise<void>; onRemove: (id?: string) => void;
}) {
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (action) { setError(''); setFeedback(''); }
  }, [action]);
  async function apply() {
    if (!action || busy) return;
    setBusy(true); setError('');
    try {
      const id = action.kind === 'all' ? undefined : action.thread.id;
      const response = await sessionFetch(`/api/chat/threads${id ? `/${id}` : ''}`, { method: 'DELETE' });
      if (!response.ok) throw new Error();
      onRemove(id);
      setFeedback(id ? 'Conversation supprimée.' : 'Conversations supprimées.');
      setAction(undefined);
      await refresh();
    } catch { setError('Action non confirmée. Vérifiez l’historique avant de réessayer.'); }
    finally { setBusy(false); }
  }
  return <>
    <ActionToast title={feedback || undefined} description="Votre mémoire et vos documents ne sont pas touchés." onDismiss={() => setFeedback('')} />
    <GaiaModal isOpen={Boolean(action)} title={action?.kind === 'all' ? 'Supprimer toutes les conversations\u00a0?' : 'Supprimer cette conversation\u00a0?'}
      subject={action?.kind === 'delete' ? action.thread.title || 'Sans titre' : undefined}
      description="Les conversations concernées, leurs variantes et leurs pièces jointes disparaissent tout de suite. C’est définitif. Votre mémoire personnelle et vos documents externes ne sont pas touchés. Purge des données actives sous 30 jours maximum. Les exports locaux excluent les conversations."
      isPending={busy} onClose={() => setAction(undefined)}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setAction(undefined) },
        { id: 'delete', label: 'Supprimer', variant: 'destructive', form: 'chat-history-action', isPending: busy, pendingLabel: 'En cours…' },
      ]}>
      <form id="chat-history-action" onSubmit={event => { event.preventDefault(); void apply(); }}>
        {error && <p role="alert">{error}</p>}
      </form>
    </GaiaModal>
  </>;
}
