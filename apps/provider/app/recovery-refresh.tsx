'use client';

import { RefreshButton } from '@gaia/ui';
import { useRouter } from 'next/navigation';
import { useTransition, type FormEvent } from 'react';

export function RecoveryRefresh({ href }: { href: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [destination] = href.split('#');

  function refresh(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    startTransition(() => {
      if (window.location.pathname + window.location.search !== destination) router.replace(href, { scroll: false });
      else router.refresh();
    });
  }

  const [path, search] = destination.split('?');
  return <form action={`${path}#reprise`} method="get" onSubmit={refresh}>
    {Array.from(new URLSearchParams(search)).map(([name, value]) => <input key={name} name={name} value={value} type="hidden" />)}
    <RefreshButton type="submit" aria-label="Actualiser le suivi" isPending={pending} />
  </form>;
}
