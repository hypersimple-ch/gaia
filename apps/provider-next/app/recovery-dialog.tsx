'use client';

import { GaiaModal } from '@gaia/ui';
import { useEffect, useId, useState } from 'react';
import { flushSync } from 'react-dom';

type RecoveryProps = {
  action: 'recover' | 'secret';
  slug: string;
  name: string;
  originKnown: boolean;
  csrf: string;
};

export function RecoveryDialogTrigger({ label, ...recovery }: RecoveryProps & { label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="provider-control" type="button" aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}>
        {label}
      </button>
      {open && <RecoveryDialog {...recovery} onClose={() => setOpen(false)} />}
    </>
  );
}

export function RecoveryDialog({ action, slug, name, originKnown, csrf, onClose }: RecoveryProps & { onClose: () => void }) {
  const formId = useId();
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

  return (
    <GaiaModal title={title} subject={name} description={instructions} onClose={onClose} cancelAutoFocus={false}
      actions={(
        <button className="gaia-modal-button gaia-modal-button--primary" type="submit" form={formId}>
          Reprendre sur l’instance vérifiée
        </button>
      )}>
      <form id={formId} className="gaia-form" action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`} method="post" autoComplete="off">
        <input type="hidden" name="csrf" value={csrf} />
        <input type="hidden" name="action" value={action} />
        {askOrigin && (
          <div className="text-field">
            <label className="label" htmlFor={`${formId}-origin`}>Origine HTTPS confirmée</label>
            <input className="input" id={`${formId}-origin`} name="origin" type="url" required maxLength={512} autoFocus aria-describedby={`${formId}-origin-help`} />
            <p id={`${formId}-origin-help`} className="description">Sans barre oblique finale.</p>
          </div>
        )}
        <label className="text-field">
          <span className="label">Secret de provisionnement</span>
          <input className="input" name="provisionSecret" type="password" required maxLength={512} autoFocus={!askOrigin} />
        </label>
      </form>
    </GaiaModal>
  );
}
