"use client";

import { ActionButton, ActionToast } from "@gaia/ui";
import { useState } from "react";
import { postAuth } from "../../lib/auth";
import { clearGoogleRefusal } from "./google-refusal";

export function GoogleLoginButton({ token, onInvalid }: { token?: string; onInvalid?: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function start() {
    if (pending) return;
    clearGoogleRefusal();
    setPending(true);
    setError(false);
    try {
      const response = await postAuth("/api/auth/google/start", token ? { token } : {});
      if (response.ok) {
        const { url } = await response.json() as { url: string };
        window.location.assign(url);
        return;
      }
      // An invitation that expired or was reissued after preview invalidates this link.
      if (response.status === 404 && onInvalid) {
        onInvalid();
        return;
      }
    } catch { /* Display the same recovery for network failure. */ }
    setError(true);
    setPending(false);
  }

  return (
    <div className="gaia-form">
      <ActionToast title={error ? "Connexion Google indisponible" : undefined} description="Réessayez dans un instant." error />
      <p className="secondary" style={{ textAlign: "center" }}>ou</p>
      <ActionButton type="button" variant="secondary" isPending={pending} pendingLabel="Connexion…" onPress={start}>
        {token ? "Activer mon accès avec Google" : "Se connecter avec Google"}
      </ActionButton>
      <p className="secondary">Ce choix permet uniquement la connexion à Gaia, sans autoriser les outils Google.</p>
    </div>
  );
}
