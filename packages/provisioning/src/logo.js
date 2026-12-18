// The logo of an espace (#232, #233): which files are accepted, and what Gaia does with a logo too clear for the
// light backgrounds of the application. Pure functions: the console draws the file in the browser and passes its
// pixels here; the servers read the first bytes of the file.
import { correctedPrimary, isGreyColour } from './appearance.js';

/** SVG or PNG, 1 Mo at most; no WebP. */
export const logoSizeLimit = 1024 * 1024;

/** Why a file is refused, as the console says it under the field (#232): by the browser and by the console alike. */
export const logoFormatMessage = 'Ce fichier n’est pas une image SVG ou PNG.';
export const logoSizeMessage = 'Le fichier dépasse 1 Mo.';

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// What may come before the <svg> element of an SVG file: a byte order mark, an XML declaration, comments, white
// space and the public DOCTYPE of SVG, which Illustrator writes. A DOCTYPE that declares anything (entities,
// which could make a small file grow without end) or names only a file of its own is refused.
const comments = String.raw`(?:<!--[\s\S]*?-->\s*)*`;
const quoted = String.raw`(?:"[^"]*"|'[^']*')`;
const svgPrologue = new RegExp(String.raw`^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?${comments}`
  + String.raw`(?:<!DOCTYPE\s+svg\s+PUBLIC\s+${quoted}\s+${quoted}\s*>\s*${comments})?<svg[\s>/]`);

/** The type of a logo file, read from its first bytes: 'image/png', 'image/svg+xml', or null for any other file. */
export function logoMediaType(bytes) {
  if (bytes.length >= pngSignature.length && pngSignature.every((byte, index) => bytes[index] === byte)) return 'image/png';
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, 64 * 1024));
  } catch {
    // Cut in the middle of a character, at the end of what is read: read what comes before it.
    text = new TextDecoder('utf-8').decode(bytes.subarray(0, 64 * 1024));
  }
  return svgPrologue.test(text) ? 'image/svg+xml' : null;
}

// The background where a logo shows least: the top of the connexion page (DESIGN.md, connexion-haut).
const lightestBackground = [0xe6, 0xeb, 0xf1];
// Below this contrast with that background, a logo is too clear.
const minimumContrast = 1.8;
// A logo of several colours is too clear when less than this share of its visible surface reaches the contrast.
const legibleShare = 0.25;
// A pixel is part of the visible surface from half its opacity.
const visibleAlpha = 128;
// The pixels of a logo of one colour differ by this much at most, on each 8-bit channel.
const sameColourSpread = 8;
const obsidienne = '#0F1115';

const toLinear = (channel) => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
const toChannel = (linear) => {
  const clipped = Math.min(1, Math.max(0, linear));
  return Math.round(255 * (clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055));
};
const luminance = ([red, green, blue]) => 0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue);
const lightestLuminance = luminance(lightestBackground);
const contrastOnLightest = (rgb) => {
  const [light, dark] = [luminance(rgb), lightestLuminance].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};
const channelsOf = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const hexOf = (rgb) => `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

// OKLab (Björn Ottosson), from 8-bit sRGB and back to linear sRGB.
function oklch(rgb) {
  const [red, green, blue] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, chroma: Math.hypot(a, b), hue: Math.atan2(b, a) };
}

function linearOf({ lightness, chroma, hue }) {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

// The strongest chroma sRGB can show at this lightness and hue.
function maximumChroma(lightness, hue) {
  let inside = 0;
  let outside = 0.5;
  for (let step = 0; step < 40; step += 1) {
    const middle = (inside + outside) / 2;
    if (linearOf({ lightness, chroma: middle, hue }).every((value) => value >= -1e-9 && value <= 1 + 1e-9)) inside = middle;
    else outside = middle;
  }
  return inside;
}

// A colour too clear, darkened just enough to reach the contrast: in OKLCH, the same hue, the same relative chroma
// (its chroma over the strongest sRGB can show at its lightness), a lower lightness. Measured on the 8-bit colour
// the screens will paint: the colour returned is one that passed. A grey without any tint (its chroma is only the
// rounding of the conversion, far under that of one 8-bit step) stays exactly grey: its linear channels are all
// the cube of its lightness.
const noChroma = 1e-6;
function darkened(rgb) {
  const { lightness, chroma, hue } = oklch(rgb);
  const room = maximumChroma(lightness, hue);
  const relative = room > 0 && chroma > noChroma ? Math.min(1, chroma / room) : 0;
  const at = (target) => (relative === 0 ? Array(3).fill(toChannel(target ** 3))
    : linearOf({ lightness: target, chroma: relative * maximumChroma(target, hue), hue }).map(toChannel));
  let passing = 0;
  let failing = lightness;
  for (let step = 0; step < 40; step += 1) {
    const middle = (passing + failing) / 2;
    if (contrastOnLightest(at(middle)) >= minimumContrast) passing = middle;
    else failing = middle;
  }
  return hexOf(at(passing));
}

/**
 * What Gaia does with a logo, from its pixels (RGBA, not premultiplied, as a canvas gives them): nothing for a logo
 * that stands out enough on the lightest background; for one too clear of one colour, darkened just enough in that
 * colour, a grey staying grey, unless it has no hue and is lighter than that background (white or nearly: made for
 * dark backgrounds, it has no colour to keep there), then shown in the couleur primaire; set on a plate when it has
 * several colours.
 */
export function logoReading({ data }) {
  let visible = 0;
  let reaching = 0;
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  for (let at = 0; at < data.length; at += 4) {
    const alpha = data[at + 3];
    if (alpha < visibleAlpha) continue;
    visible += 1;
    const own = [data[at], data[at + 1], data[at + 2]];
    // As it is drawn on the background.
    const drawn = own.map((channel, index) => Math.round((channel * alpha + lightestBackground[index] * (255 - alpha)) / 255));
    if (contrastOnLightest(drawn) >= minimumContrast) reaching += 1;
    own.forEach((channel, index) => {
      low[index] = Math.min(low[index], channel);
      high[index] = Math.max(high[index], channel);
    });
  }
  if (!visible || reaching >= legibleShare * visible) return { correction: 'none' };
  const oneColour = high.every((channel, index) => channel - low[index] <= sameColourSpread);
  if (!oneColour) return { correction: 'plate' };
  const colour = hexOf(high.map((channel, index) => Math.round((channel + low[index]) / 2)));
  const rgb = channelsOf(colour);
  return isGreyColour(colour) && luminance(rgb) > lightestLuminance
    ? { correction: 'primary' } : { correction: 'darken', displayColor: darkened(rgb) };
}

/**
 * The colour a logo of one colour is shown in, through a CSS mask: the colour found for it when it is darkened;
 * for a white one (no hue, lighter than the lightest background), the couleur primaire as the screens paint it, or obsidienne when that colour does not
 * reach the contrast itself. Null for a logo shown as it is, or on a plate.
 */
export function logoColor({ correction, displayColor }, primary) {
  if (correction === 'darken') return displayColor;
  if (correction !== 'primary') return null;
  const painted = hexOf(channelsOf(correctedPrimary(primary)));
  return contrastOnLightest(channelsOf(painted)) >= minimumContrast ? painted : obsidienne;
}
