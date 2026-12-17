import type { Metadata } from "next";
import { administrationTabTitle } from "../../../lib/page-title";
import { loadTenantPanelContext, WorkspacePanelShell } from "../workspace-panel-shell";
import { AdminNavigation } from "./admin-navigation";
import { activeAdminTab } from "./admin-tabs";
import "./administration.css";

// The tab of the browser names the tab of the administration the address opens; the navigation renames it
// when another tab is chosen, without a new page.
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const params = await searchParams;
  return { title: administrationTabTitle(activeAdminTab({ getAll: name => [params[name] ?? []].flat() }).label) };
}

export default async function AdministrationPage() {
  const { member, history, sidebarCollapsed } = await loadTenantPanelContext({ requireAdmin: true });

  return (
    <WorkspacePanelShell
      member={member}
      history={history}
      sidebarCollapsed={sidebarCollapsed}
      section="administration"
      wrapperClassName="tenant-admin"
      headingId="administration-heading"
      title="Administration"
    >
      <AdminNavigation currentEmail={member.email} />
    </WorkspacePanelShell>
  );
}
