'use client';

import { ActionButton, GaiaStatusPage } from '@gaia/ui';

// An unforeseen error: a card in the middle, without the sidebar, as « Espace indisponible » in the application.
export default function ConsoleError() {
  return (
    <GaiaStatusPage headingId="unavailable-heading" title="Console indisponible"
      message="Nous n’avons pas pu ouvrir cette page. Réessayez dans un instant."
      action={<ActionButton variant="secondary" onPress={() => window.location.reload()}>Réessayer</ActionButton>} />
  );
}
