'use client';

import { Cell, Row } from 'react-aria-components';
import type { ComponentProps, ReactNode } from 'react';

function renderActionsCell(props: ComponentProps<'td'> | ComponentProps<'div'>) {
  // The inventory is a native (non-virtualized) table.
  const { onKeyDownCapture, ...cell } = props as ComponentProps<'td'>;
  return <td {...cell} onKeyDownCapture={event => {
    // Give the menu its native first/last-item shortcuts. All other keys,
    // including Left/Right between actions, remain grid navigation.
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown')
      && event.target instanceof HTMLButtonElement && ['menu', 'true'].includes(event.target.ariaHasPopup ?? '')) return;
    onKeyDownCapture?.(event);
  }} />;
}

// The collection nodes are client-side; the provider keeps rendering the row content,
// which reads server-only inventory state.
export function InventoryRow({ slug, name, space, status, actions }: {
  slug: string;
  name: string;
  space: ReactNode;
  status: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Row id={slug} textValue={name}>
      <Cell>{space}</Cell>
      <Cell data-label="Suivi">{status}</Cell>
      <Cell render={renderActionsCell}>{actions}</Cell>
    </Row>
  );
}
