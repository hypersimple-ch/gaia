import type { ReactNode } from "react";
import { GaiaBrand, ScreenBrandProvider, type GaiaBrandLogo } from "./brand";
import { ScreenThemeProvider } from "./screen-theme";
import { brandingTheme } from "./theme";

type GaiaScreenBranding = { color: string } & (
  | { kind: "provider" }
  | { kind: "enterprise"; name: string; logo?: GaiaBrandLogo | null; lightLogo?: { url: string } | null; showName?: boolean }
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
        {branding?.kind === "provider" && (
          <header className="gaia-brand">
            <img src="/gaia.svg" alt="Gaia" width={600} height={256} />
          </header>
        )}
        {branding?.kind === "enterprise" && (
          <GaiaBrand name={branding.name} logo={branding.logo} lightLogo={branding.lightLogo} color={branding.color}
            showName={branding.showName} />
        )}
        <ScreenBrandProvider brand={branding?.kind === "enterprise"
          ? { name: branding.name, logo: branding.logo, lightLogo: branding.lightLogo, color: branding.color, showName: branding.showName }
          : null}>
          <ScreenThemeProvider theme={theme}>{children}</ScreenThemeProvider>
        </ScreenBrandProvider>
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
