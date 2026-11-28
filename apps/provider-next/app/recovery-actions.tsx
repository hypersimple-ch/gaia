import { Notice, Pictogram } from '@gaia/ui';
import { workspaceActionLabel, type WorkspaceAction } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { RecoveryDialog } from './recovery-dialog';
import './recovery-actions.css';

export function RecoveryAction({ action, workspace, csrf, dialogId }: {
  action: WorkspaceAction; workspace: Workspace; csrf: string; dialogId?: string;
}) {
  if (!isRecoveryAction(action)) return null;
  const label = workspaceActionLabel(action, workspace);
  const endpoint = `/api/workspaces/${encodeURIComponent(workspace.slug)}/recovery`;
  const fields = <><input type="hidden" name="csrf" value={csrf} /><input type="hidden" name="action" value={action} /></>;

  if (action === 'resume') return (
    <form action={endpoint} method="post">
      {fields}
      <button className="provider-control" type="submit">{label}</button>
    </form>
  );

  const id = dialogId ?? `${action}-${workspace.slug}`;
  const recover = action === 'recover';
  const askOrigin = recover && !workspace.origin;
  return (
    <>
      {!dialogId && <button className="provider-control" type="button" {...{ command: 'show-modal', commandfor: id }}>{label}</button>}
      <RecoveryDialog id={id}>
        <h1 id={`${id}-title`}>{recover ? 'Renseigner le déploiement vérifié' : 'Corriger le secret de provisionnement'}</h1>
        <p id={`${id}-subject`} className="inventory-secondary">« {workspace.name} »</p>
        <form className="gaia-form" action={endpoint} method="post" autoComplete="off">
          {fields}
          {recover && <p className="recovery-check"><Pictogram name="alerte" /> Vérifiez l’état de l’instance dans l’outil d’exploitation avant de reprendre.</p>}
          {askOrigin && (
            <div className="text-field">
              <label className="label" htmlFor={`${id}-origin`}>Origine HTTPS confirmée</label>
              <input className="input" id={`${id}-origin`} name="origin" type="url" required maxLength={512} autoFocus aria-describedby={`${id}-origin-help`} />
              <p id={`${id}-origin-help`} className="description">Sans barre oblique finale.</p>
            </div>
          )}
          <div className="text-field">
            <label className="label" htmlFor={`${id}-secret`}>Secret de provisionnement</label>
            <input className="input" id={`${id}-secret`} name="provisionSecret" type="password" required maxLength={512} autoFocus={!askOrigin} />
          </div>
          <div className="provider-form-actions">
            <button type="button" className="provider-control" {...{ command: 'close', commandfor: id }}>Annuler</button>
            <button type="submit" className="provider-control primary-action">Reprendre sur l’instance vérifiée</button>
          </div>
        </form>
      </RecoveryDialog>
    </>
  );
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
