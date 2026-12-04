import { GaiaTabNavigation } from '@gaia/ui';
import type { MouseEventHandler } from 'react';
import { inventoryHref, type InventoryView } from '../src/inventory-view';
import './workspace-inventory.css';

export function WorkspaceNavigation({ view, total, countPending, onClick }: {
  view: InventoryView | 'new'; total: number; countPending: number; onClick?: MouseEventHandler<HTMLElement>;
}) {
  return (
    <GaiaTabNavigation className="inventory-filter" aria-label="Espaces affichés" onClick={onClick}>
      <a href={inventoryHref('tous')} aria-current={view === 'tous' ? 'page' : undefined}>Tous <span className="inventory-count">{total}</span></a>
      <a href={inventoryHref('a-traiter')} aria-current={view === 'a-traiter' ? 'page' : undefined}>À traiter <span className="inventory-count">{countPending}</span></a>
      <a href="/workspaces/new" aria-current={view === 'new' ? 'page' : undefined}>Nouvel espace</a>
    </GaiaTabNavigation>
  );
}
