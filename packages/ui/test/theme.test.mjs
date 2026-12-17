import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brandingTheme } from '../src/theme.ts';

// What the screens receive for a couleur primaire: the test reads the theme as CSS will, and measures it with
// the definitions of HSL and of WCAG contrast, written here on their own.
const channels = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

function hsl(hex) {
  const [red, green, blue] = channels(hex).map((channel) => channel / 255);
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const lightness = (high + low) / 2;
  if (high === low) return { hue: 0, saturation: 0, lightness };
  const spread = high - low;
  const saturation = spread / (1 - Math.abs(2 * lightness - 1));
  const sixth = high === red ? ((green - blue) / spread + 6) % 6 : high === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return { hue: sixth * 60, saturation, lightness };
}

const paintedPrimary = (primary) => brandingTheme(primary)['--gaia-accent'];
const textOnPrimary = (primary) => brandingTheme(primary)['--gaia-accent-text'];
// One step of an 8-bit channel moves the lightness by half of 1/255: the room of two such steps.
const lightnessStep = 1 / 255;

test('a grey couleur primaire is painted at the lightness of #404040, under a white text', () => {
  assert.equal(paintedPrimary('#8A8A8A'), '#404040');
  assert.equal(textOnPrimary('#8A8A8A'), '#fff');
});

test('just under 16 % of saturation a couleur primaire counts as grey, and at 16 % it does not', () => {
  // #906969 has 39/249 of saturation (15,7 %) ; one step redder, #916969 has 40/250 : exactly 16 %.
  const painted = paintedPrimary('#906969');
  assert.ok(Math.abs(hsl(painted).lightness - hsl('#404040').lightness) <= lightnessStep, `${painted} is not at the lightness of #404040`);
  assert.ok(Math.abs(hsl(painted).saturation - hsl('#906969').saturation) < 0.01, `${painted} lost its saturation`);
  assert.equal(hsl(painted).hue, hsl('#906969').hue);
  assert.equal(textOnPrimary('#906969'), '#fff');

  assert.equal(paintedPrimary('#916969'), '#916969');
});

test('a grey couleur primaire already darker than #404040 stays as it is', () => {
  for (const dark of ['#111111', '#333333', '#2f3236']) assert.equal(paintedPrimary(dark), dark);
});

// WCAG contrast of a colour with white.
function contrastWithWhite(hex) {
  const [red, green, blue] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05);
}

test('a pale couleur primaire is darkened just to 1,30:1 with white, at the same hue and the same saturation', () => {
  const pale = '#F3E9C4';
  assert.ok(contrastWithWhite(pale) < 1.3, 'the example is not pale');
  const painted = paintedPrimary(pale);
  const contrast = contrastWithWhite(painted);
  assert.ok(contrast >= 1.3, `${painted} makes ${contrast.toFixed(3)}:1 with white`);
  assert.ok(contrast < 1.31, `${painted} is darker than the rule asks: ${contrast.toFixed(3)}:1`);
  assert.ok(Math.abs(hsl(painted).hue - hsl(pale).hue) < 1, `${painted} changed hue`);
  assert.ok(Math.abs(hsl(painted).saturation - hsl(pale).saturation) < 0.01, `${painted} changed saturation`);
  assert.ok(hsl(painted).lightness < hsl(pale).lightness);
});

test('a couleur primaire that white already sets off stays as it is, even a light one', () => {
  // Gaia navy, a red, and the yellow of the apparence « Jaune », at 1,58:1.
  for (const primary of ['#263E6C', '#D0453B', '#F2C94C']) assert.equal(paintedPrimary(primary), primary);
});

// The nuances de marque the screens receive, and the blue-grey each one is under the Gaia navy.
const nuances = {
  '--gaia-sidebar-top': '#eef2f6',
  '--gaia-sidebar-bottom': '#f7f9fb',
  '--gaia-user-bubble': '#dde4ec',
  '--gaia-field-border': '#757d89',
  '--gaia-accent-soft': '#e5e8ed',
  // The hovers of the secondary button and of a link of the sidebar (DESIGN.md, survol-secondaire, survol-barre).
  '--gaia-secondary-hover': '#dde4ec',
  '--gaia-sidebar-hover': '#d0d8e1',
};
const hueDistance = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

// Under the mouse the primary button takes its colour mixed at 15 % toward the colour of its text (DESIGN.md,
// survol-principal): values of the ticket, drawn for the Gaia navy under a white text and for « Jaune » under a
// black one.
test('the hovered primary button is #475B82 under the Gaia navy and #CEAB41 under « Jaune »', () => {
  assert.equal(brandingTheme('#263E6C')['--gaia-primary-hover'], '#475b82');
  assert.equal(brandingTheme('#F2C94C')['--gaia-primary-hover'], '#ceab41');
});

test('the nuances de marque are today’s blue-greys under the Gaia navy', () => {
  const theme = brandingTheme('#263e6c');
  for (const [property, today] of Object.entries(nuances)) assert.equal(theme[property], today, property);
});

test('under another couleur primaire the nuances de marque take its hue and keep their lightness', () => {
  const red = '#D0453B';
  const theme = brandingTheme(red);
  for (const [property, today] of Object.entries(nuances)) {
    const nuance = theme[property];
    assert.ok(Math.abs(hsl(nuance).lightness - hsl(today).lightness) <= lightnessStep, `${property}: ${nuance} is not as light as ${today}`);
    assert.ok(hueDistance(hsl(nuance).hue, hsl(red).hue) < 15, `${property}: ${nuance} is not a red`);
  }
});

test('under a couleur primaire without hue the nuances de marque are neutral greys of the same lightness', () => {
  const theme = brandingTheme('#111111');
  for (const [property, today] of Object.entries(nuances)) {
    const nuance = theme[property];
    assert.equal(hsl(nuance).saturation, 0, `${property}: ${nuance} is tinted`);
    assert.ok(Math.abs(hsl(nuance).lightness - hsl(today).lightness) <= lightnessStep, `${property}: ${nuance} is not as light as ${today}`);
  }
});

test('nothing the couleur primaire paints gets a tinted contour', () => {
  for (const primary of ['#263E6C', '#F2C94C', '#8A8A8A', '#F3E9C4']) {
    assert.equal(Object.hasOwn(brandingTheme(primary), '--gaia-primary-border'), false, primary);
  }
});
