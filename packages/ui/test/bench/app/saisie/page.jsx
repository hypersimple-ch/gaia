"use client";

import { useEffect, useState } from "react";
import { ActionButton, GaiaInfoButton, GaiaModal, GaiaSelect, GaiaTextArea } from "../../../../src";

const roles = [{ id: "membre" }, { id: "administrateur" }];

// A dialog one types in: it says when its text is not saved. Behind it, a menu that Escape closes, as the sidebars
// of the applications do on a phone: an Escape the dialog refuses must not reach it, nor the one that closes the
// explanation behind its ⓘ.
export default function UnsavedText() {
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(true);
  const [message, setMessage] = useState("");
  const [role, setRole] = useState("membre");
  useEffect(() => {
    const listen = (event) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  return (
    <main className="gaia-screen">
      <p>{menuOpen ? "Menu ouvert" : "Menu fermé"}</p>
      <ActionButton onPress={() => { setMessage(""); setOpen(true); }}>Écrire un message</ActionButton>
      <GaiaModal title="Nouveau message" isOpen={open} hasUnsavedText={message.trim() !== ""} onClose={() => setOpen(false)} actions={[
        { id: "cancel", label: "Annuler", variant: "secondary", onPress: () => setOpen(false) },
      ]}>
        <GaiaTextArea name="message" label="Votre message" value={message} onChange={setMessage} autoFocus />
        <GaiaSelect label="Rôle" items={roles} selectedKey={role} onSelectionChange={setRole} renderItem={(item) => item.id} />
        <GaiaInfoButton label="À propos du rôle">Un administrateur gère les membres.</GaiaInfoButton>
      </GaiaModal>
    </main>
  );
}
