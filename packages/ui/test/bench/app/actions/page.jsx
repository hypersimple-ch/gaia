"use client";

import { ActionButton, ActionText, GaiaTableAction, ReadOnlyEmail } from "../../../../src";

// The underlined actions (ActionButton variant="ghost"), each between two words that must not move: one in a
// sentence, one that waits, the action of a table row, one whose name goes on in hidden text, one that waits for
// its table (aria-disabled), a link of a table row, the action of a row of the console, and « Modifier » beside the
// address of the sign-in card.
export default function Actions() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, display: "grid", gap: 16, justifyItems: "start" }}>
      <p style={{ display: "flex", alignItems: "center" }}>Avant<ActionButton variant="ghost" size="sm">Réessayer</ActionButton>Après</p>
      <p style={{ display: "flex", alignItems: "center" }}>Avant<ActionButton variant="ghost" size="sm" isPending pendingLabel="Envoi…">Renvoyer</ActionButton>Après</p>
      <p style={{ display: "flex", alignItems: "start" }}>Avant<GaiaTableAction>Modifier les droits</GaiaTableAction>Après</p>
      <p style={{ display: "flex", alignItems: "start" }}>Avant<GaiaTableAction>Supprimer<span className="gaia-visually-hidden"> gpt-4o</span></GaiaTableAction>Après</p>
      <p style={{ display: "flex", alignItems: "start" }}>Avant<GaiaTableAction aria-disabled>Renvoyer l’invitation</GaiaTableAction>Après</p>
      <p style={{ display: "flex", alignItems: "start" }}>Avant<a className="gaia-table-action" href="#invitation"><ActionText>Reprendre l’invitation</ActionText></a>Après</p>
      <section className="gaia-console" aria-label="Console">
        <p style={{ display: "flex", alignItems: "start" }}>Avant<GaiaTableAction>Afficher le lien</GaiaTableAction>Après</p>
      </section>
      <section className="auth-panel" aria-label="Connexion" style={{ inlineSize: 400 }}>
        <ReadOnlyEmail email="nom@entreprise.ch" onModify={() => {}} />
      </section>
    </main>
  );
}
