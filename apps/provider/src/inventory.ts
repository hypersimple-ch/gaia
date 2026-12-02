import { canEditBranding, reissueStatuses, type Workspace } from './workspaces.ts';

// problem : une action de l'opérateur débloque l'espace ; todo : la suite normale attend l'opérateur.
export type WorkspaceStatusTone = 'problem' | 'todo' | 'progress' | 'done' | 'info';
type WorkspaceStatus = { label: string; detail: string; tone: WorkspaceStatusTone };

export const workspaceStatuses: Record<Workspace['status'], WorkspaceStatus> = {
  deploying: { label: 'Déploiement en cours', detail: 'Cette étape peut prendre plusieurs minutes.', tone: 'progress' },
  deployment_uncertain: { label: 'Déploiement non confirmé', detail: 'Vérifiez son état dans l’outil d’exploitation avant de reprendre.', tone: 'problem' },
  subnet_exhausted: { label: 'Sous-réseaux Docker épuisés', detail: 'Docker a refusé la création du réseau de cet espace. Libérez un sous-réseau inutilisé ou augmentez le pool Docker, puis terminez le déploiement dans l’outil d’exploitation avant de reprendre.', tone: 'problem' },
  provision_failed: { label: 'Échec du déploiement', detail: 'Le provisionneur a signalé une erreur. Vérifiez le déploiement dans l’outil d’exploitation, puis reprenez une fois l’espace prêt.', tone: 'problem' },
  issuing: { label: 'Préparation de l’invitation', detail: 'Cette étape est en cours.', tone: 'progress' },
  invitation_pending: { label: 'Invitation non confirmée', detail: 'Reprenez cette étape sans redéployer l’espace.', tone: 'problem' },
  invitation_blocked: { label: 'Reprise refusée', detail: 'L’instance refuse la reprise : invitation déjà acceptée, expirée ou différente. Aucun nouveau lien n’a été créé par la console.', tone: 'problem' },
  ready: { label: 'Invitation prête', detail: 'Transmettez le lien en privé au premier administrateur.', tone: 'todo' },
  complete: { label: 'Transmission confirmée', detail: 'Le lien n’est plus conservé dans la console.', tone: 'done' },
  expired: { label: 'Invitation expirée', detail: 'Vous pouvez renouveler la première invitation.', tone: 'problem' },
  reissuing: { label: 'Renouvellement en cours', detail: 'Un nouveau lien est en préparation.', tone: 'progress' },
  reissue_uncertain: { label: 'Renouvellement non confirmé', detail: 'Le lien précédent n’est plus affiché. Vous pouvez renouveler le lien ou soumettre à nouveau l’adresse corrigée.', tone: 'problem' },
  invitation_closed: { label: 'Renouvellement refusé', detail: 'L’instance refuse le renouvellement : la première invitation a déjà été utilisée ou n’existe pas.', tone: 'info' },
};

export type WorkspaceAction = 'handoff' | 'resume' | 'recover' | 'secret' | 'reissue' | 'email' | 'branding';
const actionLabels: Record<WorkspaceAction, string> = {
  handoff: 'Afficher le lien',
  resume: 'Reprendre l’invitation',
  recover: 'Renseigner le déploiement vérifié…',
  secret: 'Corriger le secret de provisionnement…',
  reissue: 'Renouveler le lien…',
  email: 'Corriger l’adresse e-mail…',
  branding: 'Modifier l’apparence',
};

export function workspaceActionLabel(action: WorkspaceAction, workspace: Workspace) {
  return action === 'branding' && workspace.brandingUnconfirmed ? 'Vérifier l’apparence' : actionLabels[action];
}

// L’action principale précède les actions secondaires, dans leur ordre d’affichage.
export function workspaceActions(workspace: Workspace) {
  const { status } = workspace;
  const reissuable = reissueStatuses.includes(status);
  const blocked = workspaceStatuses[status].tone === 'problem';
  const actions: WorkspaceAction[] = [];
  if (status === 'ready') actions.push('handoff');
  if (status === 'invitation_pending') actions.push('resume');
  if (status === 'deployment_uncertain' || status === 'subnet_exhausted' || status === 'provision_failed') actions.push('recover');
  if (reissuable && blocked) actions.push('reissue');
  if (canEditBranding(workspace)) actions.push('branding');
  if (reissuable && !blocked) actions.push('reissue');
  if (reissuable) actions.push('email');
  if (status === 'invitation_pending') actions.push('secret');
  return actions;
}

export type InventoryView = 'tous' | 'a-traiter';

export function inventoryView(value: unknown): InventoryView {
  return value === 'a-traiter' ? 'a-traiter' : 'tous';
}

export function inventoryHref(view: InventoryView) {
  return view === 'a-traiter' ? '/?vue=a-traiter' : '/';
}

export function workspaceInventory(workspaces: Workspace[], view: InventoryView) {
  const pending: Workspace[] = [];
  const other: Workspace[] = [];
  for (const workspace of workspaces) {
    const { tone } = workspaceStatuses[workspace.status];
    if (workspace.brandingUnconfirmed || tone === 'problem' || tone === 'todo') pending.push(workspace);
    else if (view === 'tous') other.push(workspace);
  }
  const total = workspaces.length;
  const countPending = pending.length;
  // Les espaces qui attendent l’opérateur passent d’abord ; chaque groupe garde son ordre.
  for (const workspace of other) pending.push(workspace);
  const summary = total
    ? `${total} ${total > 1 ? 'espaces' : 'espace'}. ${countPending ? `${countPending} ${countPending > 1 ? 'demandent' : 'demande'} une action de votre part.` : 'Aucun ne demande d’action de votre part.'}`
    : 'Aucun espace provisionné.';
  return { shown: pending, total, countPending, summary };
}

const timeFormat = new Intl.DateTimeFormat('fr-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' });
export function inventoryReadingTime(date: Date) {
  const parts = Object.fromEntries(timeFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.hour} h ${parts.minute}`;
}
