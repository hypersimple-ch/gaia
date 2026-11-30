import { gaiaNavy } from '@gaia/provisioning/appearance';
import { brandingTheme } from '@gaia/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import '@gaia/ui/styles.css';

// Every HTML response needs a fresh CSP nonce and may depend on the provider session.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Console fournisseur Gaia' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-gaia-csp-nonce') ?? undefined;
  return (
    <html lang="fr" className="light" data-theme="light">
      {/* React Aria applies this nonce to its runtime interaction styles. */}
      <head><meta name="csp-nonce" nonce={nonce} /></head>
      <body style={brandingTheme(gaiaNavy)}>
        <link rel="stylesheet" href="/gaia-typefaces.css" precedence="default" />
        {children}
      </body>
    </html>
  );
}
