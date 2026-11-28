import type { ReactNode } from "react";
import { brandingTheme } from "./theme";

export function GaiaScreen({ branding, children }: {
  branding?: { name: string; logoUrl?: string | null; color: string };
  children: ReactNode;
}) {
  return (
    <main className="gaia-screen" style={branding ? brandingTheme(branding.color) : undefined}>
      <div className="gaia-shell">
        {branding && (
          <header className="gaia-brand">
            {branding.logoUrl && (
              // The browser loads the configured URL directly; don't proxy or optimize it.
              <img src={branding.logoUrl} alt="" referrerPolicy="no-referrer" />
            )}
            <span>{branding.name}</span>
          </header>
        )}
        {children}
      </div>
    </main>
  );
}

export function GaiaPanel({ headingId, title, description, variant, children }: {
  headingId: string;
  title: string;
  description?: ReactNode;
  variant?: "auth";
  children: ReactNode;
}) {
  return (
    <section className={variant === "auth" ? "gaia-panel auth-panel" : "gaia-panel"} aria-labelledby={headingId}>
      <div className="panel-heading">
        <h1 id={headingId}>{title}</h1>
        {description && <p className="secondary">{description}</p>}
      </div>
      {children}
    </section>
  );
}
