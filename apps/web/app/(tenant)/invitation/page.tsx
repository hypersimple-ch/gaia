import { getBranding } from "../../../lib/backend";
import { InvitationForm } from "./invitation-form";

export default async function InvitationPage() {
  const { name } = await getBranding();
  return (
    <section className="tenant-panel auth-panel" aria-labelledby="invitation-heading">
      <div className="panel-heading">
        <h1 id="invitation-heading">Bienvenue</h1>
        <p className="secondary">{name} vous invite à utiliser Gaia.</p>
      </div>
      <InvitationForm />
      <noscript>Activez JavaScript pour ouvrir ce lien d’invitation.</noscript>
    </section>
  );
}
