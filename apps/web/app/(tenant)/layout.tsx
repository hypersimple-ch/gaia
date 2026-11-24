import { connection } from "next/server";
import type { CSSProperties, ReactNode } from "react";
import { getBranding } from "../../lib/backend";

function contrastingText(hex: string) {
  const linear = (offset: number) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return luminance >= 0.17913 ? "#000" : "#fff";
}

export default async function TenantLayout({ children }: { children: ReactNode }) {
  await connection();
  const { name, logoUrl, color, radius } = await getBranding();
  const theme = {
    "--tenant-accent": color,
    "--tenant-accent-text": contrastingText(color),
    "--tenant-radius": `${radius}px`,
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
