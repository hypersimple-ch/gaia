import { connection } from "next/server";
import type { CSSProperties, ReactNode } from "react";
import { getBranding } from "../../lib/backend";

const authNeutralSurface = "#f1f4f8";

function linearRgb(hex: string) {
  return [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

function luminance([red, green, blue]: number[]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// The neutral hover fill is darker than the white card. Meeting AA on it covers both states.
const modifierLuminanceLimit = (luminance(linearRgb(authNeutralSurface)) + 0.05) / 4.5 - 0.05;
// Primary actions sit on the white tenant panel. Keep the darker contour at 3:1 or better.
const primaryBorderLuminanceLimit = (1 + 0.05) / 3 - 0.05;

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
  const rgb = linearRgb(color);
  const light = luminance(rgb);
  const theme = {
    "--tenant-accent": color,
    "--tenant-accent-text": light >= 0.17913 ? "#000" : "#fff",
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
