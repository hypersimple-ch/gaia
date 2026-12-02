import { Table } from '@heroui/react';
import { GaiaTable, Pictogram } from '@gaia/ui';
import Link from 'next/link';
import { workspaceActionLabel, workspaceActions, workspaceStatuses, type WorkspaceAction, type WorkspaceStatusTone } from '../src/inventory';
import type { Workspace } from '../src/workspaces';
import { isRecoveryAction } from '../lib/recovery';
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
      <Link href="/" prefetch={false} scroll={false}>Afficher tous les espaces</Link>
    </div>
  );
  return (
    <div className="inventory-table-area">
      <GaiaTable heading="inventory-summary" className="inventory-table" stackAt="46rem">
        <Table.Header>
          <Table.Column id="workspace" isRowHeader>Espace</Table.Column>
          <Table.Column id="status">Suivi</Table.Column>
          <Table.Column id="actions">Actions</Table.Column>
        </Table.Header>
        <Table.Body>{shown.map((workspace) => <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={csrf} />)}</Table.Body>
      </GaiaTable>
    </div>
  );
}
