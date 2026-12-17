"use client";

import { useState } from "react";
import { ActionButton, ActionToast, GaiaModal, GaiaSpinner, GaiaWorkIndicator } from "../../../../src";

// The movements of @gaia/ui: a button one presses, a ring that waits, Gaia's work indicator while it thinks, a dialog that opens and closes as the chat's
// dialog of deletion does (its subject is forgotten as soon as it closes), and the notification that follows.
// « Envois » counts what the dialog sent.
export default function Movements() {
  const [subject, setSubject] = useState(undefined);
  const [sent, setSent] = useState(0);
  const [result, setResult] = useState("");
  return (
    <main className="gaia-screen">
      <ActionButton variant="primary">Appuyer</ActionButton>
      <p>Chargement <GaiaSpinner /></p>
      <p><GaiaWorkIndicator />Gaia réfléchit…</p>
      <ActionButton onPress={() => { setResult(""); setSubject("Synthèse du rapport annuel"); }}>Supprimer la conversation</ActionButton>
      <p>Envois : {sent}</p>
      <GaiaModal isOpen={Boolean(subject)} title="Supprimer cette conversation ?" subject={subject}
        description="Elle disparaît tout de suite." onClose={() => setSubject(undefined)} actions={[
          { id: "cancel", label: "Annuler", variant: "secondary", autoFocus: true, onPress: () => setSubject(undefined) },
          { id: "delete", label: "Supprimer", variant: "destructive", form: "suppression" },
        ]}>
        <form id="suppression" onSubmit={(event) => {
          event.preventDefault();
          setSent((count) => count + 1);
          setSubject(undefined);
          setResult("Conversation supprimée.");
        }} />
      </GaiaModal>
      <ActionToast title={result || undefined} onDismiss={() => setResult("")} />
    </main>
  );
}
