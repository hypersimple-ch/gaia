"use client";

import { useState } from "react";
import { GaiaTabNavigation } from "../../../../src";

const sections = ["Apparence", "Accès", "Capacités", "Routes IA", "Crédits IA"];

// The tabs of the fiche of an espace, as the console lays them out: one cell of a grid, above the text of the
// page they line up with, on a plain page. `opening` is the tab the page opens on; a click chooses another
// without leaving the page, as the Administration of the application does.
export function Row({ opening }) {
  const [chosen, setChosen] = useState(opening);
  return (
    <main className="gaia-screen" style={{ display: "grid", gap: 20, alignContent: "start", placeItems: "stretch", padding: 16, background: "var(--blanc)" }}>
      <GaiaTabNavigation aria-label="Réglages de l’espace">
        {sections.map((section) => (
          <a key={section} href={`#${section}`} aria-current={section === chosen ? "page" : undefined}
            onClick={(event) => { event.preventDefault(); setChosen(section); }}>{section}</a>
        ))}
      </GaiaTabNavigation>
      <p>Réglages de la section «&nbsp;{chosen}&nbsp;».</p>
    </main>
  );
}
