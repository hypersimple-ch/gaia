import { GaiaBreadcrumb } from '@gaia/ui';
import { slugPattern } from '../../../src/workspaces';
import { requireProviderSession } from '../../../lib/session';
import { consoleTabTitle } from '../../../src/page-title';
import { ProviderConsole } from '../../provider-console';
import { NewWorkspaceForm } from './new-workspace-form';
import './new-workspace.css';

export const metadata = { title: consoleTabTitle('Nouvel espace') };

export default async function NewWorkspacePage() {
  const { auth } = await requireProviderSession();
  return (
    <ProviderConsole
      title="Nouvel espace"
      titleInfo={<p>Le déploiement d’un nouvel espace isolé peut prendre plusieurs minutes.</p>}
      titleInfoLabel="Informations sur la création d’un espace"
      csrf={auth.session.csrf}
      email={auth.email}
    >
      <GaiaBreadcrumb items={[{ label: 'Espaces', href: '/' }, { label: 'Nouvel espace', current: true }]} />
      <NewWorkspaceForm csrf={auth.session.csrf} slugPattern={slugPattern} />
    </ProviderConsole>
  );
}
