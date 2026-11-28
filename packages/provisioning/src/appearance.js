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
