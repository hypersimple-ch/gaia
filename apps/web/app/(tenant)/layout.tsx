import { brandShades } from "@gaia/provisioning/appearance";
import { connection } from "next/server";
import type { CSSProperties, ReactNode } from "react";
import { getBranding } from "../../lib/backend";

const authNeutralSurface = "#f1f4f8";

function srgbChannels(hex: string) {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function linearChannel(srgb: number) {
  const channel = srgb / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: number[]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// The neutral hover fill is darker than the white card. Meeting AA on it covers both states.
const modifierLuminanceLimit = (luminance(srgbChannels(authNeutralSurface).map(linearChannel)) + 0.05) / 4.5 - 0.05;
// Primary actions sit on the white tenant panel. Keep the darker contour at 3:1 or better.
const primaryBorderLuminanceLimit = (1 + 0.05) / 3 - 0.05;
const hoverWeight = 5;

function hoverFill(channels: number[], darkLabel: boolean) {
  const mix = (target: number) => channels.map((value) =>
    Math.round((value * (100 - hoverWeight) + target * hoverWeight) / 100));
  const towardLabel = mix(darkLabel ? 0 : 255);
  // Check the 8-bit sRGB channels that CSS will paint, not the fractional blend.
  const hoverLight = luminance(towardLabel.map(linearChannel));
  const contrast = darkLabel ? (hoverLight + 0.05) / 0.05 : 1.05 / (hoverLight + 0.05);
  const fill = contrast >= 4.5 ? towardLabel : mix(darkLabel ? 255 : 0);
  return `#${fill.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function darkerShade(rgb: number[], scale: number) {
  // Scale in linear light so the shade retains its hue, then round down to stay within the limit.
  return `#${rgb.map((channel) => {
    const linear = channel * scale;
    const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.floor(srgb * 255).toString(16).padStart(2, "0");
  }).join("")}`;
}

export default async function TenantLayout({ children }: { children: ReactNode }) {
  await connection();
  const { name, logoUrl, color } = await getBranding();
  const channels = srgbChannels(color);
  const rgb = channels.map(linearChannel);
  const light = luminance(rgb);
  // CSS uses this same foreground at rest and on hover, regardless of browser support.
  const darkLabel = light >= 0.17913;
  const shade = brandShades(color);
  const theme = {
    "--tenant-accent": color,
    "--tenant-gradient-top": shade("#dde4ec"),
    "--tenant-panel-shadow": `${shade("#182b44")}12`,
    "--tenant-accent-text": darkLabel ? "#000" : "#fff",
    "--tenant-primary-hover": hoverFill(channels, darkLabel),
    "--tenant-primary-border": darkerShade(rgb, Math.min(0.85, primaryBorderLuminanceLimit / light)),
    "--auth-neutral-surface": authNeutralSurface,
    "--auth-modifier-text": light <= modifierLuminanceLimit
      ? color
      : darkerShade(rgb, modifierLuminanceLimit / light),
  } as CSSProperties;

  return (
    <main className="tenant" style={theme}>
      <div className="tenant-shell">
        <header className="tenant-brand">
          {logoUrl && (
            // Display the configured URL in the browser without a server-side image fetch.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" referrerPolicy="no-referrer" />
          )}
          <span>{name}</span>
        </header>
        {children}
      </div>
    </main>
  );
}
