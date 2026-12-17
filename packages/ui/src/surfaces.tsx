import type { ReactNode } from "react";
import { ScreenThemeProvider } from "./screen-theme";
import { brandingTheme } from "./theme";

type GaiaScreenBranding = { color: string } & (
  { kind: "provider" } | { kind: "enterprise"; name: string; logoUrl?: string | null }
);

export function GaiaScreen({ branding, children }: {
  branding?: GaiaScreenBranding;
  children: ReactNode;
}) {
  const theme = branding ? brandingTheme(branding.color) : undefined;
  // The page puts its own <main> around its content: the brand above it, and a sidebar beside it, stay out
  // of the main landmark, so that a screen reader does not announce them as the content (#280).
  return (
    <div className="gaia-screen" style={theme}>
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
        <ScreenThemeProvider theme={theme}>{children}</ScreenThemeProvider>
      </div>
    </div>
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

// A page that only says where one stands, with one way on: « Page introuvable », « Espace indisponible »,
// « Console indisponible ». A card in the middle, without the sidebar, under the apparence of the espace when
// it can be read; its action is the first stop of Tab.
export function GaiaStatusPage({ headingId, title, message, action, branding }: {
  headingId: string;
  title: string;
  message: string;
  action: ReactNode;
  branding?: GaiaScreenBranding;
}) {
  return (
    <GaiaScreen branding={branding}>
      <main>
        <GaiaPanel headingId={headingId} title={title}>
          <p>{message}</p>
          <div>{action}</div>
        </GaiaPanel>
      </main>
    </GaiaScreen>
  );
}
