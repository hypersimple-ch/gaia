import type { ReactNode } from "react";
import { brandingTheme } from "./theme";

export function GaiaScreen({ branding, children }: {
  branding?: { color: string } & (
    { kind: "provider" } | { kind: "enterprise"; name: string; logoUrl?: string | null }
  );
  children: ReactNode;
}) {
  return (
    <main className="gaia-screen" style={branding ? brandingTheme(branding.color) : undefined}>
      <div className={branding?.kind === "provider" ? "gaia-shell gaia-shell-provider" : "gaia-shell"}>
        {branding && (
          <header className="gaia-brand">
            {branding.kind === "provider" ? (
              <img src="/gaia.svg" alt="Gaia" width={600} height={256} />
            ) : (
              <>
                {branding.logoUrl && (
                  // The browser loads the configured URL directly; don't proxy or optimize it.
                  <img src={branding.logoUrl} alt="" referrerPolicy="no-referrer" />
                )}
                <span>{branding.name}</span>
              </>
            )}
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
