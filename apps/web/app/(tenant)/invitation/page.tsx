import { GaiaPanel } from "@gaia/ui";
import type { Metadata } from "next";
import { tabTitle } from "../../../lib/page-title";
import { getBranding, googleLoginEnabled } from "../../../lib/backend";
import { GoogleRefusal } from "../google-refusal";
import { InvitationForm } from "./invitation-form";

export const metadata: Metadata = { title: tabTitle("Bienvenue") };

export default async function InvitationPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const [{ name }, googleEnabled, { google }] = await Promise.all([getBranding(), googleLoginEnabled(), searchParams]);
  return (
    <main>
      <GaiaPanel headingId="invitation-heading" title="Bienvenue" description={`${name} vous invite à utiliser Gaia.`} variant="auth">
        {google === "refused" && <GoogleRefusal description="Choisissez le compte correspondant à votre adresse d’invitation ou créez un mot de passe." />}
        <InvitationForm googleEnabled={googleEnabled} googleRefused={google === "refused"} />
        <noscript>Activez JavaScript pour ouvrir ce lien d’invitation.</noscript>
      </GaiaPanel>
    </main>
  );
}
