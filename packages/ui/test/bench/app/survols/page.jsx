"use client";

import { ActionButton, ActionLink, EmailField, GaiaDateField, GaiaTitleField, GaiaSearchField, GaiaSelect, GaiaTextArea, Input, Label, TextField, brandingTheme } from "../../../../src";

// A field, the primary and the secondary button, the same two as links, and a link of the sidebar, under the
// apparence « Gaia par défaut » and under « Jaune », each in its own screen, themed as the screens are; then the
// fields one types in, a title renamed in its row of a history, and the field of the sign-in card.
const apparences = [["Gaia par défaut", "#263E6C"], ["Jaune", "#F2C94C"]];
const states = [{ id: "Tous les états" }, { id: "Prêt" }];

export default function Hovers() {
  return (
    <>
      {apparences.map(([name, colour]) => (
        <section key={name} aria-label={name} className="gaia-screen" style={{ ...brandingTheme(colour), minHeight: 0, display: "flex", gap: 16, alignItems: "end" }}>
          <TextField className="gaia-text-field">
            <Label className="gaia-label">Nom</Label>
            <Input className="gaia-input" />
          </TextField>
          <ActionButton variant="primary">Enregistrer</ActionButton>
          <ActionButton variant="secondary">Annuler</ActionButton>
          <ActionLink variant="primary" href="#nouveau">Nouvel espace</ActionLink>
          <ActionLink variant="secondary" href="#registre">Voir le registre</ActionLink>
          <a className="gaia-sidebar-item" href="#espaces" style={{ inlineSize: "auto" }}>Espaces</a>
        </section>
      ))}
      <form className="gaia-screen gaia-form" aria-label="Champs de saisie" style={{ minHeight: 0, maxWidth: 480 }}>
        <TextField className="gaia-text-field" name="name">
          <Label className="gaia-label">Nom de l’espace</Label>
          <Input className="gaia-input" />
        </TextField>
        <GaiaTextArea name="message" label="Votre message" value="" onChange={() => {}} />
        <GaiaSearchField label="Rechercher un espace" placeholder="Nom, identifiant ou domaine" value="" onChange={() => {}} />
        <GaiaDateField name="end" label="Fin de l’accès" value="" onChange={() => {}} />
        <GaiaSelect label="État" items={states} selectedKey="Tous les états" onSelectionChange={() => {}} renderItem={(state) => state.id} />
        <TextField className="gaia-text-field" name="identifier" isReadOnly defaultValue="alpe">
          <Label className="gaia-label">Identifiant</Label>
          <Input className="gaia-input" />
        </TextField>
        <GaiaDateField name="start" label="Début du cycle" value="2026-12-01" onChange={() => {}} isReadOnly />
      </form>
      <nav className="gaia-screen" aria-label="Historique" style={{ minHeight: 0, maxWidth: 280 }}>
        <GaiaTitleField title="Synthèse du rapport annuel" label="Titre de la conversation" errorMessage="Renommage non confirmé."
          multiline onSave={async () => {}} onClose={() => {}} />
      </nav>
      <div className="gaia-screen" style={{ minHeight: 0 }}>
        <section className="gaia-panel auth-panel" aria-label="Connexion">
          <form className="gaia-form"><EmailField /></form>
        </section>
      </div>
    </>
  );
}
