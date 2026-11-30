"use client";

import { Notice, Pictogram } from "@gaia/ui";
import { useEffect, useState } from "react";

export type Rights = { role: "admin" | "member"; designer: boolean };
export type Member = Rights & { id: string; email: string; budget: number };
export type Invitation = Rights & { id: string; email: string; sentAt: string; expiresAt: string };
export type InvitationLink = { invitationUrl: string; expiresAt: string };

export function useAdminData<T>(section: "users" | "credits" | "journal") {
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

const swissDate = { timeZone: "Europe/Zurich", day: "numeric", month: "long" } as const;
const dayAndMonth = new Intl.DateTimeFormat("fr-CH", swissDate);
const calendarDate = new Intl.DateTimeFormat("fr-CH", { ...swissDate, year: "numeric" });
const hourAndMinute = new Intl.DateTimeFormat("fr-CH", { timeZone: swissDate.timeZone, timeStyle: "short" });

export function AdminDate({ value, journal = false }: { value: string; journal?: boolean }) {
  const date = new Date(value);
  const day = calendarDate.format(date) === calendarDate.format() ? "Aujourd’hui" : dayAndMonth.format(date);
  return <time dateTime={value}>{journal ? `${day}, ${hourAndMinute.format(date)}` : day}</time>;
}

export function AdminFeedback({ message, onExpire }: { message: string; onExpire: () => void }) {
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!message || focused) return;
    const timeout = window.setTimeout(onExpire, 5000);
    return () => window.clearTimeout(timeout);
  }, [message, focused, onExpire]);

  return (
    <div className={message ? "tenant-admin-feedback notice" : "tenant-admin-feedback"}>
      <p className="tenant-admin-feedback-status" role="status">
        {message && <><Pictogram name="coche" className="auth-pictogram" /><span>{message}</span></>}
      </p>
      {message && <a href="/administration?onglet=journal"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>Voir le journal</a>}
    </div>
  );
}
