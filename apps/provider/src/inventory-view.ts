export const inventoryViews = {
  tous: 'Tous les états',
  'a-traiter': 'À traiter',
  'invitation-prete': 'Invitation prête',
  'deploiement-bloque': 'Déploiement bloqué',
} as const;
export type InventoryView = keyof typeof inventoryViews;

export function inventoryView(value: unknown): InventoryView {
  return typeof value === 'string' && Object.hasOwn(inventoryViews, value) ? value as InventoryView : 'tous';
}

export function inventoryHref(view: InventoryView, query = '') {
  const params = new URLSearchParams();
  if (view !== 'tous') params.set('vue', view);
  if (query) params.set('q', query);
  return params.size ? `/?${params}` : '/';
}
