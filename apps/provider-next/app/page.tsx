import { Pictogram } from '@gaia/ui';
import { inventoryHref, inventoryReadingTime, inventoryView, workspaceInventory, type InventoryView } from '../../provider/src/inventory';
import { requireProviderSession } from '../lib/session';
import { ProviderConsole } from './provider-console';
import { RecoveryNotice } from './recovery-actions';
import { WorkspaceInventory } from './workspace-inventory';

export default async function ConsolePage({ searchParams }: {
  searchParams: Promise<{ vue?: string | string[]; reprise?: string | string[] }>;
}) {
  const { vue, reprise } = await searchParams;
  const view = inventoryView(Array.isArray(vue) ? vue[0] : vue);
  const { auth, runtime } = await requireProviderSession();
  const { shown, total, countPending, summary } = workspaceInventory(runtime.workspaces.list(), view);
  const now = new Date();

  function viewLink(target: InventoryView, label: string, count: number) {
    return (
      <a className="provider-control" href={inventoryHref(target)} aria-current={view === target ? 'page' : undefined}>
        {label} <span className="inventory-count">{count}</span>
      </a>
    );
  }

  return (
    <ProviderConsole title="Espaces" csrf={auth.session.csrf} home>
      <header className="inventory-heading">
        <p id="inventory-summary">{summary}</p>
        <a className="provider-control inventory-create" href="/workspaces/new">
          <Pictogram name="plus" /> Nouvel espace
        </a>
      </header>
      <div className="inventory-tools">
        <nav className="inventory-filter" aria-label="Espaces affichés">
          {viewLink('tous', 'Tous', total)}
          {viewLink('a-traiter', 'À traiter', countPending)}
        </nav>
        <p className="inventory-secondary">Suivi relevé à <time dateTime={now.toISOString()}>{inventoryReadingTime(now)}</time></p>
        <a className="provider-control inventory-refresh" href={inventoryHref(view)}>
          <Pictogram name="refaire" /> Actualiser le suivi
        </a>
      </div>
      <RecoveryNotice result={reprise} />
      <WorkspaceInventory shown={shown} total={total} csrf={auth.session.csrf} />
    </ProviderConsole>
  );
}
