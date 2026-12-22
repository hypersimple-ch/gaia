'use client';

import { RefreshButton } from '@gaia/ui';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, useTransition, type ReactNode } from 'react';

// The tab Accès reads its whole page again from one button, at the top right (#354): the first invitation and
// the Google login together. What reads the page and what changes the Google login know of each other: while the
// page is read again the Google login cannot be changed, and while it is being changed the page cannot be read.
type AccessRefresh = {
  refreshing: boolean;
  refresh: () => void;
  changing: boolean;
  setChanging: (changing: boolean) => void;
};
const AccessRefreshContext = createContext<AccessRefresh | null>(null);

export function AccessRefreshProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [changing, setChanging] = useState(false);
  function refresh() {
    if (refreshing || changing) return;
    startTransition(() => router.refresh());
  }
  return <AccessRefreshContext value={{ refreshing, refresh, changing, setChanging }}>{children}</AccessRefreshContext>;
}

export function useAccessRefresh() {
  const access = useContext(AccessRefreshContext);
  if (!access) throw new Error('The tab Accès reads its page through AccessRefreshProvider.');
  return access;
}

export function AccessRefreshButton() {
  const { refreshing, refresh, changing } = useAccessRefresh();
  return <RefreshButton aria-label="Actualiser les accès" isPending={refreshing} isDisabled={changing} onPress={refresh} />;
}
