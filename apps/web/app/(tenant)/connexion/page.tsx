import { GaiaPanel, Notice } from "@gaia/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getBranding, getMember, googleLoginEnabled } from "../../../lib/backend";
import { SignInForm } from "./sign-in-form";
import { GoogleLoginButton } from "../google-login-button";
import { GoogleRefusal } from "../google-refusal";
import { tabTitle } from "../../../lib/page-title";

export const metadata: Metadata = { title: tabTitle("Connexion") };

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ invitation?: string; google?: string; session?: string }>;
}) {
  const cookie = (await headers()).get("cookie");
  if (cookie && await getMember(cookie)) redirect("/");
  const { invitation, google, session } = await searchParams;
  const [{ name }, googleEnabled] = await Promise.all([getBranding(), googleLoginEnabled()]);

  return (
    <main>
      <GaiaPanel headingId="sign-in-heading" title="Connexion" description={`Espace de ${name}`} variant="auth">
        {invitation === "acceptee" && <Notice>Votre accès a été activé. Vous pouvez vous connecter.</Notice>}
        {/* Sent here by the chat when its interfaces no longer know the session (sessionExpiredPath). */}
        {session === "expiree" && <Notice info>Votre session a expiré. Reconnectez-vous pour continuer.</Notice>}
        {google === "refused" && <GoogleRefusal description="Utilisez le compte Google associé à votre accès ou rouvrez votre lien d’invitation." />}
        <SignInForm addressStepContent={
          <>
            {googleEnabled && <GoogleLoginButton />}
            <p className="secondary auth-footer">L’accès se fait sur invitation. Adressez-vous à votre entreprise si vous n’avez pas reçu de lien.</p>
          </>
        } />
      </GaiaPanel>
    </main>
  );
}
