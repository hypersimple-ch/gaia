import { GaiaPanel, Pictogram } from "@gaia/ui";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { backendUrl, getMember } from "../../lib/backend";
import { sidebarPreference } from "../../lib/sidebar-preference";
import { groupHistory, type HistoryThread } from "./history-groups";
import { WorkspaceSidebar } from "./workspace-sidebar";
import "./workspace-panel-shell.css";

/**
 * Loads the authenticated member and owner-scoped sidebar history for tenant
 * side-panel pages (`/administration`, `/reglages`).
 */
export async function loadTenantPanelContext({ requireAdmin = false }: { requireAdmin?: boolean } = {}) {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  if (requireAdmin && member.role !== "admin") redirect("/");

  // Private navigation uses the same owner-scoped endpoint as the chat, never an admin-wide search.
  const history = await fetch(backendUrl("/api/chat/threads"), { headers: { cookie }, cache: "no-store" })
    .then(async (response) => (response.ok ? await response.json() as HistoryThread[] : null))
    .catch(() => null);

  return { member, history, sidebarCollapsed: sidebarPreference.collapsedIn(cookie) };
}

/**
 * Shared frame with the workspace sidebar and a full-bleed `GaiaPanel` for
 * tenant settings and administration pages.
 */
export function WorkspacePanelShell({
  member,
  history,
  sidebarCollapsed,
  section,
  wrapperClassName,
  headingId,
  title,
  children,
}: {
  member: { email: string; role: string; feedbackEnabled: boolean };
  history: HistoryThread[] | null;
  /** The bar arrives folded into its rail: what the browser kept (loadTenantPanelContext). */
  sidebarCollapsed: boolean;
  section: "administration" | "reglages";
  wrapperClassName: string;
  headingId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="workspace-admin-frame">
      <WorkspaceSidebar
        email={member.email}
        admin={member.role === "admin"}
        section={section}
        collectsFeedback={member.feedbackEnabled}
        defaultCollapsed={sidebarCollapsed}
        // Folded, the same two destinations as the top of the open bar.
        railTop={[
          { id: "search", label: "Rechercher", icon: "loupe", href: "/?search=1" },
          { id: "new", label: "Nouvelle conversation", icon: "plus", variant: "new", href: "/?new=1" },
        ]}
      >
        <a className="workspace-nav-link" href="/?search=1"><Pictogram name="loupe" />Rechercher</a>
        <a className="workspace-admin-new" href="/?new=1"><Pictogram name="plus" />Nouvelle conversation</a>
        {history && history.length > 0 && (
          <nav aria-label="Historique privé">
            {groupHistory(history).map((group) => (
              <div key={group.label}>
                <h2 className="workspace-history-heading">{group.label}</h2>
                {group.threads.map((thread) => (
                  <a key={thread.id} className="workspace-nav-link" href={`/?thread=${encodeURIComponent(thread.id)}`}>
                    {thread.title || "Sans titre"}
                  </a>
                ))}
              </div>
            ))}
          </nav>
        )}
        {history === null && <p className="workspace-history-heading">Historique indisponible.</p>}
      </WorkspaceSidebar>
      <main className={`workspace-panel-shell ${wrapperClassName}`}>
        <GaiaPanel headingId={headingId} title={title}>
          {children}
        </GaiaPanel>
      </main>
    </div>
  );
}
