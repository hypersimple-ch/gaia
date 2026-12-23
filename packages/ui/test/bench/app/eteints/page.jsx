"use client";

import { ActionButton, GaiaCheckbox, GaiaColorField, GaiaSidebar, Input, Label, TextField } from "../../../../src";

// Controls that are off, each of another kind: a checkbox, the swatch of a couleur primaire, a field, and a
// command of the rail of a folded bar. Beside them, an action that waits: it is not off.
export default function OffControls() {
  return (
    <div className="gaia-screen banc-ecran" data-barre-en-haut="48rem">
      <GaiaSidebar label="Navigation principale" drawer={{ label: "Navigation" }} defaultCollapsed rail={{
        top: [{ id: "nouvelle", label: "Nouvelle conversation", icon: "plus", variant: "new", disabled: true, onPress: () => {} }],
        bottom: [{ id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" }],
      }} account={{ initials: "LM", address: "lea.martin@example.test", entries: [{ id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" }] }}>
        <nav aria-label="Barre ouverte" />
      </GaiaSidebar>
      <main style={{ display: "grid", gap: 16, justifyItems: "start", padding: 24, maxWidth: 480 }}>
        <GaiaCheckbox name="designer" label="Designer" isDisabled />
        <GaiaColorField name="colour" label="Couleur primaire" value="#263E6C" onChange={() => {}} description="En #RRGGBB." isDisabled />
        <TextField className="gaia-text-field" name="name" isDisabled defaultValue="Alpe">
          <Label className="gaia-label">Nom de l’espace</Label>
          <Input className="gaia-input" />
        </TextField>
        <ActionButton variant="primary" isPending pendingLabel="Enregistrement…">Enregistrer</ActionButton>
      </main>
    </div>
  );
}
