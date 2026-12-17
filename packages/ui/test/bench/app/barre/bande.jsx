"use client";

import { useState } from "react";
import { ActionButton, GaiaSidebar, focusPageTitle } from "../../../../src";

// The bar that folds into a rail (#333), with a trial rail: the commands of the application, one page in
// progress, and an account. The page says what a command did and what the bar told its application: its state,
// and each link followed. As an application does for the page in progress (#335), it keeps the page when
// « Administration » is pressed, and puts the focus on its title.
export function Bande({ defaultCollapsed = false }) {
  const [done, setDone] = useState("aucune");
  const [told, setTold] = useState("rien");
  const [followed, setFollowed] = useState("aucun");
  return (
    <div className="gaia-screen" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", placeItems: "stretch", padding: 0 }}>
      <GaiaSidebar
        label="Navigation principale"
        defaultCollapsed={defaultCollapsed}
        onCollapsedChange={(collapsed) => setTold(collapsed ? "repliée" : "ouverte")}
        onFollow={(link, event) => {
          setFollowed(link.hash);
          if (link.hash !== "#administration") return;
          event.preventDefault();
          focusPageTitle(document.querySelector("main h1"));
        }}
        rail={{
          top: [
            { id: "recherche", label: "Rechercher", icon: "loupe", onPress: () => setDone("Rechercher") },
            { id: "nouvelle", label: "Nouvelle conversation", icon: "plus", variant: "new", onPress: () => setDone("Nouvelle conversation") },
          ],
          bottom: [
            { id: "espace", label: "Espace de travail", icon: "gauche", href: "#espace" },
            { id: "administration", label: "Administration", icon: "admin", href: "#administration", current: true },
            { id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" },
            { id: "avis", label: "Donner votre avis", icon: "avis", onPress: () => setDone("Donner votre avis") },
          ],
          account: {
            initials: "LM",
            address: "lea.martin@example.test",
            detail: "12 % de crédits consommés",
            action: <ActionButton variant="primary" fullWidth onPress={() => setDone("Se déconnecter")}>Se déconnecter</ActionButton>,
          },
        }}
      >
        <nav aria-label="Barre ouverte" style={{ display: "grid", gap: 8, padding: "88px 12px 14px" }}>
          <a href="#historique">Historique</a>
        </nav>
      </GaiaSidebar>
      <main style={{ padding: 24 }}>
        <h1>Zone de travail</h1>
        <ActionButton onPress={() => setDone("Action de la page")}>Action de la page</ActionButton>
        <p>Dernière commande : {done}</p>
        <p>État dit à l’application : {told}</p>
        <p>Lien suivi : {followed}</p>
      </main>
    </div>
  );
}
