'use client';

import { ActionButton, ActionLink, Column, GaiaEmptyState, GaiaSearchField, GaiaSelect, GaiaTable, TableBody, TableHeader } from '@gaia/ui';
import { useSearchParams } from 'next/navigation';
import { writtenNumber } from '@gaia/provisioning/format';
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

const viewItems = Object.entries(inventoryViews).map(([id, label]) => ({ id, label }));

function normalized(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function InventoryViewPanel({ readAt, readingTime, rows }: {
  readAt: string;
  readingTime: string;
  rows: InventoryEntry[];
}) {
  const params = useSearchParams();
  const [{ view, query }, setCriteria] = useState(() => ({
    view: inventoryView(params.get('vue')), query: params.get('q') ?? '',
  }));
  useEffect(() => {
    // History updates also arrive asynchronously through Next. Read the current URL
    // rather than an intermediate snapshot, so rapid typing and filtering combine.
    const readAddress = () => {
      const current = new URLSearchParams(window.location.search);
      setCriteria({ view: inventoryView(current.get('vue')), query: current.get('q') ?? '' });
    };
    readAddress();
    // Back before Next gave a new address here leads to the address Next still knows: `params` never
    // changes then, only the history says where one is.
    window.addEventListener('popstate', readAddress);
    return () => window.removeEventListener('popstate', readAddress);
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
        <GaiaSearchField
          className="inventory-search"
          label="Rechercher un espace"
          placeholder="Nom, identifiant ou domaine"
          value={query}
          onChange={value => navigate(view, value, true)}
        />
        <GaiaSelect
          name="vue"
          label="État"
          className="inventory-state"
          triggerClassName="inventory-state-trigger"
          items={viewItems}
          selectedKey={view}
          onSelectionChange={value => navigate(inventoryView(value), query)}
          getTextValue={item => item.label}
          renderValue={item => item?.label ?? inventoryViews.tous}
          renderItem={item => item.label}
        />
        <ActionLink className="inventory-create" href="/workspaces/new" variant="primary">
          Créer un espace
        </ActionLink>
      </div>
      {!shown.length ? (
        <GaiaEmptyState
          className="inventory-empty"
          title={filtered ? 'Aucun espace correspondant.' : 'Aucun espace pour l’instant.'}
          description={filtered
            ? 'Modifiez la recherche ou réinitialisez le filtre pour retrouver vos espaces.'
            : 'Les espaces provisionnés apparaîtront ici, avec le suivi de leur déploiement et de leur première invitation.'}
          action={filtered
            ? <ActionButton variant="secondary" onPress={() => navigate('tous', '')}>Réinitialiser la recherche et les filtres</ActionButton>
            : undefined}
        />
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
      <div className="inventory-follow-up">
        <p className="inventory-secondary" role="status">
          {writtenNumber(shown.length)} sur {writtenNumber(rows.length)} {rows.length > 1 ? 'espaces' : 'espace'}
        </p>
        <div className="inventory-follow-up-meta">
          <p className="inventory-secondary">Suivi relevé à <time dateTime={readAt}>{readingTime}</time></p>
          <RefreshInventory href={inventoryHref(view, query)} />
        </div>
      </div>
    </>
  );
}
