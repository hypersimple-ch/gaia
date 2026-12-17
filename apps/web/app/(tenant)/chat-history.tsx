"use client";

import { ActionButton, ActionToast, Button, GaiaModal, GaiaSpinner, Input, Label, Menu, MenuItem, MenuTrigger, Pictogram, Popover, SearchField, Separator, TextField } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';

import { groupHistory, historyDate, type HistoryThread } from './history-groups';
import { sessionFetch } from '../../lib/session-fetch';
export type { HistoryThread } from './history-groups';
export type HistoryAction = { kind: 'rename' | 'delete'; thread: HistoryThread } | { kind: 'all' };

export function HistoryActions({ thread, onAction, disabled }: { thread: HistoryThread; onAction: (action: HistoryAction) => void; disabled?: boolean }) {
  return <MenuTrigger>
    <Button className="chat-history-menu" aria-label={`Actions sur ${thread.title || 'Sans titre'}`} isDisabled={disabled}><Pictogram name="plus3" /></Button>
    <Popover className="chat-history-popover"><Menu onAction={key => onAction({ kind: key === 'rename' ? 'rename' : 'delete', thread })}>
      <MenuItem id="rename"><Pictogram name="crayon" />Renommer</MenuItem>
      <Separator className="gaia-dropdown-separator" />
      <MenuItem id="delete" data-destructive><Pictogram name="corbeille" />Supprimer</MenuItem>
    </Menu></Popover>
  </MenuTrigger>;
}

export function HistorySearchField({ query, active, onChange, onOpen, onClose, inline = false, disabled }: { query: string; active: boolean; onChange: (query: string) => void; onOpen: () => void; onClose: () => void; inline?: boolean; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inline && window.matchMedia('(max-width: 48rem)').matches) input.current?.focus();
  }, [inline]);
  return <SearchField className={`chat-history-search${inline ? ' chat-history-search-inline' : ''}`} value={query} onChange={onChange} data-active={active || undefined} isDisabled={disabled}>
    <Label className="chat-visually-hidden">Rechercher une conversation</Label>
    <Pictogram name="loupe" />
    <Input ref={input} placeholder="Rechercher" onFocus={onOpen} />
    {active && <Button slot={null} aria-label="Effacer la recherche" onPress={onClose}><Pictogram name="croix" /></Button>}
  </SearchField>;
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
    <p className="chat-search-count" role="status">{query.trim() && !error && matches === undefined && <GaiaSpinner />}{!query.trim() ? 'Recherchez dans les titres et les messages de vos conversations.' : error ? 'Recherche indisponible.' : matches === undefined ? 'Recherche…' : !matches.length ? 'Aucune conversation trouvée.' : `${matches.length} conversation${matches.length > 1 ? 's contiennent' : ' contient'} « ${query.trim()} ».`}</p>
    {query.trim() && !error && matches && matches.length > 0 && <div className="chat-results-list">{matches.map(thread => <Button className="chat-result" key={thread.id} onPress={() => navigate(thread.id)} isDisabled={disabled}><strong><Highlight text={thread.title || 'Sans titre'} query={query} /></strong>{thread.updatedAt && <time dateTime={thread.updatedAt}>{historyDate(thread.updatedAt)}</time>}{thread.snippet && <span className="chat-result-snippet"><Highlight text={thread.snippet} query={query} /></span>}</Button>)}</div>}
    <p className="chat-search-help">{query.trim() && matches?.length === 0 && 'Vérifiez l’orthographe ou essayez un autre mot. '}La recherche porte sur les titres de vos conversations, vos demandes et les réponses de Gaia.</p>
  </div>;
}

export function HistoryRename({ thread, onClose, onRename }: { thread: HistoryThread; onClose: () => void; onRename: (id: string, title: string) => void }) {
  const [title, setTitle] = useState(thread.title || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function apply() {
    if (busy) return;
    const newTitle = title.trim() || 'Sans titre';
    setBusy(true); setError('');
    try {
      const response = await sessionFetch(`/api/chat/threads/${thread.id}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: newTitle }),
      });
      if (!response.ok) throw new Error();
      onRename(thread.id, newTitle);
      onClose();
    } catch { setError('Renommage non confirmé. Réessayez.'); }
    finally { setBusy(false); }
  }
  return <form className="chat-rename-form" onSubmit={event => { event.preventDefault(); void apply(); }} onKeyDown={event => { if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); } }}>
    <TextField className="chat-rename-field" value={title} onChange={setTitle} isReadOnly={busy}>
      <Label className="chat-visually-hidden">Titre</Label><Input autoFocus maxLength={160} />
    </TextField>
    <ActionButton variant="secondary" size="sm" type="button" onPress={onClose} isDisabled={busy}>Annuler</ActionButton>
    <ActionButton variant="primary" size="sm" type="submit" isPending={busy} pendingLabel="En cours…">Enregistrer</ActionButton>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function ChatHistory({ threads, selected, disabled, navigate, refresh, onRemove, action, setAction }: {
  threads: HistoryThread[]; selected?: string; disabled: boolean; navigate: (id?: string) => void;
  refresh: () => Promise<void>; onRemove: (id?: string) => void;
  action?: HistoryAction; setAction: (action?: HistoryAction) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (action) { setError(''); setFeedback(''); }
  }, [action]);
  async function apply() {
    if (!action || action.kind === 'rename' || busy) return;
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
    <div className="chat-history">
      {!threads.length && <><h2>Conversations</h2><p className="chat-history-status">Vos conversations apparaîtront ici.</p></>}
      <nav aria-label="Historique privé">
      {groupHistory(threads).map(group => <section key={group.label}>
        <h2>{group.label}</h2>
        {group.threads.map(thread => <div className="chat-history-row" key={thread.id} data-selected={selected === thread.id || undefined} data-sidebar-current={selected === thread.id || undefined}>
          <Button aria-current={selected === thread.id ? 'page' : undefined} onPress={() => navigate(thread.id)} isDisabled={disabled || busy}>{thread.title || 'Sans titre'}</Button>
          <HistoryActions thread={thread} onAction={setAction} disabled={disabled || busy} />
        </div>)}
      </section>)}
      </nav>
    </div>
    <Button className="chat-delete-all" isDisabled={!threads.length || disabled || busy} onPress={() => setAction({ kind: 'all' })}>Supprimer toutes les conversations</Button>
    <ActionToast title={feedback || undefined} description="Votre mémoire et vos documents ne sont pas touchés." onDismiss={() => setFeedback('')} />
    {action && action.kind !== 'rename' && <GaiaModal title={action.kind === 'all' ? 'Supprimer toutes les conversations ?' : 'Supprimer cette conversation ?'}
      subject={action.kind === 'all' ? undefined : action.thread.title || 'Sans titre'}
      description="Les conversations concernées, leurs variantes et leurs pièces jointes disparaissent tout de suite. C’est définitif. Votre mémoire personnelle et vos documents externes ne sont pas touchés. Purge des données actives sous 30 jours maximum. Les exports locaux excluent les conversations."
      isPending={busy} onClose={() => setAction(undefined)}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setAction(undefined) },
        { id: 'delete', label: 'Supprimer', variant: 'destructive', form: 'chat-history-action', isPending: busy, pendingLabel: 'En cours…' },
      ]}>
      <form id="chat-history-action" onSubmit={event => { event.preventDefault(); void apply(); }}>
        {error && <p role="alert">{error}</p>}
      </form>
    </GaiaModal>}
  </>;
}
