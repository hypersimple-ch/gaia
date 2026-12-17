"use client";

import { useState } from "react";
import { ActionButton, GaiaModal, brandingTheme } from "../../../../src";

// The button that deletes under each apparence of the design check, each in its own themed screen; then a
// command that opens a dialog of deletion, as the chat does.
const apparences = [["Gaia par défaut", "#263E6C"], ["Jaune", "#F2C94C"], ["Presque noir", "#111111"], ["Rouge", "#D0453B"], ["Gris", "#8A8A8A"]];

export default function Deletion() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {apparences.map(([name, colour]) => (
        <section key={name} aria-label={name} className="gaia-screen" style={{ ...brandingTheme(colour), minHeight: 0 }}>
          <ActionButton variant="destructive">Supprimer</ActionButton>
        </section>
      ))}
      <main className="gaia-screen" style={{ minHeight: 0 }}>
        <ActionButton onPress={() => setOpen(true)}>Supprimer la conversation</ActionButton>
        {open && (
          <GaiaModal title="Supprimer cette conversation ?" onClose={() => setOpen(false)} actions={[
            { id: "cancel", label: "Annuler", variant: "secondary", autoFocus: true, onPress: () => setOpen(false) },
            { id: "delete", label: "Supprimer", variant: "destructive", onPress: () => setOpen(false) },
          ]}>
            <p>« Synthèse du rapport annuel » sera supprimée.</p>
          </GaiaModal>
        )}
      </main>
    </>
  );
}
