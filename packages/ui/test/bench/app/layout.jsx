import { gaiaFontClasses } from "../../../src/fonts";
import "../../../src/styles.css";
import "./banc.css";
import { Ready } from "./ready";

// As the layout of the application (apps/web/app/layout.tsx).
export default function RootLayout({ children }) {
  return (
    <html lang="fr" className={`light ${gaiaFontClasses}`} data-theme="light">
      <body>{children}<Ready /></body>
    </html>
  );
}
