import assert from 'node:assert/strict';

// A dialog with a text field, of the application or of the console (#342): a text typed and not saved holds it, and
// only « Annuler » closes it; without one, it closes as any other dialog. What a field holds may be a key or the
// message of an avis: compared, never quoted in an error.

const gestures = {
  'Échap': dialog => dialog.page().keyboard.press('Escape'),
  'Clic à côté': dialog => dialog.page().mouse.click(2, 2),
  'Annuler': dialog => dialog.getByRole('button', { name: 'Annuler', exact: true }).click(),
};

// Neither Escape nor a click beside the dialog closes it, changes what its fields hold or moves the focus.
export async function keepsUnsavedText(dialog, fields, step) {
  const page = dialog.page();
  const texts = () => Promise.all(fields.map(field => field.inputValue()));
  const typed = await texts();
  const focused = await page.evaluateHandle(() => document.activeElement);
  try {
    for (const gesture of ['Échap', 'Clic à côté']) {
      await gestures[gesture](dialog);
      // Longer than the exit of a dialog.
      await page.waitForTimeout(600);
      assert.ok(await dialog.isVisible(), `${step} : ${gesture} ferme le dialogue`);
      assert.ok((await texts()).every((text, index) => text === typed[index]), `${step} : ${gesture} perd un texte`);
      assert.ok(await focused.evaluate(element => element === document.activeElement), `${step} : ${gesture} déplace le focus`);
    }
  } finally {
    await focused.dispose();
  }
}

// The dialog closes on that gesture, and the focus goes back to the command that opened it.
export async function closesOn(gesture, dialog, opener, step) {
  await gestures[gesture](dialog);
  await dialog.waitFor({ state: 'detached', timeout: 5_000 })
    .catch(() => assert.fail(`${step} : ${gesture} ne ferme pas le dialogue`));
  await dialog.page().waitForFunction(element => element === document.activeElement, await opener.elementHandle(), { timeout: 5_000 })
    .catch(() => assert.fail(`${step} : ${gesture} ne rend pas le focus à la commande`));
}

// Opens a page so that the browser keeps it as it stands when it is left: Chromium keeps no document answered
// no-store, so the header of this one is changed, here only. The function returned leaves it for `elsewhere` and comes
// back by the history, on the page restored. The console of the recette starts with `restoresPages`.
export async function openKeptPage(page, url, elsewhere) {
  await page.route(url, async route => {
    const response = await route.fetch({ headers: { ...route.request().headers(), 'accept-encoding': 'identity' } });
    await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'private, no-cache' } });
  }, { times: 1 });
  await page.goto(url);
  return async () => {
    await page.evaluate(() => {
      window.gaiaRestored = false;
      window.addEventListener('pageshow', ({ persisted }) => { window.gaiaRestored = persisted; }, { once: true });
    });
    await page.goto(elsewhere);
    // A page restored commits a navigation without another load event.
    await page.goBack({ waitUntil: 'commit' });
    await page.waitForFunction(() => window.gaiaRestored === true, undefined, { timeout: 5_000 })
      .catch(() => assert.fail(`${url} n’a pas été restaurée par l’historique`));
  };
}
