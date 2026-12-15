"use client";

import { GaiaDropdown, GaiaInfoButton, GaiaSelect, Menu, MenuItem, MenuTrigger, Popover, Button } from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// What opens in a popover: a menu of @gaia/ui, a list, a menu made of the primitives @gaia/ui gives the
// applications (as the history of the chat), and an explanation behind ⓘ.
export default function Menus() {
  return (
    <main className="gaia-screen" style={{ display: "flex", gap: 24, padding: 24, alignItems: "start" }}>
      <GaiaDropdown label="Actions du membre" trigger="…" items={[{ label: "Renommer", command: "rename" }]} onCommand={() => {}} />
      <GaiaSelect label="Rôle" items={roles} selectedKey="membre" onSelectionChange={() => {}} renderItem={(role) => role.id} />
      <MenuTrigger>
        <Button aria-label="Actions de la conversation">⋯</Button>
        <Popover>
          <Menu aria-label="Conversation"><MenuItem>Supprimer</MenuItem></Menu>
        </Popover>
      </MenuTrigger>
      <GaiaInfoButton label="À propos du rôle">Un administrateur gère les membres.</GaiaInfoButton>
    </main>
  );
}
