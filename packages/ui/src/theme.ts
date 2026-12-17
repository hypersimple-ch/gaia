import { brandActionPalette, brandShades, correctedPrimary } from "@gaia/provisioning/appearance";
import type { CSSProperties } from "react";

/**
 * The logo of an espace shown at one colour (#234), computed from its apparence as the theme is: that colour and,
 * for a CSS mask, the address of the logo whose shape it fills.
 */
export function logoTheme(color: string, url?: string): CSSProperties {
  return { "--gaia-logo-color": color, ...(url && { "--gaia-logo-mask": `url("${url}")` }) } as CSSProperties;
}

export function brandingTheme(color: string): CSSProperties {
  // One colour for everything the couleur primaire paints: the corrected one.
  const accent = correctedPrimary(color);
  const { foreground, hover, neutralSurface, modifierText } = brandActionPalette(accent);
  // The nuances de marque take the hue of the colour the entreprise chose, at the lightness of Gaia's blue-greys.
  const shade = brandShades(color);
  return {
    "--gaia-accent": accent,
    "--gaia-accent-soft": shade("#e5e8ed"),
    "--gaia-gradient-top": shade("#dde4ec"),
    "--gaia-panel-shadow": `${shade("#182b44")}12`,
    "--gaia-sidebar-top": shade("#eef2f6"),
    "--gaia-sidebar-bottom": shade("#f7f9fb"),
    "--gaia-user-bubble": shade("#dde4ec"),
    "--gaia-field-border": shade("#757d89"),
    "--gaia-secondary-hover": shade("#dde4ec"),
    "--gaia-sidebar-hover": shade("#d0d8e1"),
    "--gaia-accent-text": foreground,
    "--gaia-primary-hover": hover,
    "--auth-neutral-surface": neutralSurface,
    "--auth-modifier-text": modifierText,
  } as CSSProperties;
}
