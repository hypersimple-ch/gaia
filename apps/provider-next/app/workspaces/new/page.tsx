import { slugPattern } from '../../../../provider/src/workspaces';
import { requireProviderSession } from '../../../lib/session';
import { ProviderConsole } from '../../provider-console';
import { NewWorkspaceForm } from './new-workspace-form';
import './new-workspace.css';

export default async function NewWorkspacePage() {
  const { auth } = await requireProviderSession();
  return (
    <ProviderConsole title="Nouvel espace" csrf={auth.session.csrf}>
      <p className="workspace-create-intro">
        La console déploie une instance et sa base pour cet espace, puis prépare l’invitation du premier administrateur.
        Tous les champs sont obligatoires, sauf le logo.
      </p>
      <NewWorkspaceForm csrf={auth.session.csrf} slugPattern={slugPattern} />
    </ProviderConsole>
  );
}
