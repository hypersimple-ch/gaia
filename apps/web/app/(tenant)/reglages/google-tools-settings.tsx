"use client";

import {
  GOOGLE_TOOL_CAPABILITY_LABELS,
  type GoogleToolCapability,
} from "@gaia/provisioning/google-tools";
import {
  ActionButton, ActionLink, ActionToast, GaiaModal, GaiaSettingsRow, GaiaSkeleton, Notice, Pictogram,
  restoreTriggerFocus,
} from "@gaia/ui";
import { useCallback, useEffect, useRef, useState } from "react";

type GoogleToolsStatus = "disabled" | "disconnected" | "connected" | "reauthorize_required";
type GoogleToolsSettingsData = {
  capabilities: GoogleToolCapability[];
  status: GoogleToolsStatus;
  accountEmail: string | null;
  loginEmail: string;
  usesGoogleLogin: boolean;
};

type OAuthOutcome = "connected" | "reauthorized" | "wrong_account" | "failed";

function formatCapabilityList(capabilities: readonly GoogleToolCapability[]) {
  return capabilities.map((capability) => GOOGLE_TOOL_CAPABILITY_LABELS[capability]).join(" · ");
}

function readOutcomeFromLocation(): OAuthOutcome | undefined {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("google_tools");
  if (value === "connected" || value === "reauthorized" || value === "wrong_account" || value === "failed") {
    return value;
  }
  return undefined;
}

function clearOutcomeFromLocation() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("google_tools")) return;
  url.searchParams.delete("google_tools");
  window.history.replaceState(window.history.state, "", url);
}

