import { PrivateChat } from "./private-chat";
import "./private-chat.css";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCreditStatus, getMember } from "../../lib/backend";
import { CreditNotices } from "./credit-notice";
import type { Metadata } from "next";
import { chatTabTitle } from "../../lib/page-title";
import { sidebarPreference } from "../../lib/sidebar-preference";

// The conversation opened is only known in the browser (address or last one shown): the chat names it there.
export const metadata: Metadata = { title: chatTabTitle(undefined) };

export default async function WorkspacePage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  const admin = member.role === "admin";
  const { personal, company } = await getCreditStatus(cookie, admin);

  return (
    <PrivateChat email={member.email} admin={admin} collectsFeedback={member.feedbackEnabled} sidebarCollapsed={sidebarPreference.collapsedIn(cookie)} initialPercent={personal?.percentUsed ?? null} initialExhausted={personal?.exhausted ?? false}>
      {personal && <CreditNotices alerts={personal.alerts} scope="individual" />}
      {company && <CreditNotices alerts={company.alerts} scope="company" />}
    </PrivateChat>
  );
}
