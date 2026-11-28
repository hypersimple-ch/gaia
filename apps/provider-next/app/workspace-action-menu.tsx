'use client';

import { GaiaDropdown, Pictogram, type GaiaDropdownItem } from '@gaia/ui';

export function WorkspaceActionMenu({ label, items }: { label: string; items: GaiaDropdownItem<string>[] }) {
  return (
    <GaiaDropdown label={label} trigger={<Pictogram name="plus3" />} triggerClassName="provider-control inventory-more"
      items={items} onCommand={(id) => {
        const dialog = document.getElementById(id);
        if (dialog instanceof HTMLDialogElement) dialog.showModal();
      }}
    />
  );
}
