'use client';

import { GaiaDropdown, Pictogram, type GaiaDropdownItem } from '@gaia/ui';
import { workspaceSheetHref } from '../src/workspace-sheet';

export function InventoryRowMenu({ slug, name, clientHref }: {
  slug: string;
  name: string;
  clientHref?: string;
}) {
  const items: GaiaDropdownItem<never>[] = [
    { label: 'Apparence', href: workspaceSheetHref(slug, 'branding') },
    { label: 'Accès', href: workspaceSheetHref(slug, 'access') },
    { label: 'Routes IA', href: workspaceSheetHref(slug, 'catalogue') },
    { label: 'Crédits IA', href: workspaceSheetHref(slug, 'credits') },
    ...(clientHref ? [{ label: 'Ouvrir l’espace du client', href: clientHref }] : []),
  ];

  return (
    <GaiaDropdown
      label={`Plus d’actions pour ${name}`}
      trigger={<Pictogram name="plus3" />}
      triggerClassName="gaia-button gaia-icon-button inventory-more"
      items={items}
      onCommand={() => {}}
    />
  );
}
