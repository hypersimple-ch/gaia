import { inventoryReadingTime, needsAttention, workspaceInventory } from '../src/inventory';
import { canRecoverDeployment } from '../src/workspaces';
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
  const { shown } = workspaceInventory(runtime.workspaces.list(), 'tous');
  const now = new Date();

  return (
    <ProviderConsole title="Espaces" csrf={auth.session.csrf} home>
      <InventoryViewPanel readingTime={inventoryReadingTime(now)}
        readAt={now.toISOString()} recoveryNotice={<RecoveryNotice result={reprise} />}
        rows={shown.map(workspace => ({
          name: workspace.name, slug: workspace.slug, origin: workspace.origin,
          pending: needsAttention(workspace), ready: workspace.status === 'ready',
          blocked: canRecoverDeployment(workspace.status),
          content: <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={auth.session.csrf} />,
        }))} />
    </ProviderConsole>
  );
}
