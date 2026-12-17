import { ActionLink, GaiaStatusPage } from "@gaia/ui";
import type { Metadata } from "next";
import { tabTitle } from "../lib/page-title";

export const metadata: Metadata = { title: tabTitle("Page introuvable") };

// An address no page answers: the card of « Espace indisponible », in French, with the way back to the chat.
export default function NotFound() {
  return (
    <GaiaStatusPage headingId="not-found-heading" title="Page introuvable"
      message="Cette adresse ne mène à aucune page de votre espace."
      action={<ActionLink href="/" variant="secondary">Retour au chat</ActionLink>} />
  );
}
