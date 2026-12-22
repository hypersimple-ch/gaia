"use client";

import { useState } from "react";
import { GaiaDropdown, GaiaSearchField, GaiaSelect, Pictogram } from "../../../../src";

const states = [{ id: "Tous les états" }, { id: "À traiter" }, { id: "Prêt" }];

// The head of a list of the console, whose controls are 36 px high: its search, filled; a filter as wide as
// « État » (184 px), whose button opens a list; and the menu of a row behind « … », a button with a pictogram alone.
export default function Lists() {
  const [state, setState] = useState("Tous les états");
  return (
    <main className="gaia-screen" style={{ "--gaia-control-height": "2.25rem", minHeight: 0, display: "flex", gap: 24, padding: 24, alignItems: "end", justifyContent: "start" }}>
      <GaiaSearchField label="Rechercher un espace" defaultValue="Alpe" />
      <div style={{ inlineSize: "11.5rem" }}>
        <GaiaSelect label="État" items={states} selectedKey={state} onSelectionChange={setState} renderItem={(item) => item.id} />
      </div>
      <GaiaDropdown label="Plus d’actions pour Alpe" triggerClassName="gaia-button gaia-icon-button" trigger={<Pictogram name="plus3" />}
        items={[{ label: "Apparence", href: "#apparence" }, { label: "Supprimer", command: "delete", destructive: true }]} onCommand={() => {}} />
    </main>
  );
}
