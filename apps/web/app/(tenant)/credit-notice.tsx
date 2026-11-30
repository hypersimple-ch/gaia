"use client";

import { Notice, Pictogram } from "@gaia/ui";
import { useState } from "react";
import "./credit-notice.css";

export function CreditNotice({ id, scope }: { id: string; scope: "company" | "individual" }) {
  const [dismissed, setDismissed] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function acknowledge() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/credits/alerts/${id}/acknowledge`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      if (response.status === 204 || response.status === 404) setDismissed(true);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  if (dismissed) return null;
  return (
    <div className="credit-notice">
      <div className="credit-notice-content">
        <Pictogram name="alerte" className="auth-pictogram" />
        <p role="status">{scope === "company"
          ? "L’entreprise a atteint 80 % de son enveloppe de crédits IA pour ce cycle."
          : "Vous avez atteint 80 % de votre budget de crédits IA pour ce cycle."}</p>
        <button type="button" className="gaia-modal-button" disabled={pending} onClick={acknowledge}>
          {pending ? "Enregistrement…" : "Marquer comme lue"}
        </button>
      </div>
      {failed && <Notice error>Impossible de marquer cette alerte comme lue. Réessayez.</Notice>}
    </div>
  );
}
