import { GaiaBreadcrumb } from '@gaia/ui';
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

export function WorkspaceSheet({ workspace, csrf, section, searchParams, children }: {
  workspace: Workspace;
  csrf: string;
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
  const breadcrumbAction = (showProvenance || clientHref) ? (
    <div className="sheet-breadcrumb-actions">
      {showProvenance && <a href={provenance.href} className="provider-control provider-control-outline">{provenance.label}</a>}
      {clientHref && <a href={clientHref} className="provider-control provider-control-outline">Accéder à l’espace client</a>}
    </div>
  ) : undefined;

  return (
    <ProviderConsole title={name} csrf={csrf}>
      <GaiaBreadcrumb
        items={[
          { label: 'Espaces', href: back },
          { label: name, href: href('branding') },
          { label: labels[section], href: href(section), current: true },
        ]}
        action={breadcrumbAction}
      />
      {hasRecovery && <WorkspaceRecovery workspace={workspace} csrf={csrf} scope={searchParams} />}
      <div className="sheet-layout" id={hasRecovery ? undefined : 'reprise'} tabIndex={hasRecovery ? undefined : -1}>
        <nav aria-label="Réglages de l’espace" className="sheet-sections">
          {sections.map(item => <a key={item} href={href(item)} aria-current={section === item ? 'page' : undefined}>{labels[item]}</a>)}
          {!canEditWorkspaceSettings(workspace) && <p>Les réglages distants et l’Assistance sont indisponibles tant que le provisionnement n’est pas confirmé.</p>}
        </nav>
        <section className="sheet-content" aria-labelledby="sheet-section-title">
          <h2 id="sheet-section-title">{labels[section]}</h2>
          {children}
        </section>
      </div>
    </ProviderConsole>
  );
}
