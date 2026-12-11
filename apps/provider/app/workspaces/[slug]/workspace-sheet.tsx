import { ActionLink, GaiaBreadcrumb, GaiaTabNavigation, Notice } from '@gaia/ui';
import type { ReactNode } from 'react';
import { providerRuntime } from '../../../lib/runtime';
import { listServicesWithConnections } from '../../../src/ai-services';
import { canEditWorkspaceSettings, type Workspace } from '../../../src/workspaces';
import { workspaceSheetBack, workspaceSheetHref, workspaceSheetProvenance, type WorkspaceSearchParams, type WorkspaceSection } from '../../../src/workspace-sheet';
import { ProviderConsole } from '../../provider-console';
import { hasWorkspaceRecovery, WorkspaceRecovery } from '../../recovery-actions';
import './workspace-sheet.css';

const labels: Record<WorkspaceSection, string> = {
  branding: 'Apparence', access: 'Accès', capabilities: 'Capacités', catalogue: 'Routes IA', credits: 'Crédits IA', assistance: 'Assistance',
};
const sections = ['branding', 'access', 'capabilities', 'catalogue', 'credits', 'assistance'] as const;

export function WorkspaceSheet({ workspace, csrf, email, section, searchParams, children }: {
  workspace: Workspace;
  csrf: string;
  email?: string;
  section: WorkspaceSection;
  searchParams: WorkspaceSearchParams;
  children: ReactNode;
}) {
  const { slug, name, origin } = workspace;
  const back = workspaceSheetBack(searchParams, slug);
  const services = searchParams.depuis === 'connexion' ? listServicesWithConnections(providerRuntime().aiServices) : [];
  const provenance = workspaceSheetProvenance(searchParams, slug, services);
  const href = (selected: WorkspaceSection) => workspaceSheetHref(slug, selected, searchParams);
  const clientHref = origin && canEditWorkspaceSettings(workspace) ? origin : undefined;
  const showProvenance = provenance.kind === 'connection';
  const hasRecovery = hasWorkspaceRecovery(workspace, searchParams);
  const topbarAction = (showProvenance || clientHref) ? (
    <div className="sheet-topbar-actions">
      {showProvenance && <ActionLink href={provenance.href} variant="secondary" size="sm">{provenance.label}</ActionLink>}
      {clientHref && <ActionLink href={clientHref} variant="secondary" size="sm">Ouvrir l’espace du client</ActionLink>}
    </div>
  ) : undefined;

  return (
    <ProviderConsole title={name} csrf={csrf} email={email} topbarAction={topbarAction}>
      <GaiaBreadcrumb
        items={[
          { label: 'Espaces', href: back },
          { label: name, current: true },
        ]}
      />
      {hasRecovery && <WorkspaceRecovery workspace={workspace} csrf={csrf} scope={searchParams} />}
      <div className="sheet-layout" id={hasRecovery ? undefined : 'reprise'} tabIndex={hasRecovery ? undefined : -1}>
        <GaiaTabNavigation aria-label="Réglages de l’espace">
          {sections.map(item => (
            <a key={item} href={href(item)} aria-current={section === item ? 'page' : undefined}>
              {labels[item]}
            </a>
          ))}
        </GaiaTabNavigation>
        {!canEditWorkspaceSettings(workspace) && (
          <Notice note>Les réglages distants et l’Assistance sont indisponibles tant que le provisionnement n’est pas confirmé.</Notice>
        )}
        <section className="sheet-content" aria-labelledby="sheet-section-title">
          <h2 id="sheet-section-title" className="sr-only">{labels[section]}</h2>
          {children}
        </section>
      </div>
    </ProviderConsole>
  );
}
