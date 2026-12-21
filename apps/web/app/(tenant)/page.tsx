import { PrivateChat } from "./private-chat";
import "./private-chat.css";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCreditStatus, getMember } from "../../lib/backend";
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

  return (
    <PrivateChat email={member.email} admin={admin} collectsFeedback={member.feedbackEnabled} sidebarCollapsed={sidebarPreference.collapsedIn(cookie)} initialCredits={await getCreditStatus(cookie, admin)} />
  );
}
