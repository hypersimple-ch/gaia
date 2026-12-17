"use client";

import { correctedPrimary } from "@gaia/provisioning/appearance";
import { logoColor, type LogoCorrection } from "@gaia/provisioning/logo";
import { useCallback, useState, type CSSProperties } from "react";

/** The logo of an espace as the screens show it: its address, and what Gaia does with it when it is too clear. */
export type GaiaBrandLogo = { url: string; correction?: LogoCorrection; displayColor?: string | null };

// The brand of an espace above its screens: its logo alone, or its name when it has no logo or when the logo
// fails to load (#252). A logo that fails is taken out, without leaving its room. The name stays in the page
// for screen readers while the logo stands for it; shown, it holds on two lines on a computer and one on a
// phone, then « … » (styles.css).
// A logo too clear for the light backgrounds (#234) is shown, in this order: as the logo for a light background
// the entreprise gave; at the colour Gaia keeps for it, through a CSS mask, when it has a single colour; on a
// plate of the couleur primaire otherwise. Its file is never changed, and never put inline in the page.
export function GaiaBrand({ name, logo, lightLogo, color }: {
  name: string;
  logo?: GaiaBrandLogo | null;
  lightLogo?: { url: string } | null;
  color?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const correction = logo?.correction ?? "none";
  const shown = logo && (correction !== "none" && lightLogo ? lightLogo.url : logo.url);
  const url = shown && failed !== shown ? shown : null;
  // A logo may fail before React listens to it. An image complete without a width may also be an SVG drawn from
  // its viewBox alone, which has no width of its own in Firefox: decoding it tells them apart.
  const catchEarlyFailure = useCallback((image: HTMLImageElement | null) => {
    if (!image?.complete || image.naturalWidth > 0) return;
    const src = image.getAttribute("src");
    image.decode().catch(() => setFailed(src));
  }, []);
  const image = url && <img ref={catchEarlyFailure} src={url} alt="" onError={() => setFailed(url)} />;
  const primary = color ?? "#263E6C";
  const mask = url && logo && url === logo.url && (correction === "darken" || correction === "primary")
    ? logoColor({ correction, displayColor: logo.displayColor }, primary) : null;
  return (
    <header className="gaia-brand">
      {url && (mask ? (
        // The image keeps the room of the logo; above it, the colour shows through the logo's shape.
        <span className="gaia-brand-logo" data-correction="mask">
          {image}
          <span className="gaia-brand-mask" aria-hidden="true"
            style={{ "--gaia-logo-mask": `url("${url}")`, "--gaia-logo-color": mask } as CSSProperties} />
        </span>
      ) : correction === "plate" && url === logo?.url ? (
        <span className="gaia-brand-logo" data-correction="plate" style={{ "--gaia-logo-plate": correctedPrimary(primary) } as CSSProperties}>
          {image}
        </span>
      ) : image)}
      <span className={url ? "gaia-brand-name gaia-visually-hidden" : "gaia-brand-name"}>{name}</span>
    </header>
  );
}
