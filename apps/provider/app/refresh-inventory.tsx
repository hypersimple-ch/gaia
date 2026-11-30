'use client';

import { Pictogram } from '@gaia/ui';
import { useRouter } from 'next/navigation';

export function RefreshInventory() {
  const router = useRouter();
  return (
    <button type="button" className="provider-control inventory-refresh" onClick={() => router.refresh()}>
      <Pictogram name="refaire" /> Actualiser le suivi
    </button>
  );
}
