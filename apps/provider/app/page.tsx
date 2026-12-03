import { Pictogram } from '@gaia/ui';
import { inventoryReadingTime, workspaceInventory } from '../src/inventory';
import { requireProviderSession } from '../lib/session';
import { ProviderConsole } from './provider-console';
import { InventoryViewPanel } from './inventory-view-panel';
import { RecoveryNotice } from './recovery-actions';
import { WorkspaceRow } from './workspace-inventory';

export default async function ConsolePage({ searchParams }: {
  searchParams: Promise<{ vue?: string | string[]; reprise?: string | string[] }>;
}) {
  const { reprise } = await searchParams;
  const { auth, runtime } = await requireProviderSession();
  const { shown, total, countPending, summary } = workspaceInventory(runtime.workspaces.list(), 'tous');
  const now = new Date();

  return (
    <ProviderConsole title="Espaces" csrf={auth.session.csrf} home>
      <header className="inventory-heading">
        <p id="inventory-summary">{summary}</p>
        <a className="provider-control inventory-create" href="/workspaces/new">
          <Pictogram name="plus" /> Nouvel espace
        </a>
      </header>
      <InventoryViewPanel total={total} countPending={countPending} readingTime={inventoryReadingTime(now)}
        readAt={now.toISOString()} recoveryNotice={<RecoveryNotice result={reprise} />}
        rows={shown.map(workspace => <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={auth.session.csrf} />)} />
    </ProviderConsole>
  );
}
