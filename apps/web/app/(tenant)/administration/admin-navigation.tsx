"use client";

import { GaiaTabNavigation } from "@gaia/ui";
import { useSearchParams } from "next/navigation";
import { useEffect, type MouseEvent } from "react";
import { administrationTabTitle } from "../../../lib/page-title";
import { AdminCredits } from "./admin-credits";
import { AdminAccessBoundary, AdminDataProvider } from "./admin-data";
import { CreditDraftProvider } from "./admin-credit-draft";
import { AdminJournal } from "./admin-journal";
import { activeAdminTab, adminTabs } from "./admin-tabs";
import { AdminUsers } from "./admin-users";

function navigate(event: MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a") : null;
  if (!anchor || !adminTabs.some(tab => tab.href === anchor.getAttribute("href"))) return;
  event.preventDefault();
  if (anchor.href !== window.location.href) window.history.pushState(null, "", anchor.href);
}

export function AdminNavigation({ currentEmail }: { currentEmail: string }) {
  const active = activeAdminTab(useSearchParams());
  useEffect(() => { document.title = administrationTabTitle(active.label); }, [active.label]);
  return (
    <>
      <GaiaTabNavigation aria-label="Administration" onClick={navigate}>
        {adminTabs.map(tab => (
          <a key={tab.id} id={`admin-tab-${tab.id}`} href={tab.href}
            aria-current={active.id === tab.id ? "page" : undefined}>{tab.label}</a>
        ))}
      </GaiaTabNavigation>
      <AdminDataProvider>
        <section className="tenant-admin-panel workspace-panel-body" aria-labelledby={`admin-tab-${active.id}`} onClick={navigate}>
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
