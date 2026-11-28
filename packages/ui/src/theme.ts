import { brandActionPalette, brandShades } from "@gaia/provisioning/appearance";
import type { CSSProperties } from "react";

export function brandingTheme(color: string): CSSProperties {
  const { foreground, hover, border, neutralSurface, modifierText } = brandActionPalette(color);
  const shade = brandShades(color);
  return {
    "--gaia-accent": color,
    "--gaia-gradient-top": shade("#dde4ec"),
    "--gaia-panel-shadow": `${shade("#182b44")}12`,
    "--gaia-accent-text": foreground,
    "--gaia-primary-hover": hover,
    "--gaia-primary-border": border,
    "--auth-neutral-surface": neutralSurface,
    "--auth-modifier-text": modifierText,
  } as CSSProperties;
}
