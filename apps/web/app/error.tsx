"use client";

import { ActionButton, GaiaPanel, GaiaScreen } from "@gaia/ui";

export default function TenantError() {
  return (
    <GaiaScreen>
      <main>
        <GaiaPanel headingId="unavailable-heading" title="Espace indisponible">
          <p>Nous n’avons pas pu ouvrir votre espace. Réessayez dans un instant.</p>
          <div><ActionButton variant="secondary" onPress={() => window.location.reload()}>Réessayer</ActionButton></div>
        </GaiaPanel>
      </main>
    </GaiaScreen>
  );
}
