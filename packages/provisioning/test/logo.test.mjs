import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logoColor, logoMediaType, logoReading, logoSizeLimit } from '../src/logo.js';

// The definitions the verdict is measured with, written here on their own: WCAG contrast, and the hue of OKLCH.
const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const linear = (channel) => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [red, green, blue] = channels(hex).map(linear);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (one, other) => {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};
function hue(hex) {
  const [red, green, blue] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return (Math.atan2(b, a) * 180) / Math.PI;
}

// The background where a logo shows least, the top of the connexion page.
const lightest = '#E6EBF1';

// A logo of 10 × 10 pixels: `parts` gives its colours and how many pixels each covers, the rest transparent.
function pixels(...parts) {
  const data = new Uint8ClampedArray(10 * 10 * 4);
  let at = 0;
  for (const [colour, count, alpha = 255] of parts) {
    for (let index = 0; index < count; index += 1, at += 4) data.set([...channels(colour), alpha], at);
  }
  return { data, width: 10, height: 10 };
}

test('the file of a logo is recognised by its first bytes: PNG or SVG, nothing else', () => {
  const bytes = (text) => new TextEncoder().encode(text);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  assert.equal(logoMediaType(png), 'image/png');
  assert.equal(logoMediaType(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>')), 'image/svg+xml');
  assert.equal(logoMediaType(bytes('\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- Illustrator -->\n<svg\n viewBox="0 0 1 1"></svg>')),
    'image/svg+xml');
  // The public DOCTYPE of SVG 1.1, as Illustrator saves it; not one that declares anything.
  const doctype = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">';
  assert.equal(logoMediaType(bytes(`<?xml version="1.0"?>\n<!-- Illustrator -->\n${doctype}\n<svg viewBox="0 0 1 1"/>`)), 'image/svg+xml');
  assert.equal(logoMediaType(bytes(`${doctype.replace('>', ' [<!ENTITY a "a">]>')}<svg/>`)), null);
  // WebP, JPEG and GIF are refused, as text that is not an SVG drawing.
  assert.equal(logoMediaType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), null);
  assert.equal(logoMediaType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), null);
  assert.equal(logoMediaType(bytes('GIF89a')), null);
  assert.equal(logoMediaType(bytes('<html><svg></svg></html>')), null);
  assert.equal(logoMediaType(bytes('<svgx/>')), null);
  // A PNG signature cut short, or an empty file.
  assert.equal(logoMediaType(png.slice(0, 7)), null);
  assert.equal(logoMediaType(new Uint8Array()), null);
});

test('a logo file holds 1 Mo at most', () => {
  assert.equal(logoSizeLimit, 1024 * 1024);
});

test('a logo of one colour just under 1.8:1 on the lightest background is too clear, just above it is not', () => {
  assert.ok(contrast('#6FB8EC', lightest) < 1.8 && contrast('#6EB8EC', lightest) >= 1.8);
  assert.deepEqual(logoReading(pixels(['#6FB8EC', 60])), { correction: 'darken', displayColor: '#6EB8EC' });
  assert.deepEqual(logoReading(pixels(['#6EB8EC', 60])), { correction: 'none' });
});

test('a logo of several colours is too clear when less than a quarter of its visible surface reaches 1.8:1', () => {
  // 25 dark pixels among 100 visible ones reach the threshold: a quarter, legible.
  assert.deepEqual(logoReading(pixels(['#263E6C', 25], ['#FFFFFF', 75])), { correction: 'none' });
  // 24 among 100: a little less, set on a plate.
  assert.deepEqual(logoReading(pixels(['#263E6C', 24], ['#FFFFFF', 76])), { correction: 'plate' });
  // Transparent pixels are not part of the surface: 24 dark pixels among 96 visible ones are a quarter.
  assert.deepEqual(logoReading(pixels(['#263E6C', 24], ['#FFFFFF', 72], ['#FFFFFF', 4, 100])), { correction: 'none' });
});

