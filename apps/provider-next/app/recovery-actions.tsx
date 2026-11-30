import { Notice } from '@gaia/ui';
import { workspaceActionLabel, type WorkspaceAction } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { RecoveryDialogTrigger } from './recovery-dialog';

export function RecoveryAction({ action, workspace, csrf }: {
  action: WorkspaceAction; workspace: Workspace; csrf: string;
}) {
  if (!isRecoveryAction(action)) return null;
  const label = workspaceActionLabel(action, workspace);
  const { slug, name, origin } = workspace;

  if (action === 'resume') return (
    <form action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`} method="post">
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="action" value={action} />
      <button className="provider-control" type="submit">{label}</button>
    </form>
  );

  return <RecoveryDialogTrigger action={action} slug={slug} name={name} originKnown={Boolean(origin)} csrf={csrf} label={label} />;
}

export function RecoveryNotice({ result }: { result: string | string[] | undefined }) {
  let message: string;
  switch (result) {
    case 'recover': message = 'Vérifiez l’origine HTTPS et le secret de provisionnement, puis réessayez.'; break;
    case 'secret': message = 'Le secret de provisionnement est invalide. Vérifiez-le dans l’outil d’exploitation, puis réessayez.'; break;
    case 'resume': message = 'Impossible de reprendre l’invitation. Vérifiez l’instance et son secret de provisionnement.'; break;
    case 'etat': message = 'Cette reprise n’est plus possible dans l’état actuel de l’espace. Consultez le suivi.'; break;
    default: return null;
  }
  return <Notice error>{message}</Notice>;
}
