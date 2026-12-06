'use client';

import { Cell, Row } from '@gaia/ui';
import type { ComponentProps, ReactNode } from 'react';
import { restoreInventoryMenuFocus } from './inventory-focus';

function renderActionsCell(props: ComponentProps<'td'> | ComponentProps<'div'>) {
  // The inventory is a native (non-virtualized) table.
  const { onKeyDownCapture, ...cell } = props as ComponentProps<'td'>;
  return <td {...cell} onKeyDownCapture={event => {
    // Portalled menus/dialogues still bubble through this React cell; let their
    // own keyboard handlers close them without the grid moving focus to a row action.
    if (event.target instanceof Element && !event.currentTarget.contains(event.target)) {
      if (event.key === 'Escape' && event.target.closest('[role="menu"]')) {
        const trigger = event.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"][aria-expanded="true"]');
        if (trigger) restoreInventoryMenuFocus(trigger);
      }
      return;
    }
    // Give the menu its native first/last-item shortcuts. All other keys,
    // including Left/Right between actions, remain grid navigation.
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown')
      && event.target instanceof HTMLButtonElement && ['menu', 'true'].includes(event.target.ariaHasPopup ?? '')) return;
    onKeyDownCapture?.(event);
  }} />;
}

// The collection nodes are client-side; the provider keeps rendering the row content,
// which reads server-only inventory state.
export function InventoryRow({ slug, name, space, origin, status, actions }: {
  slug: string;
  name: string;
  space: ReactNode;
  origin: ReactNode;
  status: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Row id={slug} textValue={name}>
      <Cell>{space}</Cell>
      <Cell data-label="Origine">{origin}</Cell>
      <Cell data-label="État">{status}</Cell>
      <Cell render={renderActionsCell}>{actions}</Cell>
    </Row>
  );
}
