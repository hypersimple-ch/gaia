// Shared Playwright gesture helpers used by both application screens (screens.mjs) and console
// screens (console-screens.mjs), kept out of screens.mjs so console-screens.mjs never imports the
// application screen drivers just for gestures.

// A dialog the robot closes plays its exit and leaves the page; then the focus is back on the command that opened
// it (DESIGN.md). `opener` is that command as it shows once the dialog has left, or null when closing the dialog
// took it away (the conversation or the model it deleted).
export async function dialogLeft(page, dialog, opener) {
  await dialog.waitFor({ state: 'detached' });
  if (opener) await opener.and(page.locator(':focus')).waitFor();
}

// From here on, the page never fires the timers of a second or more it starts, so that what leaves on its own
// after a while stays while the state is inspected, as a held request keeps a state waiting: the tick of a copy,
// two seconds. Shorter timers, which a click or a transition may need, still fire, and so do those already started.
export async function holdTimers(page) {
  await page.evaluate(() => {
    const start = window.setTimeout;
    window.setTimeout = (callback, delay, ...rest) => (delay >= 1000 ? 0 : start(callback, delay, ...rest));
  });
}

// On a phone the bar is a drawer (#348) behind its button, « Navigation » in the application and « Menu » in the
// console: opened, and at rest beside the page it pushed, unless it is open already. On a laptop the bar is
// beside the page: nothing to open.
export async function openDrawer(page, button) {
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  const toggle = page.getByRole('button', { name: button, exact: true });
  if (await drawer.count() || !await toggle.isVisible()) return;
  await toggle.click();
  await drawer.waitFor();
  await page.waitForFunction(() => {
    const overlay = document.querySelector('.gaia-drawer-overlay');
    const moving = [overlay?.firstElementChild, document.querySelector('.gaia-screen')].flatMap((element) => element?.getAnimations() ?? []);
    return overlay?.hasAttribute('data-open') && moving.every((animation) => animation.playState !== 'running');
  });
}

// The sidebar folded into its rail from its button, on a laptop (#333): the rail at its width, once the bar
// has left it (under reduced motion the width changes at once, and the bar still fades). The browser alone
// keeps it folded: nothing is asked of the espace, nor of the console, whose bar folds the same way (#334).
export const folded = (shown) => async (page) => {
  await shown(page);
  await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
  await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
  await page.waitForFunction(() => {
    const bar = document.querySelector('aside[aria-label="Navigation principale"]');
    return bar.getBoundingClientRect().width === 64 && bar.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running');
  });
};
