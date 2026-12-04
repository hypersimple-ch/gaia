import { needsAttention } from '../../../src/inventory';
import { WorkspaceNavigation } from '../../workspace-navigation';
import { slugPattern } from '../../../src/workspaces';
import { requireProviderSession } from '../../../lib/session';
import { ProviderConsole } from '../../provider-console';
import { NewWorkspaceForm } from './new-workspace-form';
import './new-workspace.css';

export default async function NewWorkspacePage() {
  const { auth, runtime } = await requireProviderSession();
  const spaces = runtime.workspaces.list();
  const countPending = spaces.reduce((count, space) => count + Number(needsAttention(space)), 0);
  return (
    <ProviderConsole title="Nouvel espace" csrf={auth.session.csrf}>
      <div className="inventory-tools">
        <WorkspaceNavigation view="new" total={spaces.length} countPending={countPending} />
      </div>
      <NewWorkspaceForm csrf={auth.session.csrf} slugPattern={slugPattern} />
    </ProviderConsole>
  );
}
