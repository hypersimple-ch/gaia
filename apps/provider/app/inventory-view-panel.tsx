'use client';

import { Column, GaiaTable, TableBody, TableHeader } from '@gaia/ui';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { inventoryHref, inventoryView, inventoryViews, type InventoryView } from '../src/inventory-view';
import { RefreshInventory } from './refresh-inventory';
import './workspace-inventory.css';

type InventoryEntry = {
  name: string;
  slug: string;
  origin: string | null;
  pending: boolean;
  ready: boolean;
  blocked: boolean;
  content: ReactNode;
};

function normalized(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function InventoryViewPanel({ readAt, readingTime, recoveryNotice, rows }: {
  readAt: string;
  readingTime: string;
  recoveryNotice: ReactNode;
  rows: InventoryEntry[];
}) {
  const params = useSearchParams();
  const [{ view, query }, setCriteria] = useState(() => ({
    view: inventoryView(params.get('vue')), query: params.get('q') ?? '',
  }));
  useEffect(() => {
    // History updates also arrive asynchronously through Next. Read the current URL
    // rather than an intermediate snapshot, so rapid typing and filtering combine.
    const current = new URLSearchParams(window.location.search);
    setCriteria({ view: inventoryView(current.get('vue')), query: current.get('q') ?? '' });
  }, [params]);
  const needle = normalized(query.trim());
  const filtered = view !== 'tous' || Boolean(query);
  const shown = rows.filter(row => {
    if (view === 'a-traiter' && !row.pending) return false;
    if (view === 'invitation-prete' && !row.ready) return false;
    if (view === 'deploiement-bloque' && !row.blocked) return false;
    return [row.name, row.slug, row.origin ?? ''].some(value => normalized(value).includes(needle));
  });

  function navigate(nextView: InventoryView, nextQuery: string, replace = false) {
    const href = inventoryHref(nextView, nextQuery);
    setCriteria({ view: nextView, query: nextQuery });
    if (replace) window.history.replaceState(null, '', href);
    else window.history.pushState(null, '', href);
  }

  return (
    <>
      <div className="inventory-tools">
        <label className="inventory-search">
          <span className="inventory-control-label">Rechercher un espace</span>
          <input type="search" value={query} placeholder="Nom, identifiant ou domaine" onChange={event => navigate(view, event.target.value, true)} />
        </label>
        <div className="inventory-state">
          <label htmlFor="inventory-state" className="inventory-control-label">État</label>
          <select id="inventory-state" value={view} onChange={event => navigate(inventoryView(event.target.value), query)}>
            {Object.entries(inventoryViews).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <a className="provider-control provider-control-outline inventory-create" href="/workspaces/new">Créer un espace</a>
      </div>
      <div className="inventory-follow-up">
        <p className="inventory-secondary" role="status">{shown.length} sur {rows.length} espaces</p>
        <p className="inventory-secondary">Suivi relevé à <time dateTime={readAt}>{readingTime}</time></p>
        <RefreshInventory href={inventoryHref(view, query)} />
      </div>
      {params.has('reprise') && recoveryNotice}
      {!shown.length ? (
        <div className="inventory-empty">
          <strong>{filtered ? 'Aucun espace correspondant.' : 'Aucun espace pour l’instant.'}</strong>
          {filtered ? <button className="provider-control provider-control-outline" type="button" onClick={() => navigate('tous', '')}>Réinitialiser la recherche et les filtres</button>
            : <p>Les espaces provisionnés apparaîtront ici, avec le suivi de leur déploiement et de leur première invitation.</p>}
        </div>
      ) : (
        <div className="inventory-table-area">
          <GaiaTable heading="main-title" className="inventory-table" stackAt="46rem">
            <TableHeader>
              <Column id="workspace" isRowHeader>Entreprise</Column>
              <Column id="origin">Origine</Column>
              <Column id="status">État</Column>
              <Column id="actions">Action</Column>
            </TableHeader>
            <TableBody>{shown.map(row => row.content)}</TableBody>
          </GaiaTable>
        </div>
      )}
    </>
  );
}
