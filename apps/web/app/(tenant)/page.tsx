import { GaiaPanel } from "@gaia/ui";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCreditStatus, getMember } from "../../lib/backend";
import { CreditNotice } from "./credit-notice";
import { SignOutForm } from "./sign-out-form";

export default async function WorkspacePage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  const admin = member.role === "admin";
  const { personal, company } = await getCreditStatus(cookie, admin);

  return (
    <GaiaPanel headingId="workspace-heading" title="Espace de travail" description="Vous êtes connecté à votre espace privé.">
      <dl className="member-details">
        <div>
          <dt>Adresse e-mail</dt>
          <dd>{member.email}</dd>
        </div>
        <div>
          <dt>Rôle</dt>
          <dd>{member.role === "admin" ? "Administration de l’entreprise" : "Membre"}{member.designer && " · Designer"}</dd>
        </div>
        <div>
          <dt>Votre budget de crédits IA</dt>
          <dd>{!personal ? "Impossible de charger votre budget."
            : personal.percentUsed === null ? "Aucun budget individuel disponible."
            : `${personal.percentUsed} % consommés`}</dd>
        </div>
      </dl>
      {personal?.alert && <CreditNotice key={personal.alert.id} id={personal.alert.id} scope="individual" />}
      {company?.alert && <CreditNotice key={company.alert.id} id={company.alert.id} scope="company" />}
      {admin && (
        <nav aria-label="Espace de travail">
          <a href="/administration">Administration</a>
        </nav>
      )}
      <SignOutForm />
    </GaiaPanel>
  );
}
