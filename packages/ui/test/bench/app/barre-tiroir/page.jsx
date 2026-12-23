"use client";

import { useEffect, useRef, useState } from "react";
import { ActionButton, ActionToast, GaiaAccountLine, GaiaDropdown, GaiaModal, GaiaSidebar, useGaiaSidebarDrawer } from "../../../../src";

// A command of the bar that is the application’s own, as an application writes one: in the drawer, it closes it
// (useGaiaSidebarDrawer).
function Command({ name, onChoose }) {
  const drawer = useGaiaSidebarDrawer();
  return <button type="button" onClick={() => { drawer?.close(); onChoose(name); }}>{name}</button>;
}

// The bar as a drawer on a phone (#348), filled as an application fills it: a brand at its head, « Rechercher »
// and a conversation, which close the drawer and take the focus to the page; « Nouvelle conversation », which
// closes it; a link; a title to rename, whose field keeps Escape; the menu « … » of a conversation and the dialog
// it opens, which stay above the open drawer: once the deletion is confirmed, the conversation and its menu are
// gone; a history that scrolls; the line of the account at its foot.
// « Se déconnecter » waits (« Déconnexion… ») until the page is told that it failed (the event « banc:echec »):
// a notification then says so. « Donner votre avis » says what it was given to give the focus back to, and whether
// the drawer was still on the page. The page says what a command did and each link followed; it is higher than
// the screen, to scroll.
export default function BarreTiroir() {
  const field = useRef(null);
  const [done, setDone] = useState("aucune");
  const [followed, setFollowed] = useState("aucun");
  const [asked, setAsked] = useState(0);
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const failed = () => { setPending(false); setNotice("Déconnexion non confirmée"); };
    window.addEventListener("banc:echec", failed);
    return () => window.removeEventListener("banc:echec", failed);
  }, []);
  // As an application does: the focus moves once the page shows what was chosen, the drawer no longer holding it.
  const [focusAsked, setFocusAsked] = useState(0);
  useEffect(() => { if (focusAsked) field.current?.focus(); }, [focusAsked]);
  const choose = (name, focus) => {
    setDone(name);
    if (focus) setFocusAsked((count) => count + 1);
  };
  return (
    <div className="gaia-screen banc-ecran" data-barre-en-haut="48rem">
      <GaiaSidebar
        label="Navigation principale"
        drawer={{ label: "Navigation", head: <p style={{ margin: 0, padding: "16px 24px 0" }}>Cabinet d’essai</p> }}
        onFollow={(link, event) => {
          setFollowed(link.hash);
          if (link.hash === "#administration") event.preventDefault();
        }}
        rail={{
          top: [{ id: "recherche", label: "Rechercher", icon: "loupe", onPress: () => setDone("Rechercher") }],
          bottom: [],
        }}
        account={{
          initials: "LM",
          address: "lea.martin@example.test",
          detail: "12\u00a0% de crédits consommés",
          entries: [
            { id: "reglages", label: "Réglages", icon: "reglages", href: "#reglages" },
            { id: "administration", label: "Administration", icon: "admin", href: "#administration" },
            { id: "avis", label: "Donner votre avis", icon: "avis", onAction: (trigger) => setDone(`Donner votre avis, depuis « ${trigger.getAttribute("aria-label")} », ${document.querySelector('[role="dialog"]') ? "tiroir encore là" : "tiroir parti"}`) },
            {
              id: "sortie", label: "Se déconnecter", icon: "sortie", lineBefore: true, pendingLabel: "Déconnexion…", pending,
              onAction: () => { setPending(true); setAsked((count) => count + 1); },
            },
          ],
        }}
      >
        <div className="banc-barre">
          <Command name="Rechercher" onChoose={(name) => choose(name, true)} />
          <Command name="Nouvelle conversation" onChoose={(name) => choose(name, false)} />
          <a href="#historique">Historique</a>
          <input
            aria-label="Titre à renommer"
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              setDone("Renommage annulé");
            }}
          />
          {!deleted && (
            <GaiaDropdown
              label="Actions de la conversation"
              trigger="…"
              items={[{ label: "Supprimer", command: "supprimer", destructive: true }]}
              onCommand={() => setDeleting(true)}
            />
          )}
          <ul className="banc-historique">
            {Array.from({ length: 30 }, (_, index) => (
              <li key={index}><Command name={`Conversation ${index + 1}`} onChoose={(name) => choose(name, true)} /></li>
            ))}
          </ul>
          <div className="banc-pied"><GaiaAccountLine menuOffset={13} /></div>
          <GaiaModal
            title="Supprimer cette conversation ?"
            isOpen={deleting}
            onClose={() => setDeleting(false)}
            actions={[
              { id: "annuler", label: "Annuler", variant: "secondary", onPress: () => setDeleting(false) },
              { id: "supprimer", label: "Supprimer", variant: "destructive", onPress: () => { setDeleting(false); setDeleted(true); setDone("Conversation supprimée"); } },
            ]}
          >
            <p>Elle sera supprimée pour de bon.</p>
          </GaiaModal>
        </div>
      </GaiaSidebar>
      <main style={{ padding: 24, minHeight: 1600 }}>
        <h1>Zone de travail</h1>
        <input ref={field} aria-label="Champ de la page" />
        <ActionButton onPress={() => { setDone("Action de la page"); setNotice("Action faite."); }}>Action de la page</ActionButton>
        <p>Dernière commande : {done}</p>
        <p>Déconnexions demandées : {asked}</p>
        <p>Lien suivi : {followed}</p>
      </main>
      <ActionToast title={notice || undefined} error={notice.startsWith("Déconnexion")} onDismiss={() => setNotice("")} />
    </div>
  );
}
