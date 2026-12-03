import { Table } from '@heroui/react';
import { Pictogram } from '@gaia/ui';
import { workspaceActionLabel, workspaceActions, workspaceStatuses, type WorkspaceAction, type WorkspaceStatusTone } from '../src/inventory';
import type { Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
import { BrandingAction, workspaceBrandingHref } from './branding-actions';
import { InvitationAction } from './invitation-dialog';
import { RecoveryAction } from './recovery-actions';
import { WorkspaceActionMenu } from './workspace-action-menu';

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
  return (
    <Table.Row id={slug} textValue={name}>
      <Table.Cell>
        <strong className="inventory-workspace-name" id={`espace-${slug}`} tabIndex={-1}>{name}</strong>
        <span className="inventory-workspace-identifiers inventory-secondary">
          <span>{slug}</span>
          {origin && <span>{origin}</span>}
        </span>
      </Table.Cell>
      <Table.Cell data-label="Suivi">
        <span className="inventory-status" data-tone={tone}>
          {tone === 'progress'
            ? <span className="inventory-spinner" aria-hidden="true" />
            : <Pictogram name={statusIcons[tone]} />}
          {label}
        </span>
        <p className="inventory-secondary">{detail}</p>
        {Boolean(brandingUnconfirmed) && <p className="inventory-secondary">Dernière modification de l’apparence non confirmée.</p>}
      </Table.Cell>
      <Table.Cell>
        {primary && (
          <div className="inventory-row-actions">
            <RowAction action={primary} workspace={workspace} csrf={csrf} />
            {secondary.length > 0 && (
              <WorkspaceActionMenu
                name={name} slug={slug} originKnown={Boolean(origin)} csrf={csrf}
                items={secondary.map((action) => {
                  const label = workspaceActionLabel(action, workspace);
                  return action === 'branding'
                    ? { label, href: workspaceBrandingHref(slug) }
                    : { label, command: action };
                })}
              />
            )}
          </div>
        )}
      </Table.Cell>
    </Table.Row>
  );
}
