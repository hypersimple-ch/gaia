"use client";

import { gaiaFontClasses } from "@gaia/ui/fonts";
import TenantError from "./error";
import "@gaia/ui/styles.css";

// An error in the root layout itself: the same page as error.tsx, in a document of its own (Next.js replaces
// the root layout with this file), so that no English page of Next.js shows.
export default function GlobalError() {
  return (
    <html lang="fr" className={`light ${gaiaFontClasses}`} data-theme="light">
      <body>
        <TenantError />
      </body>
    </html>
  );
}
