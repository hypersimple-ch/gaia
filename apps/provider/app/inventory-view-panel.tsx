'use client';

import { Table } from '@heroui/react';
import { GaiaTabNavigation, GaiaTable } from '@gaia/ui';
import { useSearchParams } from 'next/navigation';
import type { MouseEvent, ReactNode } from 'react';
import { inventoryHref, inventoryView, type InventoryView } from '../src/inventory-view';
import { RefreshInventory } from './refresh-inventory';
import './workspace-inventory.css';

function navigate(event: MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const anchor = event.target instanceof Element ? event.target.closest('a') : null;
  if (!anchor || ![inventoryHref('tous'), inventoryHref('a-traiter')].includes(anchor.getAttribute('href') ?? '')) return;
  event.preventDefault();
  if (anchor.href !== window.location.href) window.history.pushState(null, '', anchor.href);
}

export function InventoryViewPanel({ total, countPending, readAt, readingTime, recoveryNotice, rows }: {
  total: number;
  countPending: number;
  readAt: string;
  readingTime: string;
  recoveryNotice: ReactNode;
  rows: ReactNode[];
}) {
  const params = useSearchParams();
  const view = inventoryView(params.get('vue'));
  // The server orders actionable rows first; only display the corresponding prefix.
  const shown = view === 'a-traiter' ? rows.slice(0, countPending) : rows;

  function viewLink(target: InventoryView, label: string, count: number) {
    return (
      <a href={inventoryHref(target)} aria-current={view === target ? 'page' : undefined}>
        {label} <span className="inventory-count">{count}</span>
      </a>
    );
  }

  return (
    <>
      <div className="inventory-tools">
        <GaiaTabNavigation className="inventory-filter" aria-label="Espaces affichés" onClick={navigate}>
          {viewLink('tous', 'Tous', total)}
          {viewLink('a-traiter', 'À traiter', countPending)}
        </GaiaTabNavigation>
        <div className="inventory-follow-up">
          <p className="inventory-secondary">Suivi relevé à <time dateTime={readAt}>{readingTime}</time></p>
          <RefreshInventory href={inventoryHref(view)} />
        </div>
      </div>
      {params.has('reprise') && recoveryNotice}
      {!total ? (
        <div className="inventory-empty">
          <strong>Aucun espace pour l’instant.</strong>
          <p>Les espaces provisionnés apparaîtront ici, avec le suivi de leur déploiement et de leur première invitation.</p>
        </div>
      ) : !shown.length ? (
        <div className="inventory-empty" onClick={navigate}>
          <strong>Aucun espace à traiter.</strong>
          <p>Les espaces qui demandent votre intervention apparaîtront ici.</p>
          <a href={inventoryHref('tous')}>Afficher tous les espaces</a>
        </div>
      ) : (
        <div className="inventory-table-area">
          <GaiaTable heading="inventory-summary" className="inventory-table" stackAt="46rem">
            <Table.Header>
              <Table.Column id="workspace" isRowHeader>Espace</Table.Column>
              <Table.Column id="status">Suivi</Table.Column>
              <Table.Column id="actions">Actions</Table.Column>
            </Table.Header>
            <Table.Body>{shown}</Table.Body>
          </GaiaTable>
        </div>
      )}
    </>
  );
}
