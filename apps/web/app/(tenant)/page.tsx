import { GaiaPanel } from "@gaia/ui";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMember } from "../../lib/backend";
import { SignOutForm } from "./sign-out-form";

export default async function WorkspacePage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");

  return (
    <GaiaPanel headingId="workspace-heading" title="Espace de travail" description="Vous êtes connecté à votre espace privé.">
      <dl className="member-details">
        <div>
          <dt>Adresse e-mail</dt>
          <dd>{member.email}</dd>
        </div>
        <div>
          <dt>Rôle</dt>
          <dd>{member.role === "admin" ? "Administration de l’entreprise" : member.role}</dd>
        </div>
      </dl>
      <SignOutForm />
    </GaiaPanel>
  );
}
