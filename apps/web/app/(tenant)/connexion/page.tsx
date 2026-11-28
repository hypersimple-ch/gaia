import { GaiaPanel, Notice } from "@gaia/ui";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getBranding, getMember } from "../../../lib/backend";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ invitation?: string }>;
}) {
  const cookie = (await headers()).get("cookie");
  if (cookie && await getMember(cookie)) redirect("/");
  const { invitation } = await searchParams;
  const { name } = await getBranding();

  return (
    <GaiaPanel headingId="sign-in-heading" title="Connexion" description={`Espace de ${name}`} variant="auth">
      {invitation === "acceptee" && <Notice>Votre accès a été activé. Vous pouvez vous connecter.</Notice>}
      <SignInForm />
      <p className="secondary">L’accès se fait sur invitation. Adressez-vous à votre entreprise si vous n’avez pas reçu de lien.</p>
    </GaiaPanel>
  );
}
