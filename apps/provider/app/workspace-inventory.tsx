import { ActionText, GaiaInfoButton, GaiaSpinner, Pictogram } from '@gaia/ui';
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
      <ActionText>{workspaceActionLabel(recovery, workspace)}</ActionText>
    </WorkspaceSheetLink>
  ) : primary === 'reissue' ? (
    <WorkspaceSheetLink slug={slug} section="access" className="gaia-table-action" aria-describedby={`espace-${slug}`}>
      <ActionText>Voir les accès</ActionText>
    </WorkspaceSheetLink>
  ) : brandingUnconfirmed ? (
    <WorkspaceSheetLink slug={slug} className="gaia-table-action" aria-describedby={`espace-${slug}`}>
      <ActionText>Vérifier l’apparence</ActionText>
    </WorkspaceSheetLink>
  ) : null;

  return (
    <InventoryRow slug={slug} name={name}
      space={<WorkspaceSheetLink slug={slug} className="inventory-workspace-name" id={`espace-${slug}`}>{name}</WorkspaceSheetLink>}
      origin={origin ? canEditWorkspaceSettings(workspace) ? <a className="inventory-origin-link" href={origin}>{origin}</a> : <span className="inventory-secondary">{origin}</span> : <span className="inventory-secondary">Non confirmée</span>}
      status={
        <>
          {/* The status alone, its explanation behind the ⓘ that follows it (#363). An apparence that is not
              confirmed is a status too: it stays in the open. */}
          <span className="gaia-heading-info inventory-status-line">
            <span className="inventory-status" data-tone={tone}>
              {tone === 'progress'
                ? <GaiaSpinner className="gaia-text-pictogram" />
                : <Pictogram name={statusIcons[tone]} className="gaia-text-pictogram" />}
              {label}
            </span>
            <GaiaInfoButton label={`Explication de l’état de ${name}`}>
              <p>{detail}</p>
            </GaiaInfoButton>
          </span>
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
