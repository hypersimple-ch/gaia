'use client';

import { GaiaModal, Notice, Pictogram } from '@gaia/ui';
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import './invitation-actions.css';

export type InvitationActionId = 'handoff' | 'reissue' | 'email';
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

type InvitationProps = { action: InvitationActionId; slug: string; name: string; csrf: string };

export function InvitationAction({ label, ...invitation }: InvitationProps & { label: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button className="provider-control provider-control-outline" type="button" aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}>
        {label}
      </button>
      {open && <InvitationDialog {...invitation} onClose={() => setOpen(false)} />}
    </>
  );
}

export function InvitationDialog({ action, slug, name, csrf, onClose }: InvitationProps & { onClose: () => void }) {
  const formId = useId();
  const invitationInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const { title, instructions, submit, operation } = details[action];
  const endpoint = `/api/workspaces/${slug}/invitation`;

  const post = useCallback(async (kind: string, body: URLSearchParams) => {
    const disclose = kind === 'handoff';
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${endpoint}/${kind}`, { method: 'POST', body, cache: 'no-store', signal: controller.signal });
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
  }, [action, endpoint]);

  useEffect(() => {
    if (action !== 'handoff') return;
    void post('handoff', new URLSearchParams({ csrf }));
    function clearOnPageHide() {
      request.current?.abort();
      // Unmount the portal before this document can be frozen for history navigation.
      flushSync(onClose);
    }
    window.addEventListener('pagehide', clearOnPageHide);
    return () => window.removeEventListener('pagehide', clearOnPageHide);
  }, [action, csrf, onClose, post]);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  function submitOperation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || (action === 'handoff' && !handoff)) return;
    const body = new URLSearchParams({ csrf });
    if (action === 'email') body.set('email', String(new FormData(event.currentTarget).get('email') ?? ''));
    if (handoff) body.set('receipt', handoff.receipt);
    void post(operation, body);
  }

  async function copy() {
    const input = invitationInput.current;
    if (!input || !handoff || request.current) return;
    try {
      await navigator.clipboard.writeText(handoff.invitationUrl);
      if (invitationInput.current === input) setCopyStatus('Lien copié.');
    } catch {
      if (invitationInput.current !== input) return;
      input.focus();
      input.select();
      setCopyStatus('Le lien est sélectionné. Copiez-le avec le raccourci clavier de votre appareil.');
    }
  }

  // Disclosure can be cancelled safely. Once a change is submitted, wait for its result.
  const changing = busy && (action !== 'handoff' || handoff !== null);
  return (
    <GaiaModal title={title} subject={name} description={instructions} onClose={onClose}
      isPending={changing} cancelAutoFocus={action !== 'email'}
      actions={(action !== 'handoff' || handoff) && (
        <button className="gaia-modal-button gaia-modal-button--primary" type="submit" form={formId} aria-disabled={changing}>{submit}</button>
      )}>
      <form id={formId} className="gaia-form invitation-form" action={`${endpoint}/${operation}`} method="post" onSubmit={submitOperation}>
        <input type="hidden" name="csrf" value={csrf} />
        {action === 'email' && (
          <label className="text-field">
            <span className="label">Nouvelle adresse e-mail</span>
            <input className="input" type="email" name="email" autoComplete="off" maxLength={254} required autoFocus readOnly={changing} />
          </label>
        )}
        {handoff && (
          <>
            <p>Destinataire : <strong>{handoff.email}</strong></p>
            <label className="text-field">
              <span className="label">Lien d’invitation</span>
              <input className="input" type="text" ref={invitationInput} value={handoff.invitationUrl} readOnly autoComplete="off" />
            </label>
            <button className="gaia-modal-button" type="button" onClick={copy} aria-disabled={changing}>
              <Pictogram name="copier" /> Copier le lien
            </button>
            <p className="inventory-secondary" role="status" hidden={!copyStatus}>{copyStatus}</p>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
        {busy && <p className="inventory-secondary" role="status">{changing ? 'Opération en cours…' : 'Chargement de l’invitation…'}</p>}
      </form>
    </GaiaModal>
  );
}
