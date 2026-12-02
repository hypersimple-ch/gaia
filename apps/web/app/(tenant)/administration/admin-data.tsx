"use client";

import { ActionButton, Notice } from "@gaia/ui";
import { Skeleton, Table } from "@heroui/react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";

export type Rights = { role: "admin" | "member"; designer: boolean };
export type Member = Rights & { id: string; email: string; budget: number };
export type Invitation = Rights & { id: string; email: string; sentAt: string; expiresAt: string };
export type InvitationLink = { invitationUrl: string; expiresAt: string };

type AdminSection = "users" | "credits" | "journal";
type AccessStatus = 401 | 403;
type ConfirmedData<T> = { data: T; dataVersion: number; mutationVersion: number };

type AdminView = {
  cache: Map<AdminSection, ConfirmedData<unknown>>;
  subscribe: (listener: () => void) => () => void;
  publish: (section: AdminSection, confirmed: ConfirmedData<unknown>) => void;
  accessLost: () => boolean;
  denyAccess: (status: AccessStatus) => void;
  accessStatus: AccessStatus | undefined;
};

const AdminViewContext = createContext<AdminView | null>(null);

export function AdminDataProvider({ children }: { children: ReactNode }) {
  const [suspended, setSuspended] = useState(false);
  useEffect(() => {
    // A document restored from the back/forward cache is a new visit, too.
    function leave(event: PageTransitionEvent) {
      if (event.persisted) flushSync(() => setSuspended(true));
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) setSuspended(false);
    }
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return suspended ? null : <AdminViewState>{children}</AdminViewState>;
}

function AdminViewState({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new Map<AdminSection, ConfirmedData<unknown>>());
  const [listeners] = useState(() => new Set<() => void>());
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, [listeners]);
  const publish = useCallback((section: AdminSection, confirmed: ConfirmedData<unknown>) => {
    cache.set(section, confirmed);
    listeners.forEach(listener => listener());
  }, [cache, listeners]);
  const [accessStatus, setAccessStatus] = useState<AccessStatus>();
  const denied = useRef(false);
  const accessLost = useCallback(() => denied.current, []);
  const denyAccess = useCallback((status: AccessStatus) => {
    if (denied.current) return;
    denied.current = true;
    cache.clear();
    setAccessStatus(status);
  }, [cache]);
  return <AdminViewContext.Provider value={{ cache, subscribe, publish, accessLost, denyAccess, accessStatus }}>{children}</AdminViewContext.Provider>;
}

function useAdminView() {
  const view = useContext(AdminViewContext);
  if (!view) throw new Error("Administration requires an AdminDataProvider");
  return view;
}

export function AdminAccessBoundary({ children }: { children: ReactNode }) {
  const { accessStatus } = useAdminView();
  return accessStatus === undefined ? children : <AdminLoadError status={accessStatus} loading={false} />;
}

