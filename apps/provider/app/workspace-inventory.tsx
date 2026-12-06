import { Pictogram, type GaiaDropdownItem } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions, workspaceStatuses, type WorkspaceAction, type WorkspaceStatusTone } from '../src/inventory';
import { canEditWorkspaceSettings, type Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { BrandingAction, workspaceBrandingHref } from './branding-actions';
import { InventoryRow } from './inventory-row';
import { InvitationAction } from './invitation-dialog';
import { RecoveryAction } from './recovery-actions';
import { WorkspaceActionMenu } from './workspace-action-menu';
import { WorkspaceSheetLink } from './workspace-sheet-link';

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

export function WorkspaceRow({ workspace, csrf }: { workspace: Workspace; csrf: string }) {
  const { slug, name, origin, status, brandingUnconfirmed } = workspace;
  const { label, detail, tone } = workspaceStatuses[status];
  const [primary, ...secondary] = workspaceActions(workspace);
  const items = secondary.map<GaiaDropdownItem<WorkspaceAction>>(action => {
    const label = workspaceActionLabel(action, workspace);
    return action === 'branding' ? { label, href: workspaceBrandingHref(slug) } : { label, command: action };
  });
  if (canEditWorkspaceSettings(workspace)) {
    const base = `/workspaces/${encodeURIComponent(slug)}`;
    items.push({ label: 'Crédits IA', href: `${base}/credits` }, { label: 'Catalogue IA', href: `${base}/catalogue` });
    items.push({ label: 'Connexion Google', href: `${base}/google-login` });
  }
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
      origin={origin ? <a href={origin}>{origin}</a> : <span className="inventory-secondary">Non confirmée</span>}
      status={
        <>
          <span className="inventory-status" data-tone={tone}>
            {tone === 'progress'
              ? <span className="inventory-spinner" aria-hidden="true" />
              : <Pictogram name={statusIcons[tone]} />}
            {label}
          </span>
          <p className="inventory-secondary">{detail}</p>
          {Boolean(brandingUnconfirmed) && <p className="inventory-secondary">Dernière modification de l’apparence non confirmée.</p>}
        </>
      }
      actions={primary && (
        <div className="inventory-row-actions">
          <RowAction action={primary} workspace={workspace} csrf={csrf} />
          {items.length > 0 && (
            <WorkspaceActionMenu
              name={name} slug={slug} originKnown={Boolean(origin)} csrf={csrf}
              items={items}
            />
          )}
        </div>
      )}
    />
  );
}
