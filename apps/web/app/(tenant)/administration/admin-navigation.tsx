"use client";

import { GaiaTabNavigation } from "@gaia/ui";
import { useSearchParams } from "next/navigation";
import type { MouseEvent } from "react";
import { AdminCredits } from "./admin-credits";
import { AdminAccessBoundary, AdminDataProvider } from "./admin-data";
import { CreditDraftProvider } from "./admin-credit-draft";
import { AdminJournal } from "./admin-journal";
import { AdminUsers } from "./admin-users";

const tabs = [
  { id: "users", label: "Utilisateurs", href: "/administration" },
  { id: "credits", label: "Crédits", href: "/administration?onglet=credits" },
  { id: "journal", label: "Journal", href: "/administration?onglet=journal" },
] as const;

function navigate(event: MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a") : null;
  if (!anchor || !tabs.some(tab => tab.href === anchor.getAttribute("href"))) return;
  event.preventDefault();
  if (anchor.href !== window.location.href) window.history.pushState(null, "", anchor.href);
}

export function AdminNavigation({ currentEmail }: { currentEmail: string }) {
  const params = useSearchParams();
  const requested = params.getAll("onglet");
  const active = (requested.length === 1 && tabs.find(tab => tab.id === requested[0])) || tabs[0];
  return (
    <>
      <GaiaTabNavigation aria-label="Administration" onClick={navigate}>
        {tabs.map(tab => (
          <a key={tab.id} id={`admin-tab-${tab.id}`} href={tab.href}
            aria-current={active.id === tab.id ? "page" : undefined}>{tab.label}</a>
        ))}
      </GaiaTabNavigation>
      <AdminDataProvider>
        <section className="tenant-admin-panel" aria-labelledby={`admin-tab-${active.id}`} onClick={navigate}>
          <AdminAccessBoundary>
            <CreditDraftProvider>
              {active.id === "journal" ? <AdminJournal /> : active.id === "credits" ? <AdminCredits /> : <AdminUsers currentEmail={currentEmail} />}
            </CreditDraftProvider>
          </AdminAccessBoundary>
        </section>
      </AdminDataProvider>
    </>
  );
}
