"use client";

import { useState } from "react";
import { ActionButton, ActionToast, GaiaAccountLine, GaiaSidebar } from "../../../../src";

// The bar of the console (#334, #346): its application puts the bar on top of the page under 60rem, not 48rem.
// Its rail has three pages and the account, nothing at the bottom but the initials; the page shown is a page
// under « Espaces » (a fiche d’espace). Open, the foot of the bar is the line of the account, under a line as in
// the console: its menu opens 8 px above that line, so 17 px above the line of the account. The menu has one
// entry, « Se déconnecter »; the page says what it did. « Action de la page » ends with a notification. Under
// 60rem the bar is a drawer behind « Menu », and the band on top of the page shows the logo beside that button.
// « Historique » is a line of the bar (gaia-sidebar-item), as the pages of the console.
export function Console({ defaultCollapsed = false }) {
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState("aucune");
  return (
    <div className="gaia-screen banc-ecran" data-barre-en-haut="60rem">
      <GaiaSidebar
        label="Navigation principale"
        drawer={{ label: "Menu", band: <a href="#espaces">Logo de la console</a> }}
        topBarUnder="60rem"
        defaultCollapsed={defaultCollapsed}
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
            entries: [{ id: "sortie", label: "Se déconnecter", icon: "sortie", onAction: () => setDone("Se déconnecter") }],
          },
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", boxSizing: "border-box", height: "100%", padding: "88px 20px 20px" }}>
          <nav aria-label="Barre ouverte" style={{ display: "grid", alignContent: "start", gap: 8, minHeight: 140 }}>
            <a className="gaia-sidebar-item" href="#historique">Historique</a>
          </nav>
          <div style={{ marginTop: "auto", paddingTop: 8, borderTop: "1px solid var(--border)" }}>
            <GaiaAccountLine menuOffset={17} />
          </div>
        </div>
      </GaiaSidebar>
      <main style={{ padding: 24, minHeight: "100vh" }}>
        <h1>Zone de travail</h1>
        <ActionButton onPress={() => { setDone("Action de la page"); setNotice("Action faite."); }}>Action de la page</ActionButton>
        <p>Dernière commande : {done}</p>
      </main>
      <ActionToast title={notice || undefined} onDismiss={() => setNotice("")} />
    </div>
  );
}
