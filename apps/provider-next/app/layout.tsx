import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@gaia/ui/styles.css';

// Every HTML response needs a fresh CSP nonce and may depend on the provider session.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Console fournisseur Gaia' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className="light" data-theme="light">
      <body>
        <link rel="stylesheet" href="/gaia-typefaces.css" precedence="default" />
        {children}
      </body>
    </html>
  );
}
