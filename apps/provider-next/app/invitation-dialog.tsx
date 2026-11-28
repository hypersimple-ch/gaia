'use client';

import { Notice, Pictogram } from '@gaia/ui';
import { type FormEvent, type MouseEvent, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import './invitation-actions.css';

type InvitationActionId = 'handoff' | 'reissue' | 'email';
type Handoff = { email: string; invitationUrl: string; receipt: string };

const details = {
  handoff: {
    title: 'Transmettre la première invitation',
    instructions: 'Envoyez ce lien en privé à l’adresse indiquée. Ne confirmez la transmission qu’après l’envoi.',
    submit: 'Confirmer la transmission',
    operation: 'acknowledge',
  },
  reissue: {
    title: 'Renouveler la première invitation ?',
    instructions: 'Le nouveau lien sera destiné à la même adresse. Le lien précédent ne fonctionnera plus.',
    submit: 'Renouveler le lien',
    operation: 'reissue',
  },
  email: {
    title: 'Corriger l’adresse e-mail',
    instructions: 'Un nouveau lien sera créé pour l’adresse corrigée. Le lien précédent ne fonctionnera plus.',
    submit: 'Corriger et créer un nouveau lien',
    operation: 'correct-email',
  },
} satisfies Record<InvitationActionId, { title: string; instructions: string; submit: string; operation: string }>;

export function InvitationDialog({ action, slug, name, label, csrf, dialogId }: {
  action: InvitationActionId; slug: string; name: string; label: string; csrf: string; dialogId?: string;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const invitationInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const { title, instructions, submit, operation } = details[action];
  const endpoint = `/api/workspaces/${slug}/invitation`;

  function clearDialog() {
    request.current?.abort();
    request.current = null;
    setHandoff(null);
    setCopyStatus('');
    setError('');
    setBusy(false);
    form.current?.reset();
  }

  useEffect(() => {
    if (action !== 'handoff') return;
    function clearOnPageHide() {
      const panel = dialog.current;
      if (!panel?.open && !invitationInput.current && !request.current) return;
      panel?.close();
      // Remove the disclosed value before the browser can freeze this page for history navigation.
      flushSync(clearDialog);
    }
    window.addEventListener('pagehide', clearOnPageHide);
    return () => {
      window.removeEventListener('pagehide', clearOnPageHide);
      request.current?.abort();
    };
  }, [action]);

  async function post(path: string, body: URLSearchParams, disclose = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(path, { method: 'POST', body, cache: 'no-store', signal: controller.signal });
      if (response.ok) {
        if (disclose) {
          const disclosed: Handoff = await response.json();
          if (!controller.signal.aborted) setHandoff(disclosed);
        } else if (!controller.signal.aborted) {
          setHandoff(null);
          // Replace the document before the row can be used with its previous status.
          window.location.reload();
        }
        return;
      }
      const data = response.headers.get('Content-Type')?.includes('application/json') ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (action === 'handoff' && !disclose) setHandoff(null);
      setError(data?.error ?? (response.status === 401
        ? 'Votre session a expiré. Actualisez la page pour vous reconnecter.'
        : 'L’action n’a pas été confirmée. Actualisez le suivi avant de réessayer.'));
    } catch {
      if (controller.signal.aborted) return;
      if (action === 'handoff' && !disclose) setHandoff(null);
      setError('L’action n’a pas été confirmée. Actualisez le suivi avant de réessayer.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function open(event: MouseEvent<HTMLButtonElement>) {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    clearDialog();
    event.currentTarget.focus();
    panel.showModal();
    panel.querySelector<HTMLElement>('[data-invitation-initial]')?.focus();
    if (action === 'handoff') void post(`${endpoint}/handoff`, new URLSearchParams({ csrf }), true);
  }

  function submitOperation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const body = new URLSearchParams({ csrf });
    if (action === 'email') body.set('email', String(new FormData(event.currentTarget).get('email') ?? ''));
    if (handoff) body.set('receipt', handoff.receipt);
    void post(`${endpoint}/${operation}`, body);
  }

  async function copy() {
    if (!handoff || request.current) return;
    try {
      await navigator.clipboard.writeText(handoff.invitationUrl);
      if (dialog.current?.open) setCopyStatus('Lien copié.');
    } catch {
      if (!dialog.current?.open || !invitationInput.current) return;
      invitationInput.current.focus();
      invitationInput.current.select();
      setCopyStatus('Le lien est sélectionné. Copiez-le avec le raccourci clavier de votre appareil.');
    }
  }

  // Disclosure can be cancelled safely. Once a change is submitted, wait for its result.
  const changing = busy && (action !== 'handoff' || handoff !== null);
  return (
    <>
      {!dialogId && (
        <button className="provider-control provider-control-outline" type="button" aria-haspopup="dialog" onClick={open}>
          {label}
        </button>
      )}
      <dialog id={dialogId} ref={dialog} className="provider-dialog invitation-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-help`}
        onKeyDown={(event) => {
          if (action !== 'reissue' || event.key !== 'Tab') return;
          const from = (event.shiftKey ? cancelButton : submitButton).current;
          const to = (event.shiftKey ? submitButton : cancelButton).current;
          // Native modality makes the page inert, but Tab can still leave for the browser chrome.
          if (event.target === from && to) {
            event.preventDefault();
            to.focus();
          }
        }}
        onClose={() => { if (!dialog.current?.open) clearDialog(); }} onCancel={(event) => { if (changing) event.preventDefault(); }}>
        <header>
          <h1 id={`${id}-title`}>{title}</h1>
          <p className="inventory-secondary">{name}</p>
        </header>
        <p id={`${id}-help`}>{instructions}</p>
        <form ref={form} className="gaia-form invitation-form" action={`${endpoint}/${operation}`} method="post" onSubmit={submitOperation}>
          <input type="hidden" name="csrf" value={csrf} />
          {action === 'email' && (
            <label className="text-field">
              <span className="label">Nouvelle adresse e-mail</span>
              <input className="input" type="email" name="email" autoComplete="off" maxLength={254} required autoFocus data-invitation-initial />
            </label>
          )}
          {handoff && (
            <>
              <p>Destinataire : <strong>{handoff.email}</strong></p>
              <label className="text-field">
                <span className="label">Lien d’invitation</span>
                <input className="input" type="text" ref={invitationInput} value={handoff.invitationUrl} readOnly autoComplete="off" />
              </label>
              <button className="provider-control provider-control-outline" type="button" onClick={copy} aria-disabled={changing}>
                <Pictogram name="copier" /> Copier le lien
              </button>
              <p className="inventory-secondary" role="status" hidden={!copyStatus}>{copyStatus}</p>
            </>
          )}
          {error && <Notice error>{error}</Notice>}
          {busy && <p className="inventory-secondary" role="status">{changing ? 'Opération en cours…' : 'Chargement de l’invitation…'}</p>}
          <div className="provider-form-actions">
            <button ref={cancelButton} className="provider-control" type="button" autoFocus={action !== 'email'} data-invitation-initial={action !== 'email' || undefined}
              aria-disabled={changing} onClick={() => { if (!changing) dialog.current?.close(); }}>Annuler</button>
            {(action !== 'handoff' || handoff) && <button ref={submitButton} className="provider-control primary-action" type="submit" aria-disabled={changing}>{submit}</button>}
          </div>
        </form>
      </dialog>
    </>
  );
}
