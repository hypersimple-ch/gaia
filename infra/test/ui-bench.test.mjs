// The bench of @gaia/ui (packages/ui/test/bench): its components in their states, with the React and the CSS of
// the applications, in the Chromium of the design check. The tests read what a user meets: names, messages,
// boxes; not the structure of the DOM.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { buildBench, openBench } from '../../packages/ui/test/bench/bench.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';

let browser;
before(async () => {
  await buildBench();
  browser = await launchPreviewBrowser();
});
after(() => browser?.close());

// Each element of the page that tells assistive technologies it is invalid, as « name → message », the message
// being the text of the element its aria-errormessage points to, shown under it; « name → aucun message »
// otherwise. What assistive technologies do not reach (aria-hidden, inert) is left out. Then each element that
// points to an error message without being invalid, as « name → valide ».
const invalidFields = (page) => page.evaluate(() => {
  const textOf = (id, element) => (id === element.id ? element.getAttribute('aria-label') : document.getElementById(id)?.textContent)?.trim();
  const nameOf = (element) => {
    const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
      .map((id) => textOf(id, element)).filter(Boolean).join(' ');
    return labelledBy || element.getAttribute('aria-label') || element.labels?.[0]?.textContent.trim() || element.tagName;
  };
  const shownUnder = (message, field) => {
    const box = message.getBoundingClientRect();
    return message.checkVisibility() && box.height > 1 && box.top >= field.getBoundingClientRect().bottom - 1;
  };
  const reached = (element) => !element.closest('[aria-hidden="true"], [inert]');
  return [
    ...[...document.querySelectorAll('[aria-invalid="true"]')].filter(reached).map((field) => {
      const message = document.getElementById(field.getAttribute('aria-errormessage') ?? '');
      return `${nameOf(field)} → ${message && shownUnder(message, field) ? message.textContent.trim() : 'aucun message'}`;
    }),
    ...[...document.querySelectorAll('[aria-errormessage]:not([aria-invalid="true"])')].filter(reached)
      .map((field) => `${nameOf(field)} → valide`),
  ];
});

test('each field of @gaia/ui in error points, by aria-errormessage, to its message shown under it; a valid field to none', async (t) => {
  const page = await openBench(browser, '/champs');
  t.after(() => page.close());
  assert.deepEqual(await invalidFields(page), [
    'Adresse e-mail → Saisissez une adresse e-mail valide.',
    'Nouveau mot de passe → Au moins 12 caractères.',
    'Votre message → Écrivez votre message.',
    'Motif → Indiquez un motif.',
    'jour, Fin de l’accès → Indiquez une date.',
    'mois, Fin de l’accès → Indiquez une date.',
    'année, Fin de l’accès → Indiquez une date.',
    'Choisir un rôle Rôle → Choisissez un rôle.',
  ]);
});

test('a field that falls in error when its form is checked then points to its message', async (t) => {
  const page = await openBench(browser, '/champs');
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await page.getByText('Saisissez un nombre entier.').waitFor();
  assert.ok((await invalidFields(page)).includes('Budget → Saisissez un nombre entier.'), JSON.stringify(await invalidFields(page)));
});

test('the button that closes a notification is named « Fermer la notification »', async (t) => {
  const page = await openBench(browser, '/notification');
  t.after(() => page.close());
  const region = page.getByRole('region', { name: 'Notifications' });
  await region.getByText('Modifications enregistrées.').waitFor();
  assert.deepEqual(await region.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
    ['Fermer la notification']);
});

// The names of the buttons React Aria hides at the edges of an open dialog or popover, for screen readers on a
// phone, which have no Escape key: it names them in the browser's language, « Dismiss » in this Chromium.
const hiddenCloseName = /^(Fermer|Dismiss|Rejeter)$/;
const hiddenCloseButtons = (page) => page.getByRole('button', { name: hiddenCloseName })
  .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

test('a list of @gaia/ui in error inside a dialog points to its message', async (t) => {
  const page = await openBench(browser, '/dialogue');
  t.after(() => page.close());
  await page.getByRole('dialog', { name: 'Renommer la conversation' }).waitFor();
  assert.deepEqual(await invalidFields(page), ['Choisir un rôle Rôle → Choisissez un rôle.']);
});

test('the hidden button that closes a dialog is named « Fermer », also once a pending action is over', async (t) => {
  const page = await openBench(browser, '/dialogue');
  t.after(() => page.close());
  await page.getByRole('dialog', { name: 'Renommer la conversation' }).waitFor();
  assert.deepEqual(await hiddenCloseButtons(page), ['Fermer']);
  // While the action waits, React Aria takes the button away, and puts it back once it is over.
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.waitForFunction(() => !document.querySelector('[data-pending]'));
  await page.getByRole('button', { name: hiddenCloseName }).waitFor({ state: 'attached' });
  assert.deepEqual(await hiddenCloseButtons(page), ['Fermer']);
});

test('the hidden buttons that close a menu or a list are named « Fermer »', async (t) => {
  const page = await openBench(browser, '/menus');
  t.after(() => page.close());
  for (const [trigger, popover] of [
    [page.getByRole('button', { name: 'Actions du membre' }), page.getByRole('menu')],
    [page.getByRole('button', { name: /Rôle/ }), page.getByRole('listbox')],
    [page.getByRole('button', { name: 'Actions de la conversation' }), page.getByRole('menu')],
  ]) {
    await trigger.click();
    await popover.waitFor();
    assert.deepEqual(await hiddenCloseButtons(page), ['Fermer', 'Fermer'], await trigger.textContent());
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'detached' });
  }
  // The explanation behind ⓘ does not trap the focus: one button, after it.
  await page.getByRole('button', { name: 'À propos du rôle' }).click();
  await page.getByText('Un administrateur gère les membres.').waitFor();
  assert.deepEqual(await hiddenCloseButtons(page), ['Fermer']);
});
