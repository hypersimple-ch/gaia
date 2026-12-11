'use client';

import { ActionButton, FieldFeedback, GaiaModal, GaiaTableModalTrigger, Input, Label, Notice, Pictogram, TextField, type GaiaModalAction } from '@gaia/ui';
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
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

type InvitationProps = { action: InvitationActionId; slug: string; name: string; csrf: string };

export function InvitationAction({ label, ...invitation }: InvitationProps & { label: string }) {
  return (
    <GaiaTableModalTrigger label={label} describedBy={`espace-${invitation.slug}`}>
      {onClose => <InvitationDialog {...invitation} onClose={onClose} />}
    </GaiaTableModalTrigger>
  );
}

export function InvitationDialog({ action, slug, name, csrf, onClose }: InvitationProps & { onClose: () => void }) {
  const formId = useId();
  const invitationInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const mutating = useRef(false);
  const copying = useRef(false);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [emailError, setEmailError] = useState(false);
  const { title, instructions, submit, operation } = details[action];
  const endpoint = `/api/workspaces/${slug}/invitation`;

  const post = useCallback(async (kind: string, body: URLSearchParams) => {
    const disclose = kind === 'handoff';
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    mutating.current = !disclose;
    setBusy(true);
    setError('');
    setCopyStatus('');
    let navigating = false;
    try {
      const response = await fetch(`${endpoint}/${kind}`, { method: 'POST', body, cache: 'no-store', signal: controller.signal });
      if (response.ok) {
        if (disclose) {
          const disclosed: Handoff = await response.json();
          if (!controller.signal.aborted) setHandoff(disclosed);
        } else if (!controller.signal.aborted) {
          // Replace the document before the row can be used with its previous status.
          window.location.reload();
          navigating = true;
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
      if (!navigating && request.current === controller) {
        request.current = null;
        mutating.current = false;
        setBusy(false);
      }
    }
  }, [action, endpoint]);

  useEffect(() => {
    if (action === 'handoff') void post('handoff', new URLSearchParams({ csrf }));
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
    if (!input || !handoff || request.current || copying.current) return;
    copying.current = true;
    setCopyStatus('');
    try {
      await navigator.clipboard.writeText(handoff.invitationUrl);
      if (invitationInput.current === input && !request.current) setCopyStatus('Lien copié.');
    } catch {
      if (invitationInput.current !== input || request.current) return;
      input.focus();
      input.select();
      setCopyStatus('Le lien est sélectionné. Copiez-le avec le raccourci clavier de votre appareil.');
    } finally {
      copying.current = false;
    }
  }

  // Disclosure can be cancelled safely. Once a change is submitted, wait for its result.
  const changing = busy && (action !== 'handoff' || handoff !== null);
  function cancel() {
    if (!mutating.current) onClose();
  }
  const actions: GaiaModalAction[] = [
    { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: action !== 'email', onPress: cancel },
  ];
  if (action !== 'handoff' || handoff) {
    actions.push({ id: 'submit', label: submit, variant: 'primary', form: formId,
      isPending: changing, pendingLabel: 'Opération en cours…' });
  }
  return (
    <GaiaModal className="invitation-dialog" title={title} subject={name} description={instructions} onClose={cancel}
      isPending={changing} actions={actions}>
      <form id={formId} className="gaia-form invitation-form" action={`${endpoint}/${operation}`} method="post" onSubmit={submitOperation}>
        <input type="hidden" name="csrf" value={csrf} />
        {action === 'email' && (
          <TextField className="gaia-text-field" type="email" name="email" isRequired autoFocus isReadOnly={changing} validationBehavior="aria" isInvalid={emailError}>
            <Label className="gaia-label">Nouvelle adresse e-mail</Label>
            <Input className="gaia-input" autoComplete="off" maxLength={254} required onInvalid={event => {
              event.preventDefault();
              setEmailError(true);
              event.currentTarget.focus();
            }} onInput={event => { if (emailError) setEmailError(!event.currentTarget.validity.valid); }} />
            <FieldFeedback reserveLine error={emailError ? 'Saisissez une adresse e-mail valide.' : undefined} />
          </TextField>
        )}
        {handoff && (
          <>
            <p>Destinataire : <strong>{handoff.email}</strong></p>
            <TextField className="gaia-text-field" isReadOnly value={handoff.invitationUrl}>
              <Label className="gaia-label">Lien d’invitation</Label>
              <Input className="gaia-input" ref={invitationInput} autoComplete="off" />
            </TextField>
            <ActionButton size="sm" variant="secondary" type="button" onPress={copy} isDisabled={changing}>
              <Pictogram name="copier" /> Copier le lien
            </ActionButton>
          </>
        )}
        <div className="invitation-feedback">
          {error && <Notice error>{error}</Notice>}
          {((busy && !changing) || copyStatus) && (
            <p className="inventory-secondary" role="status">
              {busy && !changing ? 'Chargement de l’invitation…' : copyStatus}
            </p>
          )}
        </div>
      </form>
    </GaiaModal>
  );
}
