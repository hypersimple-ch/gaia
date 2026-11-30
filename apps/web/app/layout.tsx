import { gaiaFontClasses } from "@gaia/ui/fonts";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@gaia/ui/styles.css";

export const metadata: Metadata = { title: "Gaia", referrer: "no-referrer" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className={`light ${gaiaFontClasses}`} data-theme="light">
      <body>
        {children}
      </body>
    </html>
  );
}
