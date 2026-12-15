"use client";

import { useState } from "react";
import {
  ActionButton, EmailField, FieldFeedback, GaiaDateField, GaiaSelect, GaiaTextArea, Input, Label, PasswordField, TextField,
} from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// The fields of @gaia/ui in error, each with its message under it, as the screens show them; one valid field;
// one that falls in error when its form is checked.
export default function Fields() {
  const [checked, setChecked] = useState(false);
  return (
    <main className="gaia-screen" style={{ display: "grid", gap: 16, maxWidth: 480, padding: 24 }}>
      <EmailField invalid />
      <PasswordField name="password" label="Nouveau mot de passe" autoComplete="new-password" error="Au moins 12 caractères." />
      <GaiaTextArea name="message" label="Votre message" value="" onChange={() => {}} error="Écrivez votre message." />
      <TextField className="gaia-text-field" name="reason" isRequired isInvalid>
        <Label className="gaia-label">Motif</Label>
        <Input className="gaia-input" />
        <FieldFeedback error="Indiquez un motif." description="160 caractères au maximum." />
      </TextField>
      <GaiaDateField name="end" label="Fin de l’accès" value="" onChange={() => {}} isInvalid error="Indiquez une date." />
      <GaiaSelect label="Rôle" items={roles} selectedKey={null} onSelectionChange={() => {}} isInvalid
        placeholder="Choisir un rôle" error="Choisissez un rôle." renderItem={(role) => role.id} />
      <TextField className="gaia-text-field" name="name" defaultValue="Alpe">
        <Label className="gaia-label">Nom de l’espace</Label>
        <Input className="gaia-input" />
        <FieldFeedback description="Visible par les membres." />
      </TextField>
      <form onSubmit={(event) => { event.preventDefault(); setChecked(true); }}>
        <TextField className="gaia-text-field" name="budget" isInvalid={checked}>
          <Label className="gaia-label">Budget</Label>
          <Input className="gaia-input" />
          <FieldFeedback error={checked ? "Saisissez un nombre entier." : undefined} />
        </TextField>
        <ActionButton type="submit">Vérifier</ActionButton>
      </form>
    </main>
  );
}
