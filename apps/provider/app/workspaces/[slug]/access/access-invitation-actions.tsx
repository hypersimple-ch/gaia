'use client';

import { ActionButton, GaiaModalPresence, restoreTriggerFocus } from '@gaia/ui';
import { useCallback, useRef, useState } from 'react';
import { InvitationDialog } from '../../../invitation-dialog';

type Action = 'handoff' | 'reissue' | 'email';

export function AccessInvitationActions({ slug, name, csrf, canHandoff, canReissue }: {
  slug: string; name: string; csrf: string; canHandoff: boolean; canReissue: boolean;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => {
    setAction(null);
    restoreTriggerFocus(trigger.current);
  }, []);
  const actions: { id: Action; label: string }[] = [];
  if (canHandoff) actions.push({ id: 'handoff', label: 'Afficher le lien' });
  if (canReissue) actions.push({ id: 'reissue', label: 'Renouveler le lien' }, { id: 'email', label: 'Corriger l’adresse e-mail' });
  return <>
    <div className="provider-form-actions">
      {actions.map(({ id, label }, index) => <ActionButton key={id} variant={index === 0 ? 'primary' : 'secondary'} aria-haspopup="dialog"
        onPress={event => {
          trigger.current = event.target as HTMLButtonElement;
          trigger.current.focus({ preventScroll: true });
          setAction(id);
        }}>{label}</ActionButton>)}
    </div>
    <GaiaModalPresence value={action}>
      {shown => <InvitationDialog action={shown} slug={slug} name={name} csrf={csrf} onClose={close} />}
    </GaiaModalPresence>
  </>;
}
