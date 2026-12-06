import { slugPattern } from '../../../src/workspaces';
import { requireProviderSession } from '../../../lib/session';
import { ProviderConsole } from '../../provider-console';
import { NewWorkspaceForm } from './new-workspace-form';
import './new-workspace.css';

export default async function NewWorkspacePage() {
  const { auth } = await requireProviderSession();
  return (
    <ProviderConsole title="Nouvel espace" csrf={auth.session.csrf}>
      <NewWorkspaceForm csrf={auth.session.csrf} slugPattern={slugPattern} />
    </ProviderConsole>
  );
}
