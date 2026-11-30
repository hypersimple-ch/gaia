'use client';

import { Pictogram } from '@gaia/ui';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export function RefreshInventory({ href }: { href: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function refresh() {
    if (pending) return;
    startTransition(() => {
      const { pathname, search, hash } = window.location;
      if (pathname + search !== href) {
        router.replace(href, { scroll: false });
      } else {
        // A fragment-only change does not fetch a new inventory.
        if (hash) window.history.replaceState(null, '', href);
        router.refresh();
      }
    });
  }

  return (
    <button type="button" className="provider-control inventory-refresh" aria-disabled={pending} onClick={refresh}>
      <Pictogram name="refaire" /> Actualiser le suivi
    </button>
  );
}
