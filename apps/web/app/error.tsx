"use client";

import { ActionButton, GaiaStatusPage } from "@gaia/ui";

// An unforeseen error under the root layout; « Réessayer » loads the page again.
export default function TenantError() {
  return (
    <GaiaStatusPage headingId="unavailable-heading" title="Espace indisponible"
      message="Nous n’avons pas pu ouvrir votre espace. Réessayez dans un instant."
      action={<ActionButton variant="secondary" onPress={() => window.location.reload()}>Réessayer</ActionButton>} />
  );
}
