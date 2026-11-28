'use client';

import { GaiaDropdown, Pictogram, type GaiaDropdownItem } from '@gaia/ui';
import { useState } from 'react';
import type { WorkspaceAction } from '../../provider/src/inventory';
import { isRecoveryAction, recoveryDialogId } from '../lib/recovery';
import { InvitationDialog, type InvitationActionId } from './invitation-dialog';

export function WorkspaceActionMenu({ name, slug, csrf, items }: {
  name: string; slug: string; csrf: string; items: GaiaDropdownItem<WorkspaceAction>[];
}) {
  const [invitation, setInvitation] = useState<InvitationActionId | null>(null);

  function openAction(action: WorkspaceAction) {
    if (isRecoveryAction(action)) {
      const dialog = document.getElementById(recoveryDialogId(slug, action));
      if (dialog instanceof HTMLDialogElement) dialog.showModal();
    } else if (action !== 'branding') {
      setInvitation(action);
    }
  }

  return (
    <>
      <GaiaDropdown label={`Autres actions : ${name}`} trigger={<Pictogram name="plus3" />}
        triggerClassName="provider-control inventory-more" items={items} onCommand={openAction} />
      {invitation && <InvitationDialog action={invitation} name={name} slug={slug} csrf={csrf} onClose={() => setInvitation(null)} />}
    </>
  );
}
