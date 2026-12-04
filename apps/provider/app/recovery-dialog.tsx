'use client';

import { FieldFeedback, GaiaModal, GaiaTableAction, GaiaTableModalTrigger, Input, Label, TextField } from '@gaia/ui';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';

type RecoveryProps = {
  action: 'recover' | 'secret';
  slug: string;
  name: string;
  originKnown: boolean;
  csrf: string;
};

function useRecoverySubmission() {
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      submitting.current = false;
      setPending(false);
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (submitting.current) {
      event.preventDefault();
      return;
    }
    // The browser still sends the first POST, including both hidden values.
    submitting.current = true;
    setPending(true);
  }
  return { pending, onSubmit, submitting };
}

export function RecoveryResume({ slug, csrf, label }: { slug: string; csrf: string; label: string }) {
  const { pending, onSubmit } = useRecoverySubmission();
  return (
    <form action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`} method="post" onSubmit={onSubmit}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="action" value="resume" />
      <GaiaTableAction type="submit" isPending={pending} pendingLabel="Reprise en cours…"
        aria-describedby={`espace-${slug}`}>
        {label}
      </GaiaTableAction>
    </form>
  );
}

export function RecoveryDialogTrigger({ label, ...recovery }: RecoveryProps & { label: string }) {
  return (
    <GaiaTableModalTrigger label={label} describedBy={`espace-${recovery.slug}`}>
      {onClose => <RecoveryDialog {...recovery} onClose={onClose} />}
    </GaiaTableModalTrigger>
  );
}

export function RecoveryDialog({ action, slug, name, originKnown, csrf, onClose }: RecoveryProps & { onClose: () => void }) {
  const formId = useId();
  const { pending, onSubmit, submitting } = useRecoverySubmission();
  const [originInvalid, setOriginInvalid] = useState(false);
  const [secretInvalid, setSecretInvalid] = useState(false);
  const recover = action === 'recover';
  const askOrigin = recover && !originKnown;
  const title = recover ? 'Renseigner le déploiement vérifié' : 'Corriger le secret de provisionnement';
  const instructions = recover
    ? 'Vérifiez l’état de l’instance dans l’outil d’exploitation avant de reprendre.'
    : 'Récupérez le secret de cette instance dans l’outil d’exploitation.';

  useEffect(() => {
    // Discard typed credentials before the browser can freeze the page for history navigation.
    const clear = () => flushSync(onClose);
    window.addEventListener('pagehide', clear);
    return () => window.removeEventListener('pagehide', clear);
  }, [onClose]);

  function cancel() {
    if (!submitting.current) onClose();
  }

  return (
    <GaiaModal title={title} subject={name} description={instructions} onClose={cancel} isPending={pending}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: cancel },
        { id: 'submit', label: 'Reprendre sur l’instance vérifiée', variant: 'primary', form: formId,
          isPending: pending, pendingLabel: 'Reprise en cours…' },
      ]}>
      <form id={formId} className="gaia-form" action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`}
        method="post" autoComplete="off" onSubmit={onSubmit}
        onFocus={event => {
          // React Aria focuses without scrolling; the dialog can be taller than the viewport.
          event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }}>
        <input type="hidden" name="csrf" value={csrf} />
        <input type="hidden" name="action" value={action} />
        {askOrigin && (
          <TextField className="gaia-text-field" name="origin" type="url" isRequired autoFocus validationBehavior="aria" isInvalid={originInvalid}>
            <Label className="gaia-label">Origine HTTPS confirmée</Label>
            <Input className="gaia-input" maxLength={512} required onInvalid={event => {
              event.preventDefault();
              setOriginInvalid(true);
              event.currentTarget.focus();
            }} onInput={event => { if (originInvalid) setOriginInvalid(!event.currentTarget.validity.valid); }} />
            <FieldFeedback reserveLine description="Sans barre oblique finale." error={originInvalid ? 'Saisissez une origine HTTPS valide.' : undefined} />
          </TextField>
        )}
        <TextField className="gaia-text-field" name="provisionSecret" type="password" isRequired autoFocus={!askOrigin} validationBehavior="aria" isInvalid={secretInvalid}>
          <Label className="gaia-label">Secret de provisionnement</Label>
          <Input className="gaia-input" maxLength={512} required onInvalid={event => {
            event.preventDefault();
            setSecretInvalid(true);
            if (event.currentTarget.form?.querySelector('input:invalid') === event.currentTarget) event.currentTarget.focus();
          }} onInput={event => { if (secretInvalid) setSecretInvalid(!event.currentTarget.validity.valid); }} />
          <FieldFeedback reserveLine error={secretInvalid ? 'Saisissez le secret de provisionnement.' : undefined} />
        </TextField>
      </form>
    </GaiaModal>
  );
}
