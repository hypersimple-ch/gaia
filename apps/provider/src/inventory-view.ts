export type InventoryView = 'tous' | 'a-traiter';

export function inventoryView(value: unknown): InventoryView {
  return value === 'a-traiter' ? 'a-traiter' : 'tous';
}

export function inventoryHref(view: InventoryView) {
  return view === 'a-traiter' ? '/?vue=a-traiter' : '/';
}
