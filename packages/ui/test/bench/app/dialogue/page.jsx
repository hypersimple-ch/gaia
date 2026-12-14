"use client";

import { useState } from "react";
import { GaiaModal, GaiaSelect } from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// A dialog whose action waits a moment: React Aria takes its hidden « close » button away while it waits. Its list
// in error is built by React Aria a second time, hidden, inside the dialog.
export default function Dialog() {
  const [pending, setPending] = useState(false);
  return (
    <main className="gaia-screen">
      <GaiaModal title="Renommer la conversation" isPending={pending} onClose={() => {}} actions={[
        { id: "cancel", label: "Annuler", variant: "secondary", onPress: () => {} },
        { id: "save", label: "Enregistrer", variant: "primary", onPress: () => {
          setPending(true);
          setTimeout(() => setPending(false), 200);
        } },
      ]}>
        <p>Le nouveau nom s’affiche dans l’historique.</p>
        <GaiaSelect label="Rôle" items={roles} selectedKey={null} onSelectionChange={() => {}} isInvalid
          placeholder="Choisir un rôle" error="Choisissez un rôle." renderItem={(role) => role.id} />
      </GaiaModal>
    </main>
  );
}
