import { inventoryHref, inventoryView } from './inventory-view.ts';

export type WorkspaceSection = 'branding' | 'access' | 'capabilities' | 'catalogue' | 'credits' | 'assistance';
export type WorkspaceSearchParams = { vue?: string | string[]; q?: string | string[]; reprise?: string | string[] };

export function workspaceSheetBack(params: WorkspaceSearchParams, slug: string) {
  return `${inventoryHref(inventoryView(params.vue), typeof params.q === 'string' ? params.q : '')}#espace-${encodeURIComponent(slug)}`;
}

export function workspaceSheetHref(slug: string, section: WorkspaceSection, params: WorkspaceSearchParams = {}) {
  const query = inventoryHref(inventoryView(params.vue), typeof params.q === 'string' ? params.q : '').slice(1);
  return `/workspaces/${encodeURIComponent(slug)}/${section}${query}`;
}

export function workspaceRecoveryHref(slug: string, params: WorkspaceSearchParams = {}, feedback?: string) {
  const href = workspaceSheetHref(slug, 'branding', params);
  return `${href}${feedback ? `${href.includes('?') ? '&' : '?'}reprise=${encodeURIComponent(feedback)}` : ''}#reprise`;
}
