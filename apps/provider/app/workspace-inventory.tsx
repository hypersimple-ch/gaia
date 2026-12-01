import { TableRoot, TableBody, TableCell, TableColumn, TableContent, TableHeader, TableRow } from '@heroui/react';
import { Pictogram } from '@gaia/ui';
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
    <TableRow id={slug} textValue={name}>
      <TableCell>
        <strong className="inventory-workspace-name" id={`espace-${slug}`} tabIndex={-1}>{name}</strong>
        <span className="inventory-workspace-identifiers inventory-secondary">
          <span>{slug}</span>
          {origin && <span>{origin}</span>}
        </span>
      </TableCell>
      <TableCell>
        <span className="inventory-mobile-label" aria-hidden="true">Suivi</span>
        <span className="inventory-status" data-tone={tone}>
          {tone === 'progress'
            ? <span className="inventory-spinner" aria-hidden="true" />
            : <Pictogram name={statusIcons[tone]} />}
          {label}
        </span>
        <p className="inventory-secondary">{detail}</p>
        {Boolean(brandingUnconfirmed) && <p className="inventory-secondary">Dernière modification de l’apparence non confirmée.</p>}
      </TableCell>
      <TableCell>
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
      </TableCell>
    </TableRow>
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
    <TableRoot className="inventory-table-area" variant="secondary">
      <TableContent className="inventory-table" aria-labelledby="inventory-summary" selectionMode="none">
        <TableHeader>
          <TableColumn id="workspace" isRowHeader>Espace</TableColumn>
          <TableColumn id="status">Suivi</TableColumn>
          <TableColumn id="actions">Actions</TableColumn>
        </TableHeader>
        <TableBody>{shown.map((workspace) => <WorkspaceRow key={workspace.slug} workspace={workspace} csrf={csrf} />)}</TableBody>
      </TableContent>
    </TableRoot>
  );
}
