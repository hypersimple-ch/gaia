import type { ReactNode } from 'react';
import { workspaceStatuses } from '../../../src/inventory';
import { canEditWorkspaceSettings, type Workspace } from '../../../src/workspaces';
import { workspaceSheetBack, workspaceSheetHref, type WorkspaceSearchParams, type WorkspaceSection } from '../../../src/workspace-sheet';
import { ProviderConsole } from '../../provider-console';
import { WorkspaceRecovery } from '../../recovery-actions';
import './workspace-sheet.css';

const labels: Record<WorkspaceSection, string> = {
  branding: 'Apparence', access: 'Accès', capabilities: 'Capacités', catalogue: 'Catalogue IA', credits: 'Crédits IA', assistance: 'Assistance',
};

export function WorkspaceSheet({ workspace, csrf, section, searchParams, children }: {
  workspace: Workspace;
  csrf: string;
  section: WorkspaceSection;
  searchParams: WorkspaceSearchParams;
  children: ReactNode;
}) {
  const { slug, name, status, origin } = workspace;
  const state = workspaceStatuses[status];
  const back = workspaceSheetBack(searchParams, slug);
  const href = (selected: WorkspaceSection) => workspaceSheetHref(slug, selected, searchParams);
  const sections: WorkspaceSection[] = ['branding'];
  return (
    <ProviderConsole title={name} csrf={csrf}>
      <nav className="sheet-breadcrumb" aria-label="Fil d’Ariane">
        <ol>
          <li><a href={back}>Espaces</a></li>
          <li><a href={href('branding')}>{name}</a></li>
          <li><a href={href(section)} aria-current="page">{labels[section]}</a></li>
        </ol>
      </nav>
      <div className="sheet-identity" id="reprise" tabIndex={-1}>
        <strong>{state.label}</strong>
        <p>{state.detail}</p>
        <p>{slug} · {origin ? canEditWorkspaceSettings(workspace) ? <a href={origin}>Ouvrir l’origine cliente</a> : <>{origin} (non confirmée)</> : 'Origine non confirmée'}</p>
        <a href={back} className="provider-control provider-control-outline">Retour aux espaces</a>
        <WorkspaceRecovery workspace={workspace} csrf={csrf} scope={searchParams} />
      </div>
      <div className="sheet-layout">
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
