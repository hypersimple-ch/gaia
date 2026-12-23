"use client";

import { useState } from "react";
import { GaiaDropdown, GaiaInfoButton, GaiaSelect, Menu, MenuItem, MenuTrigger, Popover, Button } from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// What opens in a popover: a menu of @gaia/ui, a list, a menu made of the primitives @gaia/ui gives the
// applications (as the history of the chat), an explanation behind ⓘ, and a menu asked above its command, as
// « Modèle » of the chat: at the top of this page it has no room there, and opens under it. « Dernière commande »
// says the entry chosen in the first menu.
export default function Menus() {
  const [command, setCommand] = useState("");
  return (
    <main className="gaia-screen" style={{ display: "flex", gap: 24, padding: 24, alignItems: "start" }}>
      <GaiaDropdown label="Actions du membre" trigger="…" items={[{ label: "Renommer", command: "rename" }]} onCommand={(chosen) => setCommand(chosen === "rename" ? "Renommer" : chosen)} />
      <p>Dernière commande : {command}</p>
      <GaiaSelect label="Rôle" items={roles} selectedKey="membre" onSelectionChange={() => {}} renderItem={(role) => role.id} />
      <MenuTrigger>
        <Button aria-label="Actions de la conversation">⋯</Button>
        <Popover>
          <Menu aria-label="Conversation"><MenuItem>Supprimer</MenuItem></Menu>
        </Popover>
      </MenuTrigger>
      <GaiaInfoButton label="À propos du rôle">Un administrateur gère les membres.</GaiaInfoButton>
      <MenuTrigger>
        <Button aria-label="Modèle du chat">Modèle</Button>
        <Popover placement="top start">
          <Menu aria-label="Modèle"><MenuItem>Rapide</MenuItem></Menu>
        </Popover>
      </MenuTrigger>
    </main>
  );
}
