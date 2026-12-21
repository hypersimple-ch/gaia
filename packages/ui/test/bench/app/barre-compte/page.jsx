"use client";

import { useEffect, useState } from "react";
import { GaiaAccountLine, GaiaSidebar } from "../../../../src";

// The menu of the account as an application fills it (#345): two pages, a command that opens something, then,
// after a line, « Se déconnecter », which waits (« Déconnexion… ») and keeps the menu open until the page is
// told that it failed (the event « banc:echec »). The foot of the bar has its line 5 px above the line of the
// account, as in the application: the menu opens 13 px above the line of the account. As an application does
// for the page in progress (#335), the page keeps itself when « Administration » is followed. The page says
// what a command did, how many times signing out was asked, and each link followed.
export default function BarreCompte() {
  const [done, setDone] = useState("aucune");
  const [asked, setAsked] = useState(0);
  const [pending, setPending] = useState(false);
  const [followed, setFollowed] = useState("aucun");
  useEffect(() => {
    const failed = () => setPending(false);
    window.addEventListener("banc:echec", failed);
    return () => window.removeEventListener("banc:echec", failed);
  }, []);
  return (
    <div className="gaia-screen" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", placeItems: "stretch", padding: 0 }}>
      <GaiaSidebar
        label="Navigation principale"
        onFollow={(link, event) => {
          setFollowed(link.hash);
          if (link.hash === "#administration") event.preventDefault();
        }}
        rail={{
          top: [{ id: "recherche", label: "Rechercher", icon: "loupe", onPress: () => setDone("Rechercher") }],
          bottom: [],
          account: {
            initials: "LM",
            address: "lea.martin@example.test",
            detail: "12 % de crédits consommés",
            entries: [
              { id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" },
              { id: "administration", label: "Administration", icon: "admin", href: "#administration" },
              { id: "avis", label: "Donner votre avis", icon: "avis", onAction: (trigger) => setDone(`Donner votre avis, depuis « ${trigger.getAttribute("aria-label")} »`) },
              {
                id: "sortie", label: "Se déconnecter", icon: "sortie", lineBefore: true, pendingLabel: "Déconnexion…", pending,
                onAction: () => { setPending(true); setAsked((count) => count + 1); },
              },
            ],
          },
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", boxSizing: "border-box", height: "100%", padding: "88px 12px 14px" }}>
          <nav aria-label="Barre ouverte" style={{ display: "grid", gap: 8 }}>
            <a href="#historique">Historique</a>
          </nav>
          <div style={{ marginTop: "auto", paddingTop: 4, borderTop: "1px solid var(--gris-contour)" }}>
            <GaiaAccountLine menuOffset={13} />
          </div>
        </div>
      </GaiaSidebar>
      <main style={{ padding: 24, minHeight: "100vh" }}>
        <h1>Zone de travail</h1>
        <p>Dernière commande : {done}</p>
        <p>Déconnexions demandées : {asked}</p>
        <p>Lien suivi : {followed}</p>
      </main>
    </div>
  );
}
