"use client";

import { GaiaPanel, GaiaScreen } from "@gaia/ui";

export default function TenantError() {
  return (
    <GaiaScreen>
      <GaiaPanel headingId="unavailable-heading" title="Espace indisponible">
        <p>Nous n’avons pas pu ouvrir votre espace. Réessayez dans un instant.</p>
        <a href="/">Réessayer</a>
      </GaiaPanel>
    </GaiaScreen>
  );
}
