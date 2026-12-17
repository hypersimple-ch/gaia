import { inventoryHref, inventoryView } from './inventory-view.ts';
import { connectionChoiceLabel, firstParam, selectedConnection, serviceIaConnectionHref } from './service-ia.ts';

export type WorkspaceSection = 'branding' | 'access' | 'capabilities' | 'catalogue' | 'credits';
// The tabs of a fiche d’espace, as it shows them and as the tab of the browser names them.
export const workspaceSectionLabels: Record<WorkspaceSection, string> = {
  branding: 'Apparence', access: 'Accès', capabilities: 'Capacités', catalogue: 'Routes IA', credits: 'Crédits IA',
};
export type WorkspaceSearchParams = {
  vue?: string | string[];
  q?: string | string[];
  reprise?: string | string[];
  depuis?: string | string[];
  connexion?: string | string[];
};

export type WorkspaceProvenance = {
  kind: 'spaces' | 'connection';
  label: string;
  href: string;
};

type ServiceSummary = {
  id: string;
  label: string;
  connections: { id: string; label: string }[];
};

export function workspaceSheetBack(params: WorkspaceSearchParams, slug: string) {
  return `${inventoryHref(inventoryView(params.vue), typeof params.q === 'string' ? params.q : '')}#espace-${encodeURIComponent(slug)}`;
}

export function workspaceSheetHref(slug: string, section: WorkspaceSection, params: WorkspaceSearchParams = {}) {
  const search = new URLSearchParams(inventoryHref(inventoryView(params.vue), typeof params.q === 'string' ? params.q : '').slice(1));
  const depuis = firstParam(params.depuis);
  const connexion = firstParam(params.connexion);
  if (depuis === 'connexion' && connexion) {
    search.set('depuis', 'connexion');
    search.set('connexion', connexion);
  }
  const query = search.size ? `?${search}` : '';
  return `/workspaces/${encodeURIComponent(slug)}/${section}${query}`;
}

export function workspaceRecoveryHref(slug: string, params: WorkspaceSearchParams = {}, feedback?: string) {
  const href = workspaceSheetHref(slug, 'branding', params);
  return `${href}${feedback ? `${href.includes('?') ? '&' : '?'}reprise=${encodeURIComponent(feedback)}` : ''}#reprise`;
}

/** Resolves the provenance back action for a workspace sheet: shared connection if opened from Service IA, otherwise Espaces table. */
export function workspaceSheetProvenance(
  params: WorkspaceSearchParams,
  slug: string,
  services: ServiceSummary[] = [],
): WorkspaceProvenance {
  if (firstParam(params.depuis) === 'connexion') {
    const match = selectedConnection(services, params.connexion);
    if (match) {
      return {
        kind: 'connection',
        label: `Retour à ${connectionChoiceLabel(match.service.label, match.connection.label)}`,
        href: serviceIaConnectionHref(match.connection.id),
      };
    }
  }
  return {
    kind: 'spaces',
    label: 'Retour aux espaces',
    href: workspaceSheetBack(params, slug),
  };
}
