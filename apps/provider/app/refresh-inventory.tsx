'use client';

import { Button, Spinner } from '@heroui/react';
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
    <Button type="button" variant="ghost" isIconOnly className="gaia-refresh inventory-refresh"
      aria-label="Actualiser le suivi" isPending={pending} onPress={refresh}>
      {pending ? <Spinner size="sm" color="current" aria-hidden="true" /> : <Pictogram name="refaire" />}
    </Button>
  );
}
