"use client";

import { useRef, useState } from "react";
import { ActionButton, ActionToast, GaiaSidebar, focusPageTitle } from "../../../../src";

// The bar that folds into a rail (#333), with a trial rail: commands that are buttons and links, at the top and
// at the bottom, one page in progress, and an account with the entries of the application (#345): its initials
// open the menu of the account on the right of the rail. The page says what a command did and what the bar told
// its application: its state, and each link followed. As an application does for the page in progress (#335),
// it keeps the page when « Administration » is pressed, and puts the focus on its title. It keeps the state of
// the bar as a browser does, for all its pages: another page may fold the bar or show it again (the two buttons
// that say so), and the bar reads it when the browser shows this page again. « Action de la page » ends with a
// notification.
export function Bande({ defaultCollapsed = false }) {
  const kept = useRef(defaultCollapsed);
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState("aucune");
  const [told, setTold] = useState("rien");
  const [followed, setFollowed] = useState("aucun");
  return (
    <div className="gaia-screen" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", placeItems: "stretch", padding: 0 }}>
      <GaiaSidebar
        label="Navigation principale"
        defaultCollapsed={defaultCollapsed}
        onCollapsedChange={(collapsed) => { kept.current = collapsed; setTold(collapsed ? "repliée" : "ouverte"); }}
        keptCollapsed={() => kept.current}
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
            entries: [
              { id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" },
              { id: "administration", label: "Administration", icon: "admin", href: "#administration" },
              { id: "avis", label: "Donner votre avis", icon: "avis", onAction: (trigger) => setDone(`Donner votre avis, depuis « ${trigger.getAttribute("aria-label")} »`) },
              { id: "sortie", label: "Se déconnecter", icon: "sortie", lineBefore: true, onAction: () => setDone("Se déconnecter") },
            ],
          },
        }}
      >
        <nav aria-label="Barre ouverte" style={{ display: "grid", gap: 8, padding: "88px 12px 14px" }}>
          <a href="#historique">Historique</a>
          <input aria-label="Champ de la barre" />
        </nav>
      </GaiaSidebar>
      <main style={{ padding: 24 }}>
        <h1>Zone de travail</h1>
        <ActionButton onPress={() => { setDone("Action de la page"); setNotice("Action faite."); }}>Action de la page</ActionButton>
        <ActionButton onPress={() => { kept.current = true; }}>Replier sur une autre page</ActionButton>
        <ActionButton onPress={() => { kept.current = false; }}>Afficher sur une autre page</ActionButton>
        <p>Dernière commande : {done}</p>
        <p>État dit à l’application : {told}</p>
        <p>Lien suivi : {followed}</p>
      </main>
      <ActionToast title={notice || undefined} onDismiss={() => setNotice("")} />
    </div>
  );
}
