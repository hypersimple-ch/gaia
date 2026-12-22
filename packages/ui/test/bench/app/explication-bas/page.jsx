"use client";

import { GaiaInfoButton } from "../../../../src";

// A ⓘ under the bottom of the window: the keyboard reaches it from the link at the top, and the page scrolls to it.
export default function InfoBelowTheFold() {
  return (
    <main className="gaia-screen">
      <a href="#haut">Haut de la page</a>
      <div style={{ height: "200vh" }} />
      <GaiaInfoButton label="À propos des valeurs">Ces valeurs sont celles demandées à la création.</GaiaInfoButton>
      <div style={{ height: "50vh" }} />
    </main>
  );
}
