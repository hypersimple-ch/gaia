"use client";

import {
  ActionButton, CopyableField, EmailField, GaiaCheckbox, GaiaDateField, GaiaDropdown, GaiaInfoButton, GaiaSearchField, GaiaSelect,
  GaiaSwitch, GaiaTableAction, GaiaTextArea, Input, Label, PasswordField, ReadOnlyEmail, RefreshButton, TextField,
} from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// Each button and each field of @gaia/ui, as the screens show them: the design check of forced colours runs on
// this page. The address of an invitation, locked, and the one of the sign-in card, with « Modifier ».
export default function Controls() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, display: "grid", gap: 16, justifyItems: "start", maxWidth: 520 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <ActionButton variant="primary">Enregistrer</ActionButton>
        <ActionButton variant="secondary">Annuler</ActionButton>
        <ActionButton variant="destructive">Supprimer</ActionButton>
        <ActionButton variant="ghost" size="sm">Réessayer</ActionButton>
        <GaiaTableAction>Modifier les droits</GaiaTableAction>
        <RefreshButton aria-label="Actualiser" />
        <GaiaInfoButton label="À propos du rôle">Un administrateur gère les membres.</GaiaInfoButton>
        <GaiaDropdown label="Actions du membre" trigger="…" items={[{ label: "Renommer", command: "rename" }]} onCommand={() => {}} />
      </div>
      <form className="gaia-form" style={{ inlineSize: "100%" }}>
        <TextField className="gaia-text-field" name="name">
          <Label className="gaia-label">Nom de l’espace</Label>
          <Input className="gaia-input" />
        </TextField>
        <GaiaTextArea name="message" label="Votre message" value="" onChange={() => {}} />
        <GaiaSearchField label="Rechercher un espace" defaultValue="Alpe" />
        <GaiaDateField name="end" label="Fin de l’accès" value="" onChange={() => {}} />
        <GaiaSelect label="Rôle" items={roles} selectedKey="membre" onSelectionChange={() => {}} renderItem={(role) => role.id} />
        <PasswordField name="password" label="Mot de passe" autoComplete="current-password" />
        <CopyableField label="Lien d’invitation" value="https://alpe.gaia.test/invitation/abc" />
        <GaiaCheckbox name="designer" label="Designer" description="Peut modifier l’apparence de l’espace." />
        <GaiaSwitch>Connexion Google</GaiaSwitch>
      </form>
      <section className="auth-panel" aria-label="Invitation" style={{ inlineSize: 400 }}>
        <form className="gaia-form"><ReadOnlyEmail email="nom@entreprise.ch" /></form>
      </section>
      <section className="auth-panel" aria-label="Connexion" style={{ inlineSize: 400 }}>
        <form className="gaia-form"><ReadOnlyEmail email="nom@entreprise.ch" onModify={() => {}} /><EmailField /></form>
      </section>
    </main>
  );
}
