import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMember } from "../../../lib/backend";
import { Notice } from "../auth-controls";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ invitation?: string }>;
}) {
  const cookie = (await headers()).get("cookie");
  if (cookie && await getMember(cookie)) redirect("/");
  const { invitation } = await searchParams;

  return (
    <section className="tenant-panel" aria-labelledby="sign-in-heading">
      <div className="panel-heading">
        <h1 id="sign-in-heading">Connexion</h1>
        <p className="secondary">Connectez-vous à votre espace d’entreprise.</p>
      </div>
      {invitation === "acceptee" && <Notice>Votre accès a été activé. Vous pouvez vous connecter.</Notice>}
      <SignInForm />
      <p className="secondary">L’accès se fait sur invitation. Adressez-vous à votre entreprise si vous n’avez pas reçu de lien.</p>
    </section>
  );
}
