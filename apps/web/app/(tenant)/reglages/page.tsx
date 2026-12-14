import { GaiaPanel, Pictogram } from "@gaia/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { backendUrl, getMember } from "../../../lib/backend";
import { groupHistory, type HistoryThread } from "../history-groups";
import { WorkspaceSidebar } from "../workspace-sidebar";
import { GoogleToolsSettings } from "./google-tools-settings";
import "./reglages.css";

export const metadata: Metadata = { title: "Réglages" };

export default async function SettingsPage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");

  const history = await fetch(backendUrl("/api/chat/threads"), { headers: { cookie }, cache: "no-store" })
    .then(async (response) => (response.ok ? await response.json() as HistoryThread[] : null))
    .catch(() => null);

  return (
    <div className="workspace-admin-frame">
      <WorkspaceSidebar
        email={member.email}
        admin={member.role === "admin"}
        section="reglages"
        collectsFeedback={member.feedbackEnabled}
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
      <div className="tenant-settings">
        <GaiaPanel headingId="reglages-heading" title="Réglages">
          <div className="tenant-settings-panel">
            <GoogleToolsSettings />
          </div>
        </GaiaPanel>
      </div>
    </div>
  );
}
