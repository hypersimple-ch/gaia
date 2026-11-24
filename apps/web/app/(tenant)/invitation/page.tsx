import { InvitationForm } from "./invitation-form";

export default function InvitationPage() {
  return (
    <section className="tenant-panel" aria-labelledby="invitation-heading">
      <div className="panel-heading">
        <h1 id="invitation-heading">Activer votre accès</h1>
        <p className="secondary">Choisissez un mot de passe pour l’adresse e-mail à laquelle cette invitation a été envoyée.</p>
      </div>
      <InvitationForm />
      <noscript>Activez JavaScript pour ouvrir ce lien d’invitation.</noscript>
    </section>
  );
}
