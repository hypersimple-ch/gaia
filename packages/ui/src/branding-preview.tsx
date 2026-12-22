"use client";

import { useId, type ReactNode } from "react";
import { GaiaBrand, type GaiaBrandLogo } from "./brand";
import { brandingTheme } from "./theme";

/** An apparence as the preview shows it: the one being edited, saved or not. */
export type GaiaBrandingPreviewValue = {
  name: string;
  color: string;
  showName: boolean;
  logo: GaiaBrandLogo | null;
  lightLogo: { url: string } | null;
};

// One screen of the espace, drawn at its real size, then scaled down to the width of its frame (styles.css). It is
// a picture: hidden from screen readers, and nothing in it takes the focus.
function PreviewScreen({ kind, caption, color, children }: { kind: string; caption: string; color: string; children: ReactNode }) {
  return (
    <figure className="gaia-preview-figure">
      <div className="gaia-preview-window" style={brandingTheme(color)} aria-hidden="true">
        <div className="gaia-preview-screen" data-screen={kind}>{children}</div>
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/**
 * The apparence of an espace as its screens show it (#236, DESIGN.md branding-preview): the application, then its
 * page of connexion, in small. The brand is the one of the screens (GaiaBrand) and the colours those of their
 * theme (brandingTheme): the couleur primaire corrigée, a logo recoloured, on a plate or replaced by the logo for
 * a light background, the name under the logo when asked, and the conversation in progress in relief. It follows
 * every change of the fields, saved or not.
 */
export function GaiaBrandingPreview({ branding }: { branding: GaiaBrandingPreviewValue }) {
  const titleId = useId();
  const { name, color, showName, logo, lightLogo } = branding;
  const brand = <GaiaBrand name={name} logo={logo} lightLogo={lightLogo} color={color} showName={showName} />;
  return (
    <section className="gaia-branding-preview" aria-labelledby={titleId}>
      <h3 id={titleId}>Aperçu</h3>
      <PreviewScreen kind="application" caption="Application" color={color}>
        <div className="gaia-preview-sidebar">
          {brand}
          <span className="gaia-preview-new">Nouvelle conversation</span>
          <span className="gaia-preview-group">Aujourd’hui</span>
          <span className="gaia-preview-row" data-sidebar-current="">Synthèse du rapport annuel</span>
          <span className="gaia-preview-row">Traduction d’un courrier client</span>
          <span className="gaia-preview-group">Plus ancien</span>
          <span className="gaia-preview-row">Préparation de l’assemblée générale</span>
        </div>
        <div className="gaia-preview-chat">
          <p className="gaia-preview-bubble">Résume ce rapport annuel en cinq points pour le conseil d’administration.</p>
          <p className="gaia-preview-answer">
            Voici les cinq points essentiels du rapport annuel&nbsp;: le chiffre d’affaires progresse de 4 %, trois nouveaux
            mandats ont été signés, le budget de formation augmente de 12 %, l’équipe compte deux collaborateurs de plus,
            et la migration informatique s’achèvera au printemps.
          </p>
          <div className="gaia-preview-composer">
            <span>Écrivez votre demande</span>
            <span className="gaia-preview-send" />
          </div>
        </div>
      </PreviewScreen>
      <PreviewScreen kind="connexion" caption="Connexion" color={color}>
        {brand}
        <div className="gaia-preview-card">
          <span className="gaia-preview-title">Connexion</span>
          <span className="gaia-preview-text">Espace de {name}</span>
          <span className="gaia-preview-label">Adresse e-mail</span>
          <span className="gaia-preview-field">nom@entreprise.ch</span>
          <span className="gaia-preview-action">Continuer</span>
        </div>
      </PreviewScreen>
    </section>
  );
}
