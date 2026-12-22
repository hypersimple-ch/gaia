"use client";

import { GaiaTabNavigation } from "../../../../src";

// The row of tabs laid out as a bar from edge to edge of its panel, as the Administration of the application
// does (banc.css): under the head of the panel, its tabs at its foot, the content right under it.
export default function TabsAsABar() {
  return (
    <main className="gaia-screen" style={{ display: "block", padding: 16, background: "var(--blanc)" }}>
      <div className="banc-panneau">
        <header>Administration</header>
        <GaiaTabNavigation aria-label="Administration">
          <a href="#utilisateurs" aria-current="page">Utilisateurs</a>
          <a href="#credits">Crédits IA</a>
          <a href="#journal">Journal</a>
        </GaiaTabNavigation>
        <section>Utilisateurs de l’espace.</section>
      </div>
    </main>
  );
}
