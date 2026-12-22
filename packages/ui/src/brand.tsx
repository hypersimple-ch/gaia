"use client";

import { gaiaNavy } from "@gaia/provisioning/appearance";
import { logoColor, type LogoCorrection } from "@gaia/provisioning/logo";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { logoTheme } from "./theme";

/** The logo of an espace as the screens show it: its address, and what Gaia does with it when it is too clear. */
export type GaiaBrandLogo = { url: string; correction?: LogoCorrection; displayColor?: string | null };

/** What a brand shows: the name of the espace, its logo, the couleur primaire of its screen. */
type GaiaBrandProps = {
  name: string;
  logo?: GaiaBrandLogo | null;
  lightLogo?: { url: string } | null;
  color?: string;
  showName?: boolean;
};

// The brand of an espace above its screens: its logo alone, or its name when it has no logo or when the logo
// fails to load (#252). A logo that fails is taken out, without leaving its room. The name stays in the page
// for screen readers while the logo stands for it; shown, it holds on two lines on a computer and one on a
// phone, then « … » (styles.css).
// A logo too clear for the light backgrounds (#234) is shown, in this order: as the logo for a light background
// the entreprise gave; at the colour Gaia keeps for it, through a CSS mask, when it has a single colour; on a
// white plate in relief when it has several (#353). A logo with a white part and no background, or kept on a
// background of its own, is shown as it is, unless the entreprise gave a logo for a light background. Its file
// is never changed, and never put inline in the page.
// `showName` (#235): the name shows under the logo too, for a logo the employees would not recognise alone.
// `banner`: the brand above a screen is its banner; shown a second time in the page (GaiaScreenBrand), it is not.
export function GaiaBrand({ name, logo, lightLogo, color, showName = false, banner = true }: GaiaBrandProps & { banner?: boolean }) {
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
  const primary = color ?? gaiaNavy;
  const mask = url && logo && url === logo.url && (correction === "darken" || correction === "primary")
    ? logoColor({ correction, displayColor: logo.displayColor }, primary) : null;
  const withName = Boolean(url) && showName;
  const Frame = banner ? "header" : "div";
  return (
    <Frame className="gaia-brand" data-with-name={withName || undefined}>
      {url && (mask ? (
        // The image keeps the room of the logo; above it, the colour shows through the logo's shape.
        <span className="gaia-brand-logo" data-correction="mask">
          {image}
          <span className="gaia-brand-mask" aria-hidden="true" style={logoTheme(mask, url)} />
        </span>
      ) : correction === "plate" && url === logo?.url ? (
        // The plate is white, with a contour and a shadow: the same under every couleur primaire (styles.css).
        <span className="gaia-brand-logo" data-correction="plate">
          {image}
        </span>
      ) : image)}
      <span className={url && !withName ? "gaia-brand-name gaia-visually-hidden" : "gaia-brand-name"}>{name}</span>
    </Frame>
  );
}

const ScreenBrand = createContext<GaiaBrandProps | null>(null);

/** GaiaScreen tells what it holds the brand of its espace; a screen without one, or the console, tells nothing. */
export function ScreenBrandProvider({ brand, children }: { brand: GaiaBrandProps | null; children: ReactNode }) {
  return <ScreenBrand.Provider value={brand}>{children}</ScreenBrand.Provider>;
}

/**
 * The brand of the screen (GaiaScreen), shown a second time where its page asks for it: at the head of the
 * drawer of a phone, which covers the one above the page. The same logo and name, drawn the same; not a second
 * banner. Nothing on a screen without the brand of an espace.
 */
export function GaiaScreenBrand() {
  const brand = useContext(ScreenBrand);
  return brand ? <GaiaBrand {...brand} banner={false} /> : null;
}