export function useAdminData<T>(section: AdminSection) {
  const { cache, subscribe, publish, accessLost, denyAccess } = useAdminView();
  const getConfirmed = useCallback(() => cache.get(section) as ConfirmedData<T> | undefined, [cache, section]);
  const confirmed = useSyncExternalStore(subscribe, getConfirmed, () => undefined);
  const [reveal] = useState(() => !getConfirmed());
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number; status?: number }>({ version: -1 });
  const loading = result.version !== version;

  useEffect(() => {
    if (accessLost()) return;
    const controller = new AbortController();
    const mutationVersion = getConfirmed()?.mutationVersion ?? 0;
    function fail(status: number) {
      if (status === 401 || status === 403) {
        denyAccess(status);
      } else if (!controller.signal.aborted && !accessLost()) {
        setResult({ version, status });
      }
    }

    async function load() {
      try {
        const response = await fetch(`/api/admin/${section}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          fail(response.status);
          return;
        }
        const data: T = await response.json();
        if (!controller.signal.aborted && !accessLost()) {
          const previous = getConfirmed();
          // A GET started before a successful PUT may still contain the old allocations.
          if ((previous?.mutationVersion ?? 0) === mutationVersion) {
            publish(section, { data, dataVersion: (previous?.dataVersion ?? -1) + 1, mutationVersion });
          }
          setResult({ version });
        }
      } catch {
        fail(0);
      }
    }
    void load();
    return () => controller.abort();
  }, [section, version, getConfirmed, publish, accessLost, denyAccess]);

  return {
    data: confirmed?.data,
    dataVersion: confirmed?.dataVersion,
    reveal,
    status: result.status,
    loading,
    reload: () => { if (!accessLost()) setVersion(value => value + 1); },
    replaceData: (data: T) => {
      const previous = getConfirmed();
      // GETs may have completed since the mutation began, but another mutation
      // (or access denial) must never be overwritten by this response.
      if (accessLost() || !previous || previous.mutationVersion !== confirmed?.mutationVersion) return;
      publish(section, { data, dataVersion: previous.dataVersion, mutationVersion: previous.mutationVersion + 1 });
    },
    denyAccess,
  };
}

export function AdminLoadError({ status, retry, loading }: { status: number; retry?: () => void; loading: boolean }) {
  return (
    <div className="tenant-admin-load-error">
      <Notice error>{status === 401 ? "Votre session a expiré." : status === 403
        ? "Vous n’avez plus accès à l’administration." : "Impossible de charger cette page."}</Notice>
      {status === 401 ? <a href="/connexion">Se reconnecter</a> : status === 403 ? null
        : <ActionButton variant="ghost" className="gaia-modal-button" type="button" onPress={retry}
          isPending={loading} pendingLabel="Nouvel essai…">Réessayer</ActionButton>}
    </div>
  );
}

function SkeletonRows({ columns, rows = 4 }: { columns: number; rows?: number }) {
  return (
    <div className="tenant-admin-skeleton-table">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="tenant-admin-skeleton-row">
          {Array.from({ length: columns }, (_, column) => <Skeleton key={column} animationType="pulse" />)}
        </div>
      ))}
    </div>
  );
}

export function AdminSkeleton({ section }: { section: "users" | "credits" | "journal" }) {
  const message = {
    users: "Chargement des membres et des invitations…",
    credits: "Chargement des crédits…",
    journal: "Chargement du journal…",
  }[section];
  return (
    <>
      <span className="tenant-admin-loading-status" role="status">{message}</span>
      <div className="tenant-admin-skeleton" aria-hidden="true">
        {section === "credits" && (
          <>
            <Skeleton className="tenant-admin-skeleton-summary" animationType="pulse" />
            <div className="tenant-credit-totals">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index}><Skeleton animationType="pulse" /><Skeleton animationType="pulse" /></div>
              ))}
            </div>
            <h2>Budgets individuels</h2>
          </>
        )}
        {section === "users" && <Skeleton className="tenant-admin-skeleton-summary" animationType="pulse" />}
        <SkeletonRows columns={section === "users" ? 3 : 4} />
        {section === "users" && (
          <>
            <h2>Invitations</h2>
            <SkeletonRows columns={5} rows={3} />
          </>
        )}
      </div>
    </>
  );
}

export const adminRefreshError = "Impossible d’actualiser cette page. Les dernières données chargées restent affichées.";

export function AdminRefresh({ retry, loading, failed }: { retry: () => void; loading: boolean; failed: boolean }) {
  return (
    <ActionButton variant="ghost" className="gaia-modal-button tenant-admin-refresh" type="button" onPress={retry}
      isPending={loading} pendingLabel="Actualisation…">{failed ? "Réessayer" : "Actualiser"}</ActionButton>
  );
}

export function AdminTable({ heading, className, children }: { heading: string; className: string; children: ReactNode }) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer className="tenant-admin-table-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
        <Table.Content className={`tenant-admin-table ${className}`} aria-labelledby={heading}>
          {children}
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

const compactTableQuery = "(900px <= width <= 1100px)";

function subscribeToCompactTable(change: () => void) {
  const media = window.matchMedia(compactTableQuery);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

export function useCompactAdminTable() {
  // Match the rendered columns to the grid's keyboard navigation model.
  return useSyncExternalStore(subscribeToCompactTable, () => window.matchMedia(compactTableQuery).matches, () => false);
}

const swissDate = { timeZone: "Europe/Zurich", day: "numeric", month: "long" } as const;
const dayAndMonth = new Intl.DateTimeFormat("fr-CH", swissDate);
const calendarDate = new Intl.DateTimeFormat("fr-CH", { ...swissDate, year: "numeric" });
const hourAndMinute = new Intl.DateTimeFormat("fr-CH", { timeZone: swissDate.timeZone, timeStyle: "short" });

export function AdminDate({ value, journal = false }: { value: string; journal?: boolean }) {
  const date = new Date(value);
  const day = calendarDate.format(date) === calendarDate.format() ? "Aujourd’hui" : dayAndMonth.format(date);
  return <time dateTime={value}>{journal ? `${day}, ${hourAndMinute.format(date)}` : day}</time>;
}
