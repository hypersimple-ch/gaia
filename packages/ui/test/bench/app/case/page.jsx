"use client";

import { GaiaCheckbox } from "../../../../src";

// A checkbox with its help, as in the dialog of a member's rights.
export default function CheckboxWithHelp() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, maxWidth: 480 }}>
      <GaiaCheckbox name="designer" label="Designer" description="Peut modifier l’apparence de l’espace." />
    </main>
  );
}
