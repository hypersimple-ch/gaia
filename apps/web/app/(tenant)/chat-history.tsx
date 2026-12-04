"use client";

import { ActionButton, GaiaModal } from '@gaia/ui';
import { Button, Input, Label, Menu, MenuItem, MenuTrigger, Popover, TextField } from 'react-aria-components';
import { useEffect, useState } from 'react';

export type HistoryThread = { id: string; title?: string };
export type HistoryAction = { kind: 'rename' | 'delete'; thread: HistoryThread } | { kind: 'all' };

export function HistoryActions({ thread, onAction, disabled }: { thread: HistoryThread; onAction: (action: HistoryAction) => void; disabled?: boolean }) {
  return <MenuTrigger>
    <Button className="chat-history-menu" aria-label={`Actions sur ${thread.title || 'Sans titre'}`} isDisabled={disabled}>⋯</Button>
    <Popover className="chat-history-popover"><Menu onAction={key => onAction({ kind: key === 'rename' ? 'rename' : 'delete', thread })}>
      <MenuItem id="rename">Renommer</MenuItem><MenuItem id="delete">Supprimer</MenuItem>
    </Menu></Popover>
  </MenuTrigger>;
}

export function ChatHistory({ threads, selected, disabled, navigate, refresh, onRename, onRemove, action, setAction }: {
  threads: HistoryThread[]; selected?: string; disabled: boolean; navigate: (id?: string) => void;
  refresh: () => Promise<void>; onRename: (id: string, title: string) => void; onRemove: (id?: string) => void;
  action?: HistoryAction; setAction: (action?: HistoryAction) => void;
}) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<HistoryThread[]>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [searchError, setSearchError] = useState(false);
  useEffect(() => {
    if (!query.trim()) { setMatches(undefined); return; }
    const controller = new AbortController();
    setSearchError(false);
    setMatches(undefined);
    fetch(`/api/chat/threads?q=${encodeURIComponent(query)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const result: HistoryThread[] = await response.json();
      if (!controller.signal.aborted) setMatches(result);
    }).catch(() => { if (!controller.signal.aborted) setSearchError(true); });
    return () => controller.abort();
  }, [query, threads]);
  useEffect(() => {
    if (!action) return;
    setError(''); setFeedback('');
    if (action?.kind === 'rename') setTitle(action.thread.title || '');
  }, [action]);
  async function apply() {
    if (!action || busy) return;
    setBusy(true); setError('');
    try {
      const id = action.kind === 'all' ? undefined : action.thread.id;
      const newTitle = title.trim() || 'Sans titre';
      const rename = action.kind === 'rename';
      const response = await fetch(`/api/chat/threads${id ? `/${id}` : ''}`, rename ? {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: newTitle }),
      } : { method: 'DELETE' });
      if (!response.ok) throw new Error();
      if (rename) onRename(id!, newTitle);
      else {
        onRemove(id);
        setMatches(prior => prior?.filter(thread => id && thread.id !== id));
        setFeedback(id ? 'Conversation supprimée. Votre mémoire et vos documents ne sont pas touchés.' : 'Conversations supprimées. Votre mémoire et vos documents ne sont pas touchés.');
      }
      setAction(undefined);
      await refresh();
    } catch { setError('Action non confirmée. Vérifiez l’historique avant de réessayer.'); }
    finally { setBusy(false); }
  }
  const visible = query.trim() ? matches ?? [] : threads;
  return <>
    <TextField className="chat-history-search" value={query} onChange={value => { setQuery(value); setFeedback(''); }}>
      <Label>Rechercher une conversation</Label><Input type="search" placeholder="Titres et messages" />
    </TextField>
    <h2>Conversations</h2>
    <nav className="chat-history" aria-label="Historique privé">
      {visible.map(thread => <div className="chat-history-row" key={thread.id}>
        <Button aria-current={selected === thread.id ? 'page' : undefined} onPress={() => navigate(thread.id)} isDisabled={disabled || busy}>{thread.title || 'Sans titre'}</Button>
        <HistoryActions thread={thread} onAction={setAction} disabled={disabled || busy} />
      </div>)}
    </nav>
    {query.trim() && <p className="chat-history-status" role="status">{searchError ? 'Recherche indisponible.' : matches === undefined ? 'Recherche…' : !matches.length ? 'Aucune conversation trouvée.' : `${matches.length} conversation(s)`}</p>}
    <Button className="chat-delete-all" isDisabled={!threads.length || disabled || busy} onPress={() => setAction({ kind: 'all' })}>Supprimer toutes les conversations</Button>
    {feedback && <p className="chat-history-status" role="status">{feedback}</p>}
    {action && <GaiaModal title={action.kind === 'rename' ? 'Renommer la conversation' : action.kind === 'all' ? 'Supprimer toutes les conversations ?' : 'Supprimer cette conversation ?'}
      subject={action.kind === 'all' ? undefined : action.thread.title || 'Sans titre'}
      description={action.kind === 'rename' ? undefined : 'Les conversations concernées, leurs variantes et leurs pièces jointes disparaissent tout de suite. C’est définitif. Votre mémoire personnelle et vos documents externes ne sont pas touchés. Purge des données actives sous 30 jours maximum. Les exports locaux excluent les conversations.'}
      closeLabel="Annuler" cancelAutoFocus={action.kind !== 'rename'} isPending={busy} onClose={() => setAction(undefined)}
      actions={<ActionButton type="submit" form="chat-history-action" className="gaia-modal-button gaia-modal-button--primary" isPending={busy} pendingLabel="En cours…">{action.kind === 'rename' ? 'Enregistrer' : 'Supprimer'}</ActionButton>}>
      <form id="chat-history-action" onSubmit={event => { event.preventDefault(); void apply(); }}>
        {action.kind === 'rename' && <TextField className="gaia-text-field" value={title} onChange={setTitle}><Label className="gaia-label">Titre</Label><Input className="gaia-input" autoFocus maxLength={160} /></TextField>}
        {error && <p role="alert">{error}</p>}
      </form>
    </GaiaModal>}
  </>;
}
