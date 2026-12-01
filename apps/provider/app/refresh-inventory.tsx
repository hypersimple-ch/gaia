'use client';

import { ActionButton, Pictogram } from '@gaia/ui';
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
    <ActionButton type="button" variant="ghost" className="provider-control inventory-refresh"
      isPending={pending} pendingLabel="Actualisation…" onPress={refresh}>
      <Pictogram name="refaire" /> Actualiser le suivi
    </ActionButton>
  );
}
