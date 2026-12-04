'use client';

import { GaiaTabNavigation } from '@gaia/ui';
import type { MouseEventHandler } from 'react';
import { inventoryHref, type InventoryView } from '../src/inventory-view';
import './workspace-inventory.css';

export function WorkspaceNavigation({ view, total, countPending, onClick }: {
  view: InventoryView | 'new'; total: number; countPending: number; onClick?: MouseEventHandler<HTMLElement>;
}) {
  function viewLink(target: InventoryView, label: string, count: number) {
    return <a href={inventoryHref(target)} aria-current={view === target ? 'page' : undefined}>{label} <span className="inventory-count">{count}</span></a>;
  }

  return (
    <GaiaTabNavigation className="inventory-filter" aria-label="Espaces affichés" onClick={onClick}>
      {viewLink('tous', 'Tous', total)}
      {viewLink('a-traiter', 'À traiter', countPending)}
      <a href="/workspaces/new"
        onClick={event => {
          if (view === 'new' && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault();
          }
        }}
        aria-current={view === 'new' ? 'page' : undefined}>Nouvel espace</a>
    </GaiaTabNavigation>
  );
}
