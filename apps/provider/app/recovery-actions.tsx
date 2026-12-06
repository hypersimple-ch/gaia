import { Notice } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions } from '../src/inventory';
import type { Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { workspaceRecoveryHref, type WorkspaceSearchParams } from '../src/workspace-sheet';
import { RecoveryForm, RecoveryFormGroup, RecoveryInput } from './recovery-form';
import { RecoveryRefresh } from './recovery-refresh';

export function hasWorkspaceRecovery(workspace: Workspace, scope: WorkspaceSearchParams) {
  return workspaceActions(workspace).some(isRecoveryAction) || workspace.status === 'issuing' || workspace.status === 'deploying' || Boolean(scope.reprise);
}

export function WorkspaceRecovery({ workspace, csrf, scope }: { workspace: Workspace; csrf: string; scope: WorkspaceSearchParams }) {
  const actions = workspaceActions(workspace).filter(isRecoveryAction);
  const pending = workspace.status === 'issuing' || workspace.status === 'deploying';
  if (!hasWorkspaceRecovery(workspace, scope)) return null;
  return (
    <section className="sheet-recovery" aria-labelledby="reprise">
      <h2 id="reprise" tabIndex={-1}>Reprise du déploiement</h2>
      <RecoveryNotice result={scope.reprise} />
      {pending && <p>Une opération est en cours. Actualisez le suivi pour consulter son résultat.</p>}
      <RecoveryFormGroup key={typeof scope.reprise === 'string' ? scope.reprise : ''}>
        {actions.map(action => <RecoveryFields key={action} workspace={workspace} action={action} csrf={csrf} scope={scope} />)}
      </RecoveryFormGroup>
      <RecoveryRefresh href={workspaceRecoveryHref(workspace.slug, scope)} />
    </section>
  );
}

function RecoveryFields({ workspace, action, csrf, scope }: { workspace: Workspace; action: 'recover' | 'resume' | 'secret'; csrf: string; scope: WorkspaceSearchParams }) {
  const secret = action !== 'resume';
  const askOrigin = action === 'recover' && !workspace.origin;
  return (
    <RecoveryForm slug={workspace.slug} id={action} resettable={secret} label={secret ? 'Reprendre sur l’instance vérifiée' : workspaceActionLabel(action, workspace)}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="vue" value={typeof scope.vue === 'string' ? scope.vue : ''} />
      <input type="hidden" name="q" value={typeof scope.q === 'string' ? scope.q : ''} />
      {secret && <>
        <h3>{workspaceActionLabel(action, workspace).replace(/…$/, '')}</h3>
        <p>{action === 'recover' ? 'Vérifiez l’état de l’instance dans l’outil d’exploitation avant de reprendre.' : 'Si le secret a changé, récupérez le secret de cette instance dans l’outil d’exploitation.'}</p>
        {askOrigin && <RecoveryInput name="origin" label="Origine HTTPS confirmée" type="url" help="Sans barre oblique finale." invalidMessage="Indiquez l’origine HTTPS confirmée." />}
        <RecoveryInput name="provisionSecret" label="Secret de provisionnement" type="password" invalidMessage="Indiquez le secret de provisionnement." initialError={scope.reprise === 'secret' ? 'Le secret de provisionnement est invalide. Vérifiez-le dans l’outil d’exploitation, puis réessayez.' : undefined} />
      </>}
    </RecoveryForm>
  );
}

function RecoveryNotice({ result }: { result: string | string[] | undefined }) {
  let message: string;
  switch (result) {
    case 'recover': message = 'Vérifiez l’origine HTTPS et le secret de provisionnement, puis réessayez.'; break;
    case 'resume': message = 'Impossible de reprendre l’invitation. Vérifiez l’instance et son secret de provisionnement.'; break;
    case 'etat': message = 'Cette reprise n’est plus possible dans l’état actuel de l’espace. Consultez le suivi.'; break;
    default: return null;
  }
  return <Notice error>{message}</Notice>;
}
