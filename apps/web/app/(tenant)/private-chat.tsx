"use client";

import { MastraClient } from '@mastra/client-js';
import { useExternalStoreRuntime } from '@assistant-ui/react';
import { useRouter } from 'next/navigation';
import { Button, Label, TextArea, TextField } from 'react-aria-components';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChatHistory, HistoryActions, type HistoryAction } from './chat-history';
import { AnswerModelLabel, ModelPicker, useModelCatalogue, type AnswerModel } from './model-picker';

type Thread = { id: string; title?: string };
type ContextStage = { id: string; summary: string; model: AnswerModel };
type Snapshot = Thread & { status: 'running' | 'complete' | 'stopped' | 'limited' | 'error' | 'unavailable' | 'context_incompatible'; preferredModel?: string; messages: { id: string; role: string; text: string; model?: AnswerModel; fallback?: boolean; context?: ContextStage }[]; variantId: string; variants: Thread[]; context?: ContextStage; unattachedContexts: ContextStage[]; fallbackModel?: AnswerModel; draft?: string };

export function PrivateChat({ email, admin, initialPercent, children }: { email: string; admin: boolean; initialPercent: number | null; children: ReactNode }) {
  const router = useRouter();
  const catalogue = useModelCatalogue();
  const restoreOnRead = useRef(false);
  const [ready, setReady] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [historyAction, setHistoryAction] = useState<HistoryAction>();
  const [selected, setSelected] = useState<string>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<{ key: string; id: string; variantId: string }>(undefined);
  const [connectionLost, setConnectionLost] = useState(false);
  const [percent, setPercent] = useState(initialPercent);
  const [copied, setCopied] = useState<string>();
  const end = useRef<HTMLDivElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const running = snapshot?.status === 'running';

  async function refreshThreads() {
    const response = await fetch('/api/chat/threads');
    if (!response.ok) throw new Error();
    setThreads(await response.json());
  }
  const selectionKey = `gaia-chat-selection:${email}`;
  useEffect(() => {
    void (async () => {
      const response = await fetch('/api/chat/threads');
      if (!response.ok) throw new Error();
      const history: Thread[] = await response.json();
      setThreads(history);
      const remembered = localStorage.getItem(selectionKey);
      if (history.some(thread => thread.id === remembered)) { restoreOnRead.current = true; setSelected(remembered!); }
    })().catch(() => setError('Historique indisponible.')).finally(() => setReady(true));
  }, [selectionKey]);
  function navigate(id?: string) {
    if (id && id === selected) return;
    restoreOnRead.current = Boolean(id);
    if (!id) catalogue.restorePreference();
    if (id) localStorage.setItem(selectionKey, id);
    else localStorage.removeItem(selectionKey);
    setSelected(id); setSnapshot(undefined); setDraft(''); setEditingId(undefined);
    setError(''); setConnectionLost(false); request.current = undefined;
  }
  async function createThread() {
    setPending(true);
    try {
      const response = await fetch('/api/chat/threads', { method: 'POST' });
      if (!response.ok) throw new Error();
      const { id } = await response.json() as Thread;
      navigate(id);
      await refreshThreads();
    } catch { setError('Impossible de créer la conversation.'); }
    finally { setPending(false); }
  }
  useEffect(() => {
    if (!selected) return;
    let disposed = false;
    let observedRun = false;
    const source = new EventSource(`/api/chat/threads/${selected}/events`);
    source.addEventListener('snapshot', async event => {
      if (disposed) return;
      const next: Snapshot = JSON.parse(event.data);
      if (restoreOnRead.current) {
        catalogue.restorePreference(next.preferredModel);
        restoreOnRead.current = false;
      }
      setSnapshot(next);
      setConnectionLost(false);
      if (next.status === 'running') observedRun = true;
      if (next.status !== 'running' && !pending && next.draft) setDraft(current => current || next.draft || '');
      if (!pending && (next.status === 'unavailable' || next.status === 'context_incompatible')) void catalogue.resetDefault();
      if (next.status !== 'running') {
        source.close();
        if (observedRun) router.refresh();
        try {
          const balance = await fetch('/api/credits/me');
          if (!disposed && balance.ok) setPercent((await balance.json()).percentUsed);
        } catch { /* Keep the last known balance */ }
      }
    });
    source.onerror = () => { if (!disposed) setConnectionLost(true); };
    return () => { disposed = true; source.close(); };
  }, [selected, pending, router]);
  useEffect(() => { if (running) end.current?.scrollIntoView({ block: 'end' }); }, [snapshot, running]);

  async function send(content: string, action: { editId?: string; regenerateId?: string } = {}) {
    if ((!content && !action.regenerateId) || pending || running || selected && !snapshot || !catalogue.available || restoreOnRead.current) return;
    setPending(true); setError('');
    try {
      let id = selected;
      if (!id) {
        const response = await fetch('/api/chat/threads', { method: 'POST' });
        if (!response.ok) throw new Error();
        id = (await response.json()).id as string;
        localStorage.setItem(selectionKey, id);
        setSelected(id);
        await refreshThreads();
      }
      const key = JSON.stringify([id, content, action, catalogue.selection]);
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID(), variantId: snapshot?.variantId ?? id };
      const response = await fetch(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content, requestId: request.current.id, variantId: request.current.variantId, model: catalogue.selection, ...action }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => undefined);
        if (body?.error === 'unavailable' || body?.error === 'context_incompatible') { request.current = undefined; void catalogue.resetDefault(); }
        setError(body?.error === 'limited' ? 'Limites atteintes' : body?.error === 'context_incompatible' ? 'Contexte incompatible : aucune condensation ou route admissible. Votre brouillon est conservé.' : 'Génération indisponible. Votre brouillon est conservé.');
        return;
      }
      request.current = undefined;
      setDraft(''); setEditingId(undefined);
      void refreshThreads().catch(() => setError('Historique indisponible.'));
    } catch { setError('Génération indisponible. Votre brouillon est conservé.'); }
    finally { setPending(false); }
  }
  async function selectVariant(id: string) {
    if (!selected || pending || running) return;
    setPending(true); setError('');
    try {
      const response = await fetch(`/api/chat/threads/${selected}/variants/${id}/select`, { method: 'POST' });
      if (!response.ok) throw new Error();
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
    messages: (snapshot?.messages ?? []).filter(message => message.role === 'user' || message.role === 'assistant'),
    convertMessage: message => ({ id: message.id, role: message.role === 'user' ? 'user' : 'assistant', content: message.text }),
    isRunning: running,
    onNew: async message => send(message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join(''), editingId ? { editId: editingId } : {}),
    onCancel: stop,
  });
  function submitDraft() { if (draft.trim() && !pending && !running && catalogue.available && !restoreOnRead.current) runtime.thread.append(draft.trim()); }
  const status = snapshot?.status === 'context_incompatible' ? 'Contexte incompatible avec les routes approuvées. Votre brouillon est conservé.' : snapshot?.status === 'unavailable' ? 'Aucune route compatible disponible. Votre brouillon est conservé ; le modèle par défaut est sélectionné.' : snapshot?.status === 'error' ? 'La génération a échoué.' : snapshot?.status === 'limited' ? 'Limites atteintes' : snapshot?.status === 'stopped' ? 'Génération arrêtée.' : running ? snapshot?.fallbackModel ? `Secours conversationnel : ${snapshot.fallbackModel.name}…` : snapshot?.context ? 'Contexte condensé. Gaia rédige…' : 'Gaia rédige…' : '';

  return <div className="private-chat">
    <aside className="chat-sidebar" aria-label="Navigation principale">
      <Button className="chat-new" onPress={createThread} isDisabled={!ready || pending}>＋ Nouvelle conversation</Button>
      <ChatHistory threads={threads} selected={selected} disabled={!ready || pending} navigate={navigate} refresh={refreshThreads} action={historyAction} setAction={setHistoryAction}
        onRename={(id, title) => { setThreads(previous => previous.map(thread => thread.id === id ? { ...thread, title } : thread)); setSnapshot(previous => previous?.id === id ? { ...previous, title } : previous); }}
        onRemove={id => { setThreads(previous => previous.filter(thread => id && thread.id !== id)); if (!id || id === selected) navigate(); }} />
      <div className="chat-account">
        {admin && <a href="/administration">Administration</a>}
        <span>{email}</span>
        <small>{percent === null ? 'Aucun budget individuel' : `${percent} % de crédits consommés`}</small>
        {children}
      </div>
    </aside>
    <section className="chat-workspace" aria-label="Chat privé">
      <header className="chat-header"><h1>{snapshot?.title || 'Conversation privée'}</h1>
        {snapshot && <HistoryActions thread={snapshot} onAction={setHistoryAction} disabled={pending} />}
        {snapshot && snapshot.variants.length > 1 && <nav aria-label="Variantes de conversation">
          {snapshot.variants.map((variant, index) => <Button className="chat-copy" key={variant.id} aria-current={snapshot.variantId === variant.id ? 'page' : undefined} isDisabled={pending || running || snapshot.variantId === variant.id} onPress={() => selectVariant(variant.id)}>Variante {index + 1}</Button>)}
        </nav>}
        <span>Gaia · Développement</span>
      </header>
      <div className="chat-messages" role="log" aria-live="off">
        {!snapshot?.messages.length && <div className="chat-empty"><h2>Comment puis-je vous aider ?</h2><p>Rédigez un texte, traduisez-le ou synthétisez une transcription.</p></div>}
        {snapshot?.messages.filter(message => message.role === 'user' || message.role === 'assistant').map(message => <article key={message.id} className={`chat-message chat-${message.role}`}>
          <strong>{message.role === 'user' ? 'Vous' : 'Gaia'}</strong><p>{message.text}</p>
          {message.role === 'assistant' && message.model && <AnswerModelLabel model={message.model} />}
          {message.fallback && <p role="status">Secours conversationnel utilisé : votre préférence de modèle est conservée.</p>}
          {message.context && <details><summary>Contexte condensé par Mastra</summary><p>{message.context.summary}</p><AnswerModelLabel model={message.context.model} /></details>}
          {message.role === 'assistant' && message.text && <div className="chat-copy-feedback"><Button type="button" className="chat-copy" onPress={async () => { try { await navigator.clipboard.writeText(message.text); setCopied(message.id); clearTimeout(copyTimer.current); copyTimer.current = setTimeout(() => setCopied(undefined), 2000); } catch { setError('Copie impossible.'); } }}>Copier</Button><span role="status">{copied === message.id ? 'Copié' : ''}</span></div>}
          {message.role === 'user' ? <Button className="chat-copy" isDisabled={pending || running} onPress={() => { setEditingId(message.id); setDraft(message.text); }}>Modifier</Button> : <Button className="chat-copy" isDisabled={pending || running || !catalogue.available} onPress={() => send('', { regenerateId: message.id })}>Régénérer</Button>}
        </article>)}
        {snapshot?.unattachedContexts.filter(stage => !snapshot.messages.some(message => message.context?.id === stage.id)).map(stage => <details key={stage.id}><summary>Contexte condensé par Mastra</summary><p>{stage.summary}</p><AnswerModelLabel model={stage.model} /></details>)}
        {snapshot?.fallbackModel && !snapshot.messages.at(-1)?.fallback && <p role="status">Secours conversationnel : {snapshot.fallbackModel.name}</p>}
        <div ref={end} />
      </div>
      <form className="chat-composer" onSubmit={event => { event.preventDefault(); submitDraft(); }}>
        <p role="status">{error || (connectionLost ? 'Connexion à la conversation interrompue.' : status)}</p>
        {editingId && <p>Modification d’un message <Button type="button" onPress={() => { setEditingId(undefined); setDraft(''); }}>Annuler la modification</Button></p>}
        <TextField isDisabled={!ready} value={draft} onChange={setDraft} className="chat-field"><Label>Votre message</Label><TextArea placeholder="Écrivez votre demande…" onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) submitDraft(); } }} /></TextField>
        <div className="chat-actions"><ModelPicker models={catalogue.models} selection={catalogue.selection} onSelection={catalogue.setSelection} loaded={catalogue.loaded} failed={catalogue.failed} refreshing={catalogue.refreshing} disabled={pending || running || restoreOnRead.current || Boolean(selected && !snapshot)} onRefresh={catalogue.refresh} />{running ? <Button type="button" onPress={() => runtime.thread.cancelRun()}>Arrêter</Button> : <Button type="submit" isDisabled={!ready || !draft.trim() || pending || !catalogue.available || restoreOnRead.current || Boolean(selected && !snapshot)}>{pending ? 'Envoi…' : editingId ? 'Envoyer la modification' : 'Envoyer'}</Button>}</div>
      </form>
    </section>
  </div>;
}
