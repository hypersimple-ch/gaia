"use client";

import { useState } from "react";
import { ActionButton, ActionToast, GaiaSidebar } from "../../../../src";

// The bar of the console (#334), which arrives folded: its application puts the bar on top of the page under
// 60rem, not 48rem. Its rail has three pages and the account, nothing at the bottom but the initials; the page
// shown is a page under « Espaces » (a fiche d’espace). « Action de la page » ends with a notification.
export default function BarreConsole() {
  const [notice, setNotice] = useState("");
  return (
    <div className="gaia-screen" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", placeItems: "stretch", padding: 0 }}>
      <GaiaSidebar
        label="Navigation principale"
        topBarUnder="60rem"
        defaultCollapsed
        rail={{
          top: [
            { id: "espaces", label: "Espaces", icon: "admin", href: "#espaces", current: "section" },
            { id: "service-ia", label: "Service IA", icon: "cle", href: "#service-ia" },
            { id: "avis", label: "Avis", icon: "avis", href: "#avis" },
          ],
          bottom: [],
          account: {
            initials: "LM",
            address: "lea.martin@example.test",
            detail: "Super administrateur",
            action: <ActionButton variant="primary" fullWidth>Se déconnecter</ActionButton>,
          },
        }}
      >
        <nav aria-label="Barre ouverte" style={{ display: "grid", gap: 8, padding: "88px 12px 14px" }}>
          <a href="#historique">Historique</a>
        </nav>
      </GaiaSidebar>
      <main style={{ padding: 24 }}>
        <h1>Zone de travail</h1>
        <ActionButton onPress={() => setNotice("Action faite.")}>Action de la page</ActionButton>
      </main>
      <ActionToast title={notice || undefined} onDismiss={() => setNotice("")} />
    </div>
  );
}
