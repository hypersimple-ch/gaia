'use client';

import { gaiaNavy } from '@gaia/provisioning/appearance';
import { brandingTheme } from '@gaia/ui';
import { gaiaFontClasses } from '@gaia/ui/fonts';
import ConsoleError from './error';
import '@gaia/ui/styles.css';

// An error in the root layout itself: the same page as error.tsx, in a document of its own (Next.js replaces
// the root layout with this file), so that no English page of Next.js shows.
export default function GlobalError() {
  return (
    <html lang="fr" className={`light gaia-console ${gaiaFontClasses}`} data-theme="light">
      <body style={brandingTheme(gaiaNavy)}>
        <ConsoleError />
      </body>
    </html>
  );
}
