import { Pictogram } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions, workspaceStatuses, type WorkspaceAction, type WorkspaceStatusTone } from '../../provider/src/inventory';
import type { Workspace } from '../../provider/src/workspaces';
import { isRecoveryAction, recoveryDialogId } from '../lib/recovery';
import { BrandingAction, workspaceBrandingHref } from './branding-actions';
import { InvitationAction } from './invitation-dialog';
import { RecoveryAction } from './recovery-actions';
import { WorkspaceActionMenu } from './workspace-action-menu';
import './workspace-inventory.css';

const statusIcons = {
  problem: 'alerte',
  todo: 'lien',
  done: 'coche',
  info: 'info',
} as const satisfies Record<Exclude<WorkspaceStatusTone, 'progress'>, string>;

function RowAction(props: { action: WorkspaceAction; workspace: Workspace; csrf: string }) {
  if (props.action === 'branding') return <BrandingAction {...props} />;
  if (isRecoveryAction(props.action)) return <RecoveryAction {...props} />;
  const { action, workspace, csrf } = props;
  return <InvitationAction action={action} slug={workspace.slug} name={workspace.name}
    label={workspaceActionLabel(action, workspace)} csrf={csrf} />;
}

function WorkspaceRow({ workspace, csrf }: { workspace: Workspace; csrf: string }) {
  const { slug, name, origin, status, brandingUnconfirmed } = workspace;
  const { label, detail, tone } = workspaceStatuses[status];
  const [primary, ...secondary] = workspaceActions(workspace);
  return (
    <tr role="row" id={`espace-${slug}`} tabIndex={-1}>
      <th role="rowheader" scope="row">
        <strong>{name}</strong>
        <span className="inventory-workspace-identifiers inventory-secondary">
          <span>{slug}</span>
          {origin && <span>{origin}</span>}
        </span>
      </th>
      <td role="cell">
        <span className="inventory-mobile-label" aria-hidden="true">Suivi</span>
        <span className="inventory-status" data-tone={tone}>
          {tone === 'progress'
            ? <span className="inventory-spinner" aria-hidden="true" />
            : <Pictogram name={statusIcons[tone]} />}
          {label}
        </span>
        <p className="inventory-secondary">{detail}</p>
        {Boolean(brandingUnconfirmed) && <p className="inventory-secondary">Dernière modification de l’apparence non confirmée.</p>}
      </td>
      <td role="cell">
        {primary && (
          <div className="inventory-row-actions">
            <RowAction action={primary} workspace={workspace} csrf={csrf} />
            {secondary.length > 0 && (
              <>
                <WorkspaceActionMenu
                  name={name} slug={slug} csrf={csrf}
                  items={secondary.map((action) => {
                    const label = workspaceActionLabel(action, workspace);
                    return action === 'branding'
                      ? { label, href: workspaceBrandingHref(slug) }
                      : { label, command: action };
                  })}
                />
                {secondary.filter(isRecoveryAction).map((action) => (
                  <RecoveryAction key={action} action={action} workspace={workspace} csrf={csrf}
                    dialogId={recoveryDialogId(slug, action)} />
                ))}
              </>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

export function WorkspaceInventory({ shown, total, csrf }: { shown: Workspace[]; total: number; csrf: string }) {
  if (!total) return (
    <div className="inventory-empty">
      <strong>Aucun espace pour l’instant.</strong>
      <p>Les espaces provisionnés apparaîtront ici, avec le suivi de leur déploiement et de leur première invitation.</p>
    </div>
  );
  if (!shown.length) return (
    <div className="inventory-empty">
      <strong>Aucun espace à traiter.</strong>
      <p>Les espaces qui demandent votre intervention apparaîtront ici.</p>
      <a href="/">Afficher tous les espaces</a>
    </div>
  );
  return (
    <div className="inventory-table-area">
      <table className="inventory-table" role="table" aria-labelledby="inventory-summary">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">Espace</th>
            <th role="columnheader" scope="col">Suivi</th>
            <th role="columnheader" scope="col">Actions</th>
          </tr>
        </thead>
        <tbody role="rowgroup">{shown.map((workspace) => <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={csrf} />)}</tbody>
      </table>
    </div>
  );
}
