import { gaiaFontClasses } from "@gaia/ui/fonts";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@gaia/ui/styles.css";

// Each page names itself in the tab (lib/page-title.ts); the icon is the ring of Gaia, as in the console.
export const metadata: Metadata = {
  title: "Gaia",
  referrer: "no-referrer",
  icons: { icon: { url: "/icon.svg", type: "image/svg+xml" }, apple: "/apple-icon.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" className={`light ${gaiaFontClasses}`} data-theme="light">
      <body>
        {children}
      </body>
    </html>
  );
}
