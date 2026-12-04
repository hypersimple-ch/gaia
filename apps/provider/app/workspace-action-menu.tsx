'use client';

import { GaiaDropdown, Pictogram, type GaiaDropdownItem } from '@gaia/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { WorkspaceAction } from '../src/inventory';
import { InvitationDialog } from './invitation-dialog';
import { RecoveryDialog } from './recovery-dialog';
import { restoreInventoryMenuFocus } from './inventory-focus';

export function WorkspaceActionMenu({ name, slug, originKnown, csrf, items }: {
  name: string; slug: string; originKnown: boolean; csrf: string; items: GaiaDropdownItem<WorkspaceAction>[];
}) {
  const [action, setAction] = useState<Exclude<WorkspaceAction, 'branding' | 'resume'> | null>(null);
  const [ready, setReady] = useState(false);
  // React Aria replaces the server-rendered collection when it mounts.
  useEffect(() => setReady(true), []);
  const returnFocus = useRef<() => void>(null);
  const menuIcon = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => {
    // Remove the dialog's focus scope before returning to the menu trigger.
    flushSync(() => setAction(null));
    returnFocus.current?.();
    const trigger = menuIcon.current?.closest('button');
    if (trigger) restoreInventoryMenuFocus(trigger);
  }, []);

  function openAction(selected: WorkspaceAction, restore: () => void) {
    if (selected !== 'branding' && selected !== 'resume') {
      returnFocus.current = restore;
      setAction(selected);
    }
  }

  return (
    <>
      <GaiaDropdown label={`Autres actions : ${name}`} trigger={<span className="inventory-menu-icon" ref={menuIcon}><Pictogram name="plus3" /></span>}
        triggerClassName={`provider-control inventory-more${ready ? ' inventory-more--ready' : ''}`} items={items} onCommand={openAction} />
      {(action === 'recover' || action === 'secret')
        ? <RecoveryDialog action={action} name={name} slug={slug} originKnown={originKnown} csrf={csrf} onClose={close} />
        : action && <InvitationDialog action={action} name={name} slug={slug} csrf={csrf} onClose={close} />}
    </>
  );
}
