"use client";

import { useState } from "react";
import { GaiaModal } from "../../../../src";

// A dialog whose action waits a moment: React Aria takes its hidden « close » button away while it waits.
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
      </GaiaModal>
    </main>
  );
}
