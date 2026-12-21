export const gaiaNavy = '#263e6c';

function colorParts(hex) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  const red = (rgb >> 16) / 255;
  const green = ((rgb >> 8) & 255) / 255;
  const blue = (rgb & 255) / 255;
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const chroma = high - low;
  const hue = chroma === 0 ? 0 : high === red ? (green - blue) / chroma
    : high === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4;
  return { hue, chroma, lightness: (high + low) / 2 };
}

function hexFromParts({ hue, chroma, lightness }) {
  const channel = (offset) => {
    const k = ((offset + hue) % 6 + 6) % 6;
    const value = lightness + chroma * (0.5 - Math.max(0, Math.min(k, 4 - k, 1)));
    return Math.round(255 * value).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

const navy = colorParts(gaiaNavy);

// The share of the lightness left for chroma: none at black and at white, all of it halfway.
const chromaRoom = (lightness) => 1 - Math.abs(2 * lightness - 1);

// A nuance that white sets off at 3:1 under Gaia navy draws a boundary (the border of a field, #320): it keeps
// 3:1 on white under any primary colour.
const boundaryContrast = 3;

export function brandShades(primary) {
  const base = colorParts(primary);
  return (navyReference) => {
    // Keep the role's lightness and its hue/chroma relationship to Gaia navy.
    // Cap chroma to the sRGB gamut; an achromatic primary produces neutral shades.
    const reference = colorParts(navyReference);
    const chroma = Math.min(reference.chroma * base.chroma / navy.chroma, chromaRoom(reference.lightness));
    const shade = hexFromParts({ hue: base.hue + reference.hue - navy.hue, chroma, lightness: reference.lightness });
    // A boundary that a vivid hue would make too light (pure yellow, 2.74:1) is darkened just to 3:1, at its hue.
    const boundary = contrastWithWhite(navyReference) >= boundaryContrast;
    return boundary && contrastWithWhite(shade) < boundaryContrast ? darkenedToContrast(colorParts(shade), boundaryContrast) : shade;
  };
}

function srgbChannels(hex) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
}

function linearChannel(srgb) {
  const channel = srgb / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function actionForeground(light) {
  return light >= 0.17913 ? '#000' : '#fff';
}

function contrastRatio(light, foreground) {
  return foreground === '#000' ? (light + 0.05) / 0.05 : 1.05 / (light + 0.05);
}

// The same hue and the same HSL saturation, at another lightness.
function atLightness({ hue, chroma, lightness }, target) {
  const saturation = chroma === 0 ? 0 : chroma / chromaRoom(lightness);
  return hexFromParts({ hue, chroma: saturation * chromaRoom(target), lightness: target });
}

// Under 16 % of HSL saturation a primary colour counts as grey. Counted on the 8-bit channels, so that
// exactly 16 % stays a colour: the saturation is their spread over the room their lightness leaves.
function isGrey([red, green, blue]) {
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const room = high + low <= 255 ? high + low : 510 - high - low;
  return high === low || (high - low) * 100 < 16 * room;
}

/** Whether a #RRGGBB colour counts as grey: under 16 % of HSL saturation (a white or grey logo, a grey primary). */
export const isGreyColour = (hex) => isGrey(srgbChannels(hex));

// A grey primary colour is painted no lighter than this.
const greyLightness = colorParts('#404040').lightness;

// Whatever the primary colour paints stays visible on white: at least 1.30:1.
const palestContrast = 1.3;
const contrastWithWhite = (hex) => contrastRatio(luminance(srgbChannels(hex).map(linearChannel)), '#fff');

// The lightest shade of the colour that white sets off at `contrast`, by default the least a couleur primaire
// keeps. Measured on the 8-bit colour CSS will paint, not on the fractional lightness: the shade returned is one
// that passed.
function darkenedToContrast(parts, contrast = palestContrast) {
  let passing = 0;
  let failing = parts.lightness;
  for (let step = 0; step < 24; step += 1) {
    const middle = (passing + failing) / 2;
    if (contrastWithWhite(atLightness(parts, middle)) >= contrast) passing = middle;
    else failing = middle;
  }
  return atLightness(parts, passing);
}

/** The couleur primaire corrigée: the one colour the screens paint for a primary colour. */
export function correctedPrimary(primary) {
  const parts = colorParts(primary);
  if (isGrey(srgbChannels(primary))) return parts.lightness <= greyLightness ? primary : atLightness(parts, greyLightness);
  return contrastWithWhite(primary) < palestContrast ? darkenedToContrast(parts) : primary;
}

/**
 * Why the screens paint another colour than the primary colour written, and which (#235): too pale for white, or
 * grey, which would look disabled. Null when they paint it as written.
 */
export function primaryCorrection(primary) {
  const shown = correctedPrimary(primary);
  if (shown.toLowerCase() === primary.toLowerCase()) return null;
  return { reason: isGrey(srgbChannels(primary)) ? 'grey' : 'pale', shown: shown.toUpperCase() };
}

export function brandContrast(primary) {
  const light = luminance(srgbChannels(primary).map(linearChannel));
  const foreground = actionForeground(light);
  return { foreground, ratio: contrastRatio(light, foreground) };
}

// Under the mouse the primary button mixes its colour at 15 % toward its text (DESIGN.md, survol-principal).
const hoverWeight = 15;

function hoverFill(channels, foreground) {
  const mix = (target) => channels.map((value) =>
    Math.round((value * (100 - hoverWeight) + target * hoverWeight) / 100));
  const towardLabel = mix(foreground === '#000' ? 0 : 255);
  // Check the 8-bit sRGB channels that CSS will paint, not the fractional blend.
  const hoverLight = luminance(towardLabel.map(linearChannel));
  const fill = contrastRatio(hoverLight, foreground) >= 4.5
    ? towardLabel
    : mix(foreground === '#000' ? 255 : 0);
  return `#${fill.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function darkerShade(rgb, scale) {
  // Scale in linear light so the shade retains its hue, then round down to stay within the limit.
  return `#${rgb.map((channel) => {
    const linear = channel * scale;
    const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
    return Math.floor(srgb * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}

// Meeting AA on the neutral hover fill also covers the white card at rest.
const authNeutralSurface = '#f1f4f8';
const modifierLuminanceLimit = (luminance(srgbChannels(authNeutralSurface).map(linearChannel)) + 0.05) / 4.5 - 0.05;

export function brandActionPalette(primary) {
  const channels = srgbChannels(primary);
  const rgb = channels.map(linearChannel);
  const light = luminance(rgb);
  const foreground = actionForeground(light);
  return {
    foreground,
    hover: hoverFill(channels, foreground),
    neutralSurface: authNeutralSurface,
    modifierText: light <= modifierLuminanceLimit ? primary : darkerShade(rgb, modifierLuminanceLimit / light),
  };
}