test('one colour allows a small difference between pixels; two colours are just beyond it', () => {
  // A white logo whose pixels differ by 8 on a channel has one colour.
  assert.equal(logoReading(pixels(['#FFFFFF', 50], ['#F7F7F7', 50])).correction, 'primary');
  // By 9, it has two, and is set on a plate.
  assert.equal(logoReading(pixels(['#FFFFFF', 50], ['#F6F6F6', 50])).correction, 'plate');
});

test('a coloured logo too clear keeps its hue and is darkened just enough', () => {
  for (const [colour, displayColor] of [['#FBBC51', '#E5A42C'], ['#9CCDF1', '#6EB8EC']]) {
    assert.deepEqual(logoReading(pixels([colour, 100])), { correction: 'darken', displayColor });
    assert.ok(contrast(displayColor, lightest) >= 1.8, `${displayColor} atteint 1,8:1`);
    assert.ok(Math.abs(hue(displayColor) - hue(colour)) < 1, `${displayColor} garde la teinte de ${colour}`);
  }
});

test('a logo without hue lighter than the lightest background, white or nearly, takes the couleur primaire', () => {
  assert.deepEqual(logoReading(pixels(['#FFFFFF', 100])), { correction: 'primary' });
  assert.deepEqual(logoReading(pixels(['#EEEEEE', 100])), { correction: 'primary' });
  // Just lighter than #E6EBF1 takes the couleur primaire; just darker stays grey, darkened (next test).
  assert.ok(luminance('#EBEBEB') > luminance(lightest) && luminance('#EAEAEA') < luminance(lightest));
  assert.deepEqual(logoReading(pixels(['#EBEBEB', 100])), { correction: 'primary' });
  assert.equal(logoReading(pixels(['#EAEAEA', 100])).correction, 'darken');
  // Under 16 % of saturation (HSL, on the 8-bit channels) a logo has no hue: 15 % here. At 18 %, it is coloured,
  // darkened in its own hue however light it is.
  assert.deepEqual(logoReading(pixels(['#F4F0F0', 100])), { correction: 'primary' });
  assert.equal(logoReading(pixels(['#F4EFEF', 100])).correction, 'darken');
});

test('a grey logo darker than the lightest background stays grey, darkened just enough', () => {
  for (const grey of ['#C4C4C4', '#E2E2E2', '#EAEAEA']) {
    assert.deepEqual(logoReading(pixels([grey, 100])), { correction: 'darken', displayColor: '#B0B0B0' }, grey);
  }
  assert.ok(contrast('#B0B0B0', lightest) >= 1.8 && contrast('#B1B1B1', lightest) < 1.8);
  // Just under 16 % of saturation, its faint tint stays.
  const { correction, displayColor } = logoReading(pixels(['#E9E6E2', 100]));
  assert.equal(correction, 'darken');
  assert.ok(contrast(displayColor, lightest) >= 1.8, `${displayColor} atteint 1,8:1`);
  assert.ok(Math.abs(hue(displayColor) - hue('#E9E6E2')) < 5, `${displayColor} garde la teinte de #E9E6E2`);
});

test('a white logo is shown in the couleur primaire, or in obsidienne when that colour is just under 1.8:1', () => {
  assert.equal(logoColor({ correction: 'primary' }, '#6EB8EC'), '#6EB8EC');
  assert.equal(logoColor({ correction: 'primary' }, '#6FB8EC'), '#0F1115');
  // The couleur primaire as the screens paint it: a grey one is shown at the lightness of #404040.
  assert.equal(logoColor({ correction: 'primary' }, '#8A8A8A'), '#404040');
  // A darkened logo keeps the colour found for it; the others are shown as they are.
  assert.equal(logoColor({ correction: 'darken', displayColor: '#E5A42C' }, '#263E6C'), '#E5A42C');
  assert.equal(logoColor({ correction: 'plate' }, '#263E6C'), null);
  assert.equal(logoColor({ correction: 'none' }, '#263E6C'), null);
});

test('a logo with nothing visible needs no correction', () => {
  assert.deepEqual(logoReading(pixels(['#000000', 100, 0])), { correction: 'none' });
  assert.deepEqual(logoReading(pixels(['#FFFFFF', 30, 127])), { correction: 'none' });
});
