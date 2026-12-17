"use client";

import { GaiaCheckbox } from "../../../../src";

// A checkbox with its help, as in the dialog of a member's rights; and one described by a note of the page as well.
export default function CheckboxWithHelp() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, maxWidth: 480 }}>
      <GaiaCheckbox name="designer" label="Designer" description="Peut modifier l’apparence de l’espace." />
      <p id="note-droits">Les droits valent dès la prochaine page.</p>
      <GaiaCheckbox name="administrator" label="Administrateur" description="Gère les membres et les crédits."
        aria-describedby="note-droits" />
    </main>
  );
}
