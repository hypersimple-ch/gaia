import { ActionLink, GaiaBreadcrumb, GaiaTabNavigation, Notice, Pictogram } from '@gaia/ui';
import type { ReactNode } from 'react';
import { providerRuntime } from '../../../lib/runtime';
import { listServicesWithConnections } from '../../../src/inference-control-plane';
import { workspaceSheetStatus } from '../../../src/inventory';
import { canEditWorkspaceSettings, type Workspace } from '../../../src/workspaces';
import { workspaceSheetBack, workspaceSheetHref, workspaceSectionLabels, workspaceSheetProvenance, type WorkspaceSearchParams, type WorkspaceSection } from '../../../src/workspace-sheet';
import { ProviderConsole } from '../../provider-console';
import { hasWorkspaceRecovery, WorkspaceRecovery } from '../../recovery-actions';
import './workspace-sheet.css';

// Assistance returns with the assistance itself (#56, #205).
const sections = ['branding', 'access', 'capabilities', 'catalogue', 'credits'] as const;

export function WorkspaceSheet({ workspace, csrf, email, section, searchParams, unconfirmed, children }: {
  workspace: Workspace;
  csrf: string;
  email: string;
  section: WorkspaceSection;
  searchParams: WorkspaceSearchParams;
  // What the section shows of an espace whose provisioning is not confirmed, in place of its settings: nothing,
  // unless it has something to show that does not come from the espace (« Apparence »).
  unconfirmed?: ReactNode;
  // The settings of the section: shown once the provisioning of the espace is confirmed.
  children: ReactNode;
}) {
  const { slug, name, origin } = workspace;
  const editable = canEditWorkspaceSettings(workspace);
  const back = workspaceSheetBack(searchParams, slug);
  const services = searchParams.depuis === 'connexion' ? listServicesWithConnections(providerRuntime().inference) : [];
  const provenance = workspaceSheetProvenance(searchParams, slug, services);
  const href = (selected: WorkspaceSection) => workspaceSheetHref(slug, selected, searchParams);
  const clientHref = origin && editable ? origin : undefined;
  const showProvenance = provenance.kind === 'connection';
  const hasRecovery = hasWorkspaceRecovery(workspace, searchParams);
  const status = workspaceSheetStatus(workspace, Date.now());
  const topbarAction = (showProvenance || clientHref) ? (
    <div className="sheet-topbar-actions">
      {showProvenance && <ActionLink href={provenance.href} variant="secondary">{provenance.label}</ActionLink>}
      {clientHref && <ActionLink href={clientHref} variant="secondary">Ouvrir l’espace du client</ActionLink>}
    </div>
  ) : undefined;

  return (
    <ProviderConsole title={name} csrf={csrf} email={email} topbarAction={topbarAction}>
      {/* The identifier and the status stay on the fiche: the super administrateur reads here which espace it
          is and where it stands, without going back to the list. */}
      <div className="sheet-head">
        <GaiaBreadcrumb
          items={[
            { label: 'Espaces', href: back },
            { label: name, current: true },
          ]}
        />
        <p className="sheet-identity">
          {status.kind === 'handed-off' && (
            <>
              <strong><Pictogram name="coche" />{status.label}</strong>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{slug}</span>
        </p>
      </div>
      {status.kind === 'banner' && (
        <Notice error={status.problem} info={!status.problem}><strong>{status.label}.</strong> {status.detail}</Notice>
      )}
      {hasRecovery && <WorkspaceRecovery workspace={workspace} csrf={csrf} scope={searchParams} />}
      <div className="sheet-layout" id={hasRecovery ? undefined : 'reprise'} tabIndex={hasRecovery ? undefined : -1}>
        <GaiaTabNavigation aria-label="Réglages de l’espace">
          {sections.map(item => (
            <a key={item} href={href(item)} aria-current={section === item ? 'page' : undefined}>
              {workspaceSectionLabels[item]}
            </a>
          ))}
        </GaiaTabNavigation>
        {/* While the provisioning of the espace is not confirmed, the fiche says so once, here, and shows none of
            the settings of the section (#365): no heading without content, no sentence that repeats the encadré.
            The name of the tab is still announced. */}
        {!editable && (
          <Notice note>Les réglages distants sont indisponibles tant que le provisionnement n’est pas confirmé.</Notice>
        )}
        <section className="sheet-content" aria-labelledby="sheet-section-title">
          <h2 id="sheet-section-title" className="sr-only">{workspaceSectionLabels[section]}</h2>
          {editable ? children : unconfirmed}
        </section>
      </div>
    </ProviderConsole>
  );
}
