'use client';

import { RefreshButton } from '@gaia/ui';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export function InvitationRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <RefreshButton aria-label="Actualiser la première invitation" isPending={pending} onPress={() => startTransition(() => router.refresh())} />;
}
