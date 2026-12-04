"use client";

import { MastraClient } from '@mastra/client-js';
import { useExternalStoreRuntime } from '@assistant-ui/react';
import { useRouter } from 'next/navigation';
import { Button, Label, TextArea, TextField } from 'react-aria-components';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnswerModelLabel, ModelPicker, useModelCatalogue, type AnswerModel } from './model-picker';

type Thread = { id: string; title?: string };
type Snapshot = Thread & { status: 'running' | 'complete' | 'stopped' | 'limited' | 'error'; preferredModel?: string; messages: { id: string; role: string; text: string; model?: AnswerModel }[] };

export function PrivateChat({ email, admin, initialPercent, children }: { email: string; admin: boolean; initialPercent: number | null; children: ReactNode }) {
  const router = useRouter();
  const catalogue = useModelCatalogue();
  const restoreOnRead = useRef(false);
  const [ready, setReady] = useState(false);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [selected, setSelected] = useState<string>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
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
  useEffect(() => { void refreshThreads().catch(() => setError('Historique indisponible.')).finally(() => setReady(true)); }, []);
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
      if (next.status === 'running') observedRun = true;
      if (next.status !== 'running') {
        source.close();
        if (observedRun) router.refresh();
        try {
          const balance = await fetch('/api/credits/me');
          if (!disposed && balance.ok) setPercent((await balance.json()).percentUsed);
        } catch { /* Keep the last known balance */ }
      }
    });
    source.onerror = () => { if (!disposed) setError('Connexion à la conversation interrompue.'); };
    return () => { disposed = true; source.close(); };
  }, [selected, pending, router]);
  useEffect(() => { if (running) end.current?.scrollIntoView({ block: 'end' }); }, [snapshot, running]);

  async function send(content: string) {
    if (!content || pending || running || !catalogue.available || restoreOnRead.current) return;
    setPending(true); setError('');
    try {
      let id = selected;
      if (!id) {
        const response = await fetch('/api/chat/threads', { method: 'POST' });
        if (!response.ok) throw new Error();
        id = (await response.json()).id as string;
        setSelected(id);
        await refreshThreads();
      }
      const response = await fetch(`/api/agent-controller/gaia-chat/sessions/${id}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content, model: catalogue.selection }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => undefined);
        if (body?.error === 'unavailable') void catalogue.refresh();
        setError(body?.error === 'limited' ? 'Limites atteintes' : 'Génération indisponible. Votre brouillon est conservé.');
        return;
      }
      setDraft('');
      void refreshThreads().catch(() => setError('Historique indisponible.'));
    } catch {
      setError('Génération indisponible. Votre brouillon est conservé.');
    }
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
    onNew: async message => send(message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')),
    onCancel: stop,
  });
  function submitDraft() { if (draft.trim() && !pending && !running && catalogue.available && !restoreOnRead.current) runtime.thread.append(draft.trim()); }
  const status = snapshot?.status === 'error' ? 'La génération a échoué.' : snapshot?.status === 'limited' ? 'Limites atteintes' : snapshot?.status === 'stopped' ? 'Génération arrêtée.' : running ? 'Gaia rédige…' : '';

  return <div className="private-chat">
    <aside className="chat-sidebar" aria-label="Navigation principale">
      <Button className="chat-new" onPress={() => { restoreOnRead.current = false; catalogue.restorePreference(); setSelected(undefined); setSnapshot(undefined); setError(''); }} isDisabled={!ready || pending || running}>＋ Nouvelle conversation</Button>
      <h2>Conversations</h2>
      <nav className="chat-history" aria-label="Historique privé">{threads.map((thread, index) => <Button key={thread.id} aria-current={selected === thread.id ? 'page' : undefined} onPress={() => { if (selected === thread.id) return; restoreOnRead.current = true; setSelected(thread.id); setSnapshot(undefined); setError(''); }} isDisabled={!ready || pending || running}>{thread.title || `Conversation ${threads.length - index}`}</Button>)}</nav>
      <div className="chat-account">
        {admin && <a href="/administration">Administration</a>}
        <span>{email}</span>
        <small>{percent === null ? 'Aucun budget individuel' : `${percent} % de crédits consommés`}</small>
        {children}
      </div>
    </aside>
    <section className="chat-workspace" aria-label="Chat privé">
      <header className="chat-header"><h1>Conversation privée</h1><span>Gaia · Développement</span></header>
      <div className="chat-messages" role="log" aria-live="off">
        {!snapshot?.messages.length && <div className="chat-empty"><h2>Comment puis-je vous aider ?</h2><p>Rédigez un texte, traduisez-le ou synthétisez une transcription.</p></div>}
        {snapshot?.messages.filter(message => message.role === 'user' || message.role === 'assistant').map(message => <article key={message.id} className={`chat-message chat-${message.role}`}>
          <strong>{message.role === 'user' ? 'Vous' : 'Gaia'}</strong><p>{message.text}</p>
          {message.role === 'assistant' && message.model && <AnswerModelLabel model={message.model} />}
          {message.role === 'assistant' && message.text && <div className="chat-copy-feedback"><Button type="button" className="chat-copy" onPress={async () => { try { await navigator.clipboard.writeText(message.text); setCopied(message.id); clearTimeout(copyTimer.current); copyTimer.current = setTimeout(() => setCopied(undefined), 2000); } catch { setError('Copie impossible.'); } }}>Copier</Button><span role="status">{copied === message.id ? 'Copié' : ''}</span></div>}
        </article>)}
        <div ref={end} />
      </div>
      <form className="chat-composer" onSubmit={event => { event.preventDefault(); submitDraft(); }}>
        <p role="status">{error || status}</p>
        <TextField isDisabled={!ready} value={draft} onChange={setDraft} className="chat-field"><Label>Votre message</Label><TextArea placeholder="Écrivez votre demande…" onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) submitDraft(); } }} /></TextField>
        <div className="chat-actions"><ModelPicker models={catalogue.models} selection={catalogue.selection} onSelection={catalogue.setSelection} loaded={catalogue.loaded} failed={catalogue.failed} disabled={pending || running || restoreOnRead.current} onRefresh={catalogue.refresh} />{running ? <Button type="button" onPress={() => runtime.thread.cancelRun()}>Arrêter</Button> : <Button type="submit" isDisabled={!ready || !draft.trim() || pending || !catalogue.available || restoreOnRead.current}>{pending ? 'Envoi…' : 'Envoyer'}</Button>}</div>
      </form>
    </section>
  </div>;
}
