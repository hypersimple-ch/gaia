'use client';

import { GaiaDropdown, Pictogram, type GaiaDropdownItem } from '@gaia/ui';
import { useCallback, useRef, useState } from 'react';
import type { WorkspaceAction } from '../src/inventory';
import { InvitationDialog } from './invitation-dialog';
import { RecoveryDialog } from './recovery-dialog';

export function WorkspaceActionMenu({ name, slug, originKnown, csrf, items }: {
  name: string; slug: string; originKnown: boolean; csrf: string; items: GaiaDropdownItem<WorkspaceAction>[];
}) {
  const [action, setAction] = useState<Exclude<WorkspaceAction, 'branding' | 'resume'> | null>(null);
  const returnFocus = useRef<() => void>(null);
  const close = useCallback(() => {
    setAction(null);
    returnFocus.current?.();
  }, []);

  function openAction(selected: WorkspaceAction, restore: () => void) {
    if (selected !== 'branding' && selected !== 'resume') {
      returnFocus.current = restore;
      setAction(selected);
    }
  }

  return (
    <>
      <GaiaDropdown label={`Autres actions : ${name}`} trigger={<Pictogram name="plus3" />}
        triggerClassName="provider-control inventory-more" items={items} onCommand={openAction} />
      {(action === 'recover' || action === 'secret')
        ? <RecoveryDialog action={action} name={name} slug={slug} originKnown={originKnown} csrf={csrf} onClose={close} />
        : action && <InvitationDialog action={action} name={name} slug={slug} csrf={csrf} onClose={close} />}
    </>
  );
}
