import assert from 'node:assert/strict';

// DESIGN.md: on a touch screen, an invisible zone of 44 px surrounds each button of the console, which keeps
// its look. A browser recette checks it on a phone of 390 px with a touch screen, signed in as its own page.
export const touchTarget = 44;

export async function withTouchPage(page, url, run) {
  const context = await page.context().browser().newContext({
    hasTouch: true, viewport: { width: 390, height: 844 }, storageState: await page.context().storageState(),
  });
  try {
    const touchPage = await context.newPage();
    await touchPage.goto(url);
    assert.equal(await touchPage.evaluate(() => matchMedia('(pointer: coarse)').matches), true, 'Pointeur tactile attendu');
    await run(touchPage);
  } finally {
    await context.close();
  }
}

// The height of a button, whether a touch just inside its zone, above and below, reaches it, and whether a
// touch a pixel past the zone does.
export function touchReach(button) {
  return button.evaluate((element, target) => {
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    const { top, bottom, left, width, height } = element.getBoundingClientRect();
    const zone = Math.max(0, (target - height) / 2);
    const at = (y) => element.contains(document.elementFromPoint(left + width / 2, y));
    return {
      height: Math.round(height),
      inside: [at(top - zone + 1), at(bottom + zone - 1)],
      past: [at(top - zone - 1), at(bottom + zone + 1)],
    };
  }, touchTarget);
}

// Each button keeps the height it is given, and a touch reaches it up to the edge of its zone, not past it.
export async function assertTouchZones(buttons) {
  for (const [button, height] of buttons) {
    const name = await button.getAttribute('aria-label') ?? await button.innerText();
    const { height: measured, inside, past } = await touchReach(button);
    assert.equal(measured, height, `« ${name} » : hauteur sur écran tactile`);
    assert.deepEqual(inside, [true, true], `« ${name} » : un toucher juste au-dessus ou au-dessous l’atteint`);
    assert.deepEqual(past, [false, false], `« ${name} » : un toucher au-delà de la zone de ${touchTarget} px ne l’atteint pas`);
  }
}

// With a mouse, there is no zone: a touch just outside a button misses it.
export async function assertNoTouchZone(button) {
  const { inside } = await touchReach(button);
  assert.deepEqual(inside, [false, false], 'Pas de zone de toucher avec une souris');
}
