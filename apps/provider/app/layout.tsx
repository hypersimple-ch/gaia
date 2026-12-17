import { gaiaNavy } from '@gaia/provisioning/appearance';
import { brandingTheme } from '@gaia/ui';
import { gaiaFontClasses } from '@gaia/ui/fonts';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import '@gaia/ui/styles.css';

// Every HTML response needs a fresh CSP nonce and may depend on the provider session.
export const dynamic = 'force-dynamic';
// Each page names itself in the tab (src/page-title.ts); the icon is the ring of Gaia, as in the application.
export const metadata: Metadata = {
  title: 'Console Gaia',
  icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: '/apple-icon.png' },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-gaia-csp-nonce') ?? undefined;
  return (
    // .gaia-console marks the console at the root, for its dialogs and menus too, open in a portal (DESIGN.md).
    <html lang="fr" className={`light gaia-console ${gaiaFontClasses}`} data-theme="light">
      {/* React Aria applies this nonce to its runtime interaction styles. */}
      <head><meta name="csp-nonce" nonce={nonce} /></head>
      <body style={brandingTheme(gaiaNavy)}>
        {children}
      </body>
    </html>
  );
}
