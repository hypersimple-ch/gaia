import { timeOfDay } from '@gaia/provisioning/format';
import { needsAttention, workspaceInventory } from '../src/inventory';
import { canRecoverDeployment } from '../src/workspaces';
import { requireProviderSession } from '../lib/session';
import { ProviderConsole } from './provider-console';
import { InventoryViewPanel } from './inventory-view-panel';
import { WorkspaceRow } from './workspace-inventory';
import { consoleTabTitle } from '../src/page-title';

export const metadata = { title: consoleTabTitle('Espaces') };

export default async function ConsolePage() {
  const { auth, runtime } = await requireProviderSession();
  const { shown } = workspaceInventory(runtime.workspaces.list(), 'tous');
  const now = new Date();

  return (
    <ProviderConsole title="Espaces" csrf={auth.session.csrf} email={auth.email} home>
      <InventoryViewPanel readingTime={timeOfDay(now)}
        readAt={now.toISOString()}
        rows={shown.map(workspace => ({
          name: workspace.name, slug: workspace.slug, origin: workspace.origin,
          pending: needsAttention(workspace), ready: workspace.status === 'ready',
          blocked: canRecoverDeployment(workspace.status),
          content: <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={auth.session.csrf} />,
        }))} />
    </ProviderConsole>
  );
}
