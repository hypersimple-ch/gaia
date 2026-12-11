import { GaiaSpinner, Pictogram } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions, workspaceStatuses, type WorkspaceStatusTone } from '../src/inventory';
import { canEditWorkspaceSettings, type Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { InventoryRow } from './inventory-row';
import { InventoryRowMenu } from './inventory-row-menu';
import { InvitationAction } from './invitation-dialog';
import { WorkspaceSheetLink } from './workspace-sheet-link';

const statusIcons = {
  problem: 'alerte',
  todo: 'lien',
  done: 'coche',
  info: 'info',
} as const satisfies Record<Exclude<WorkspaceStatusTone, 'progress'>, string>;

export function WorkspaceRow({ workspace, csrf }: { workspace: Workspace; csrf: string }) {
  const { slug, name, origin, status, brandingUnconfirmed } = workspace;
  const { label, detail, tone } = workspaceStatuses[status];
  const actions = workspaceActions(workspace);
  const primary = actions[0];
  const recovery = actions.find(isRecoveryAction);
  const clientHref = origin && canEditWorkspaceSettings(workspace) ? origin : undefined;
  const primaryAction = status === 'ready' ? (
    <InvitationAction action="handoff" slug={slug} name={name} csrf={csrf} label={workspaceActionLabel('handoff', workspace)} />
  ) : recovery ? (
    <WorkspaceSheetLink slug={slug} recovery className="gaia-table-action" aria-describedby={`espace-${slug}`}>
      {workspaceActionLabel(recovery, workspace).replace(/…$/, '')}
    </WorkspaceSheetLink>
  ) : primary === 'reissue' ? (
    <WorkspaceSheetLink slug={slug} section="access" className="gaia-table-action" aria-describedby={`espace-${slug}`}>
      Voir les accès
    </WorkspaceSheetLink>
  ) : brandingUnconfirmed ? (
    <WorkspaceSheetLink slug={slug} className="gaia-table-action" aria-describedby={`espace-${slug}`}>
      Vérifier l’apparence
    </WorkspaceSheetLink>
  ) : null;

  return (
    <InventoryRow slug={slug} name={name}
      space={
        <>
          <WorkspaceSheetLink slug={slug} className="inventory-workspace-name" id={`espace-${slug}`}>{name}</WorkspaceSheetLink>
          <span className="inventory-workspace-identifiers inventory-secondary">
            <span>{slug}</span>
          </span>
        </>
      }
      origin={origin ? canEditWorkspaceSettings(workspace) ? <a className="inventory-origin-link" href={origin}>{origin}</a> : <span className="inventory-secondary">{origin}</span> : <span className="inventory-secondary">Non confirmée</span>}
      status={
        <>
          <span className="inventory-status" data-tone={tone}>
            {tone === 'progress'
              ? <GaiaSpinner />
              : <Pictogram name={statusIcons[tone]} />}
            {label}
          </span>
          <p className="inventory-secondary">{detail}</p>
          {Boolean(brandingUnconfirmed) && <p className="inventory-secondary">Dernière modification de l’apparence non confirmée.</p>}
        </>
      }
      actions={
        <div className="inventory-row-actions">
          {primaryAction}
          <InventoryRowMenu slug={slug} name={name} clientHref={clientHref} />
        </div>
      }
    />
  );
}
