import { GaiaPanel } from "@gaia/ui";
import { getBranding } from "../../../lib/backend";
import { InvitationForm } from "./invitation-form";

export default async function InvitationPage() {
  const { name } = await getBranding();
  return (
    <GaiaPanel headingId="invitation-heading" title="Bienvenue" description={`${name} vous invite à utiliser Gaia.`} variant="auth">
      <InvitationForm />
      <noscript>Activez JavaScript pour ouvrir ce lien d’invitation.</noscript>
    </GaiaPanel>
  );
}
