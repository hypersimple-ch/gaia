import type { Metadata } from "next";
import { loadTenantPanelContext, WorkspacePanelShell } from "../workspace-panel-shell";
import { GoogleToolsSettings } from "./google-tools-settings";
import "./reglages.css";

export const metadata: Metadata = { title: "Réglages" };

export default async function SettingsPage() {
  const { member, history } = await loadTenantPanelContext();

  return (
    <WorkspacePanelShell
      member={member}
      history={history}
      section="reglages"
      wrapperClassName="tenant-settings"
      headingId="reglages-heading"
      title="Réglages"
    >
      <div className="tenant-settings-panel workspace-panel-body">
        <GoogleToolsSettings />
      </div>
    </WorkspacePanelShell>
  );
}
