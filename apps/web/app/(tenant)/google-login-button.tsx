"use client";

import { ActionButton, ActionToast } from "@gaia/ui";
import { useState } from "react";
import { postAuth } from "../../lib/auth";
import { clearGoogleRefusal } from "./google-refusal";

export function GoogleLoginButton({ token, onInvalid, beforeRedirect }: {
  token?: string;
  onInvalid?: () => void;
  beforeRedirect?: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"disabled" | "unavailable">();

  async function start() {
    if (pending) return;
    clearGoogleRefusal();
    setPending(true);
    setError(undefined);
    try {
      const response = await postAuth("/api/auth/google/start", token ? { token } : {});
      if (response.ok) {
        const { url } = await response.json() as { url: string };
        beforeRedirect?.();
        window.location.assign(url);
        return;
      }
      if (response.status === 404) {
        const { code } = await response.json() as { code?: string };
        if (code === "invalid_invitation" && onInvalid) {
          onInvalid();
          return;
        }
        if (code === "google_login_disabled") {
          setError("disabled");
          setPending(false);
          return;
        }
      }
    } catch { /* Display the same recovery for network failure. */ }
    setError("unavailable");
    setPending(false);
  }

  return (
    <div className="gaia-form">
      <ActionToast
        title={error === "disabled" ? "Connexion Google désactivée" : error ? "Connexion Google indisponible" : undefined}
        description={error === "disabled"
          ? `${token ? "Créez un mot de passe" : "Utilisez votre mot de passe"} ou rechargez la page.`
          : "Réessayez dans un instant."}
        error
      />
      <p className="secondary google-login-divider">ou</p>
      {/* google-login-button has no style: it is the selector of this button's exception in DESIGN.md. */}
      <ActionButton className="google-login-button" type="button" variant="secondary" size="lg" fullWidth isPending={pending} pendingLabel="Connexion…" onPress={start}>
        <svg className="auth-pictogram" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
          <path fill="#4285F4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.91H24v7.4h11.04a9.44 9.44 0 0 1-4.1 6.19v5.16h6.63c3.88-3.58 6.04-8.85 6.04-14.84Z" />
          <path fill="#34A853" d="M24 44c5.51 0 10.13-1.83 13.51-4.7l-6.63-5.16c-1.83 1.23-4.17 1.96-6.88 1.96-5.32 0-9.83-3.6-11.44-8.45H5.73v5.32A20 20 0 0 0 24 44Z" />
          <path fill="#FBBC05" d="M12.56 27.65a12.04 12.04 0 0 1 0-7.3v-5.32H5.73a20.02 20.02 0 0 0 0 17.94l6.83-5.32Z" />
          <path fill="#EA4335" d="M24 11.9c3.05 0 5.78 1.05 7.94 3.11l5.91-5.91A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.73 15.03l6.83 5.32C14.17 15.5 18.68 11.9 24 11.9Z" />
        </svg>
        {token ? "Activer mon accès avec Google" : "Se connecter avec Google"}
      </ActionButton>
    </div>
  );
}