export function GoogleToolsSettings() {
  const [data, setData] = useState<GoogleToolsSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<401 | "error" | null>(null);
  const [authPending, setAuthPending] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnectPending, setDisconnectPending] = useState(false);
  const [toast, setToast] = useState<{ message: string; error?: boolean }>();
  const [oauthError, setOauthError] = useState<"wrong_account" | "failed">();
  const [focusConnect, setFocusConnect] = useState(false);

  const connectRef = useRef<HTMLButtonElement>(null);
  const disconnectRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const outcome = readOutcomeFromLocation();
    if (!outcome) return;
    clearOutcomeFromLocation();
    if (outcome === "connected") {
      setToast({ message: "Compte Google connecté." });
    } else if (outcome === "reauthorized") {
      setToast({ message: "Autorisation Google mise à jour." });
    } else {
      setOauthError(outcome);
    }
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch("/api/settings/google-tools", { cache: "no-store", signal });
      if (response.status === 401) {
        setLoadError(401);
        setData(null);
        return;
      }
      if (!response.ok) {
        setLoadError("error");
        return;
      }
      const next: GoogleToolsSettingsData = await response.json();
      setData(next);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setLoadError("error");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!focusConnect || data?.status !== "disconnected") return;
    setFocusConnect(false);
    connectRef.current?.focus({ preventScroll: true });
  }, [focusConnect, data?.status]);

  async function startOAuth() {
    if (authPending || disconnectPending) return;
    setAuthPending(true);
    setOauthError(undefined);
    setToast(undefined);
    try {
      const response = await fetch("/api/google-tools/start", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (response.status === 401) {
        setLoadError(401);
        setData(null);
        setAuthPending(false);
        return;
      }
      if (response.ok) {
        const { url } = await response.json() as { url: string };
        window.location.assign(url);
        return;
      }
    } catch { /* Handled below. */ }
    setAuthPending(false);
    setOauthError("failed");
  }

  function closeDisconnectModal() {
    if (disconnectPending) return;
    setConfirmDisconnect(false);
    restoreTriggerFocus(disconnectRef.current);
  }

  async function disconnectAccount() {
    if (disconnectPending) return;
    setDisconnectPending(true);
    setToast(undefined);
    try {
      const response = await fetch("/api/settings/google-tools", {
        method: "DELETE",
        cache: "no-store",
      });
      if (response.status === 401) {
        setConfirmDisconnect(false);
        setLoadError(401);
        setData(null);
        return;
      }
      if (!response.ok) throw new Error("disconnect_failed");
      const next: GoogleToolsSettingsData = await response.json();
      setConfirmDisconnect(false);
      setOauthError(undefined);
      setData(next);
      setFocusConnect(true);
      setToast({ message: "Compte Google déconnecté. Vos conversations et votre mémoire restent." });
    } catch {
      setConfirmDisconnect(false);
      setToast({
        message: "Impossible de déconnecter ce compte Google. Réessayez.",
        error: true,
      });
      restoreTriggerFocus(disconnectRef.current);
    } finally {
      setDisconnectPending(false);
    }
  }

  if (loadError === 401) {
    return (
      <div className="tenant-settings-load-error">
        <Notice error>Votre session a expiré.</Notice>
        <ActionLink variant="secondary" size="md" href="/connexion">Se reconnecter</ActionLink>
      </div>
    );
  }

  if (loadError === "error" && !data) {
    return (
      <div className="tenant-settings-load-error">
        <Notice error>Impossible de charger vos connexions.</Notice>
        <ActionButton
          variant="secondary"
          size="md"
          type="button"
          isPending={loading}
          pendingLabel="Nouvel essai…"
          onPress={() => void load()}
        >
          Réessayer
        </ActionButton>
      </div>
    );
  }

  return (
    <section className="tenant-settings-section" aria-labelledby="connexions-heading">
      <h2 id="connexions-heading">Connexions</h2>
      {loading && !data ? (
        <>
          <span className="tenant-settings-loading-status" role="status">Chargement des connexions…</span>
          <div className="tenant-settings-skeleton" aria-hidden="true">
            <GaiaSkeleton />
            <GaiaSkeleton />
          </div>
        </>
      ) : data && (
        <GaiaSettingsRow
          icon={<Pictogram name="lien" />}
          title="Compte Google pour vos outils"
          actions={data.status === "disabled" ? undefined : (
            <>
              {data.status === "disconnected" && (
                <ActionButton
                  ref={connectRef}
                  type="button"
                  variant="primary"
                  size="md"
                  isPending={authPending}
                  pendingLabel="Connexion…"
                  onPress={() => void startOAuth()}
                >
                  Connecter
                </ActionButton>
              )}
              {data.status === "reauthorize_required" && (
                <ActionButton
                  type="button"
                  variant="primary"
                  size="md"
                  isPending={authPending}
                  pendingLabel="Réautorisation…"
                  isDisabled={disconnectPending}
                  onPress={() => void startOAuth()}
                >
                  Réautoriser
                </ActionButton>
              )}
              {(data.status === "connected" || data.status === "reauthorize_required") && (
                <ActionButton
                  ref={disconnectRef}
                  type="button"
                  variant="secondary"
                  size="md"
                  isDisabled={authPending}
                  onPress={() => {
                    disconnectRef.current?.focus({ preventScroll: true });
                    setConfirmDisconnect(true);
                  }}
                >
                  Déconnecter
                </ActionButton>
              )}
            </>
          )}
        >
          {data.status === "disabled" && (
            <p>Aucun outil Google n’est activé pour cet espace.</p>
          )}
          {data.status === "disconnected" && (
            <>
              <p>Pas connecté. Gaia ne peut pas accéder à vos outils Google.</p>
              <p>Outils activés pour cet espace : {formatCapabilityList(data.capabilities)}.</p>
            </>
          )}
          {data.status === "connected" && (
            <>
              <span className="tenant-settings-status">
                <Pictogram name="coche" />
                <span>Connecté : {data.accountEmail}</span>
              </span>
              <p>Outils autorisés : {formatCapabilityList(data.capabilities)}.</p>
            </>
          )}
          {data.status === "reauthorize_required" && (
            <>
              {data.accountEmail && <span className="tenant-settings-account">{data.accountEmail}</span>}
              <Notice info>
                Les droits nécessaires ont changé ou l’autorisation a expiré. Réautorisez ce compte pour reprendre l’accès aux outils Google.
              </Notice>
            </>
          )}
          {oauthError === "wrong_account" && (
            <Notice error>
              <strong>Ce n’est pas le bon compte.</strong> Connectez le compte {data.loginEmail}, celui avec lequel vous ouvrez Gaia.
            </Notice>
          )}
          {oauthError === "failed" && (
            <Notice error>La connexion du compte Google n’a pas abouti. Réessayez.</Notice>
          )}
        </GaiaSettingsRow>
      )}
      {confirmDisconnect && data?.accountEmail && (
        <GaiaModal
          title="Déconnecter ce compte Google ?"
          subject={data.accountEmail}
          description="Déconnecter ce compte retire les jetons de cet espace et coupe les nouvelles opérations, sans fermer votre compte Gaia ni toucher à vos conversations et à votre mémoire. Pour retirer aussi l’autorisation côté Google (ce qui peut couper l’accès sur d’autres espaces Gaia utilisant ce compte), rendez-vous dans les paramètres de votre compte Google."
          onClose={closeDisconnectModal}
          isPending={disconnectPending}
          actions={[
            { id: "cancel", label: "Annuler", variant: "secondary", autoFocus: true, onPress: closeDisconnectModal },
            {
              id: "disconnect",
              label: "Déconnecter",
              variant: "destructive",
              isPending: disconnectPending,
              pendingLabel: "Déconnexion…",
              onPress: () => void disconnectAccount(),
            },
          ]}
        >
          {null}
        </GaiaModal>
      )}
      <ActionToast
        title={toast?.message}
        error={toast?.error}
        onDismiss={() => setToast(undefined)}
      />
    </section>
  );
}
