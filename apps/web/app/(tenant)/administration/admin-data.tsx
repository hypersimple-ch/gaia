"use client";

import { Notice } from "@gaia/ui";
import { useEffect, useState } from "react";

export type Rights = { role: "admin" | "member"; designer: boolean };
export type Member = Rights & { id: string; email: string; budget: number };
export type Invitation = Rights & { id: string; email: string; sentAt: string; expiresAt: string };
export type InvitationLink = { invitationUrl: string; expiresAt: string };

export function useAdminData<T>(section: "users" | "journal") {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ version: number } & (
    { data: T; status?: never } | { data?: never; status: number }
  )>();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/admin/${section}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) {
          if (!controller.signal.aborted) setResult({ version, status: response.status });
          return;
        }
        const data: T = await response.json();
        if (!controller.signal.aborted) setResult({ version, data });
      } catch {
        if (!controller.signal.aborted) setResult({ version, status: 0 });
      }
    }
    void load();
    return () => controller.abort();
  }, [section, version]);

  return {
    data: result?.data,
    status: result?.version === version ? result.status : undefined,
    loading: result?.version !== version,
    reload: () => setVersion(value => value + 1),
  };
}

export function AdminLoadError({ status, retry }: { status: number; retry: () => void }) {
  return (
    <div className="tenant-admin-load-error">
      <Notice error>{status === 401 ? "Votre session a expiré." : status === 403
        ? "Vous n’avez plus accès à l’administration." : "Impossible de charger cette page."}</Notice>
      {status === 401 ? <a href="/connexion">Se reconnecter</a> : status === 403 ? null
        : <button className="gaia-modal-button" type="button" onClick={retry}>Réessayer</button>}
    </div>
  );
}

const formatDate = new Intl.DateTimeFormat("fr-CH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Zurich",
});

export function AdminDate({ value }: { value: string }) {
  return <time dateTime={value}>{formatDate.format(new Date(value))}</time>;
}
