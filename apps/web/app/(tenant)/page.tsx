import { PrivateChat } from "./private-chat";
import "./private-chat.css";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCreditStatus, getMember } from "../../lib/backend";
import { CreditNotices } from "./credit-notice";
import { SignOutForm } from "./sign-out-form";

export default async function WorkspacePage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  const admin = member.role === "admin";
  const { personal, company } = await getCreditStatus(cookie, admin);

  return (
    <PrivateChat email={member.email} admin={admin} initialPercent={personal?.percentUsed ?? null}>
      {personal && <CreditNotices alerts={personal.alerts} scope="individual" />}
      {company && <CreditNotices alerts={company.alerts} scope="company" />}
      <SignOutForm />
    </PrivateChat>
  );
}
