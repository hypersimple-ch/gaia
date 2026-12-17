'use client';

import { ActionButton, GaiaPanel, GaiaScreen } from '@gaia/ui';

// An unforeseen error: a card in the middle, without the sidebar, as « Espace indisponible » in the application.
export default function ConsoleError() {
  return (
    <GaiaScreen>
      <main>
        <GaiaPanel headingId="unavailable-heading" title="Console indisponible">
          <p>Nous n’avons pas pu ouvrir cette page. Réessayez dans un instant.</p>
          <div><ActionButton variant="secondary" onPress={() => window.location.reload()}>Réessayer</ActionButton></div>
        </GaiaPanel>
      </main>
    </GaiaScreen>
  );
}
