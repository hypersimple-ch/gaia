import { Notice } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions } from '../src/inventory';
import type { Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { workspaceRecoveryHref, type WorkspaceSearchParams } from '../src/workspace-sheet';
import { RecoveryForm } from './recovery-form';

export function WorkspaceRecovery({ workspace, csrf, scope }: { workspace: Workspace; csrf: string; scope: WorkspaceSearchParams }) {
  const actions = workspaceActions(workspace).filter(isRecoveryAction);
  const pending = workspace.status === 'issuing' || workspace.status === 'deploying';
  if (!actions.length && !pending && !scope.reprise) return null;
  return (
    <section className="sheet-recovery" aria-labelledby="recovery-title">
      <h2 id="recovery-title">Reprise du déploiement</h2>
      <RecoveryNotice result={scope.reprise} />
      {pending && <p>Une opération est en cours. Actualisez le suivi pour consulter son résultat.</p>}
      {actions.map(action => <RecoveryFields key={action} workspace={workspace} action={action} csrf={csrf} scope={scope} />)}
      <a href={workspaceRecoveryHref(workspace.slug, scope)} className="provider-control provider-control-outline">Actualiser le suivi</a>
    </section>
  );
}

function RecoveryFields({ workspace, action, csrf, scope }: { workspace: Workspace; action: 'recover' | 'resume' | 'secret'; csrf: string; scope: WorkspaceSearchParams }) {
  const secret = action !== 'resume';
  const askOrigin = action === 'recover' && !workspace.origin;
  return (
    <RecoveryForm slug={workspace.slug} label={secret ? 'Reprendre sur l’instance vérifiée' : workspaceActionLabel(action, workspace)}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="vue" value={typeof scope.vue === 'string' ? scope.vue : ''} />
      <input type="hidden" name="q" value={typeof scope.q === 'string' ? scope.q : ''} />
      {secret && <>
        <h3>{workspaceActionLabel(action, workspace).replace(/…$/, '')}</h3>
        <p>{action === 'recover' ? 'Vérifiez l’état de l’instance dans l’outil d’exploitation avant de reprendre.' : 'Si le secret a changé, récupérez le secret de cette instance dans l’outil d’exploitation.'}</p>
        {askOrigin && <div className="gaia-text-field">
          <label htmlFor="recovery-origin" className="gaia-label">Origine HTTPS confirmée</label>
          <small id="recovery-origin-hint">Sans barre oblique finale.</small>
          <input id="recovery-origin" className="gaia-input" type="url" name="origin" required maxLength={512} aria-describedby="recovery-origin-hint" />
        </div>}
        <div className="gaia-text-field">
          <label htmlFor="recovery-secret" className="gaia-label">Secret de provisionnement</label>
          <input id="recovery-secret" className="gaia-input" type="password" name="provisionSecret" required maxLength={512} />
        </div>
      </>}
    </RecoveryForm>
  );
}

function RecoveryNotice({ result }: { result: string | string[] | undefined }) {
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
