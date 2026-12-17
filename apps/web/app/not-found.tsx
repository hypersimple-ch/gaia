import { ActionLink, GaiaStatusPage } from "@gaia/ui";
import type { Metadata } from "next";
import { connection } from "next/server";
import { getBranding } from "../lib/backend";
import { tabTitle } from "../lib/page-title";

export const metadata: Metadata = { title: tabTitle("Page introuvable") };

// An address no page answers: the card of « Espace indisponible », in French, with the way back to the chat,
// under the apparence of the espace as its other pages; without it if the espace cannot give it.
export default async function NotFound() {
  // Rendered for each request, as the pages of the espace: built once, it would keep no apparence.
  await connection();
  const branding = await getBranding().catch(() => undefined);
  return (
    <GaiaStatusPage headingId="not-found-heading" title="Page introuvable"
      message="Cette adresse ne mène à aucune page de votre espace."
      action={<ActionLink href="/" variant="secondary">Retour au chat</ActionLink>}
      branding={branding && { kind: "enterprise", ...branding }} />
  );
}
