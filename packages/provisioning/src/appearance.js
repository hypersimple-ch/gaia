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

const navy = colorParts(gaiaNavy);

export function brandShades(primary) {
  const base = colorParts(primary);
  return (navyReference) => {
    // Keep the role's lightness and its hue/chroma relationship to Gaia navy.
    // Cap chroma to the sRGB gamut; an achromatic primary produces neutral shades.
    const reference = colorParts(navyReference);
    const chroma = Math.min(reference.chroma * base.chroma / navy.chroma,
      1 - Math.abs(2 * reference.lightness - 1));
    const hue = base.hue + reference.hue - navy.hue;
    const channel = (offset) => {
      const k = ((offset + hue) % 6 + 6) % 6;
      const value = reference.lightness + chroma * (0.5 - Math.max(0, Math.min(k, 4 - k, 1)));
      return Math.round(255 * value).toString(16).padStart(2, '0');
    };
    return `#${channel(5)}${channel(3)}${channel(1)}`;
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

export function brandContrast(primary) {
  const light = luminance(srgbChannels(primary).map(linearChannel));
  const foreground = actionForeground(light);
  return { foreground, ratio: contrastRatio(light, foreground) };
}

const hoverWeight = 5;
// Primary actions sit on the white panel. Keep the darker contour at 3:1 or better.
const primaryBorderLuminanceLimit = 1.05 / 3 - 0.05;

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
    border: darkerShade(rgb, Math.min(0.85, primaryBorderLuminanceLimit / light)),
    neutralSurface: authNeutralSurface,
    modifierText: light <= modifierLuminanceLimit ? primary : darkerShade(rgb, modifierLuminanceLimit / light),
  };
}
