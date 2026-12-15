import type { Metadata } from "next";
import { loadTenantPanelContext, WorkspacePanelShell } from "../workspace-panel-shell";
import { AdminNavigation } from "./admin-navigation";
import "./administration.css";

export const metadata: Metadata = { title: "Administration" };

export default async function AdministrationPage() {
  const { member, history } = await loadTenantPanelContext({ requireAdmin: true });

  return (
    <WorkspacePanelShell
      member={member}
      history={history}
      section="administration"
      wrapperClassName="tenant-admin"
      headingId="administration-heading"
      title="Administration"
    >
      <AdminNavigation currentEmail={member.email} />
    </WorkspacePanelShell>
  );
}
