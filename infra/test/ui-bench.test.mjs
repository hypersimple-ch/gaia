// The bench of @gaia/ui (packages/ui/test/bench): its components in their states, with the React and the CSS of
// the applications, in the Chromium of the design check. The tests read what a user meets: names, messages,
// boxes; not the structure of the DOM.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { buildBench, openBench } from '../../packages/ui/test/bench/bench.mjs';
import { movingProperties } from '../../scripts/check-design/motion.mjs';
import { launchPreviewBrowser } from '../../scripts/preview-browser.mjs';
import { assertNoTouchZone, assertTouchZones } from '../../scripts/recette-touch-zone.mjs';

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

// A dialog whose field holds a text that is not saved (#343, /saisie): only « Annuler » closes it.
async function openMessage(t, options) {
  const page = await openBench(browser, '/saisie', options);
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Écrire un message' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau message' });
  const field = dialog.getByRole('textbox', { name: 'Votre message' });
  await field.waitFor();
  return { page, dialog, field };
}
const focusBack = (page) => page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Écrire un message');

test('a dialog with an unsaved text stays open on Escape and on a click or a touch beside it, its text and its focus kept; « Annuler » closes it', async (t) => {
  for (const [options, press] of [
    [{}, (page) => page.mouse.click(5, 5)],
    [{ width: 390, height: 844, hasTouch: true }, (page) => page.touchscreen.tap(195, 40)],
  ]) {
    const { page, dialog, field } = await openMessage(t, options);
    await field.pressSequentially('Bonjour');
    assert.deepEqual(await hiddenCloseButtons(page), []);
    await page.waitForTimeout(600);
    await field.evaluate((element) => element.addEventListener('blur', () => { element.dataset.left = ''; }));
    await page.keyboard.press('Escape');
    await press(page);
    // Longer than the exit of a dialog.
    await page.waitForTimeout(600);
    assert.equal(await dialog.isVisible(), true);
    // The focus never left the field, even for a moment: the keyboard of a phone stays.
    assert.equal(await field.getAttribute('data-left'), null);
    await page.keyboard.type(' Léa');
    assert.equal(await field.inputValue(), 'Bonjour Léa');
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await dialog.waitFor({ state: 'detached' });
    await focusBack(page);
  }
});

test('the Escape a dialog with an unsaved text refuses goes no further: the menu open behind it stays open', async (t) => {
  const { page, dialog, field } = await openMessage(t);
  await field.pressSequentially('Bonjour');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), true);
  assert.equal(await page.getByText('Menu ouvert').count(), 1);
});

test('once its text is erased, a dialog closes on Escape and on a click beside it, and its hidden button is back', async (t) => {
  for (const close of [(page) => page.keyboard.press('Escape'), (page) => page.mouse.click(5, 5)]) {
    const { page, dialog, field } = await openMessage(t);
    await field.pressSequentially('Non');
    assert.deepEqual(await hiddenCloseButtons(page), []);
    for (let letter = 0; letter < 3; letter += 1) await page.keyboard.press('Backspace');
    await page.getByRole('button', { name: hiddenCloseName }).waitFor({ state: 'attached' });
    assert.deepEqual(await hiddenCloseButtons(page), ['Fermer']);
    await close(page);
    await dialog.waitFor({ state: 'detached' });
    await focusBack(page);
  }
});

test('Escape closes first the list open in a dialog with an unsaved text, and the dialog stays', async (t) => {
  const { page, dialog, field } = await openMessage(t);
  await field.pressSequentially('Bonjour');
  const list = dialog.getByRole('button', { name: /Rôle/ });
  await list.click();
  await page.getByRole('listbox').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('listbox').waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  assert.equal(await dialog.isVisible(), true);
  assert.equal(await field.inputValue(), 'Bonjour');
  assert.equal(await list.evaluate((element) => element === document.activeElement), true);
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

const roleExplanation = (page) => page.getByRole('note').filter({ hasText: 'Un administrateur gère les membres.' });
const holdsFocus = (locator) => locator.evaluate((element) => element === document.activeElement);

test('Escape closes the explanation behind ⓘ, opened by the focus of the keyboard or pinned by a click, and the focus stays on its button', async (t) => {
  const page = await openBench(browser, '/menus');
  t.after(() => page.close());
  const info = page.getByRole('button', { name: 'À propos du rôle' });
  await page.getByRole('button', { name: 'Actions de la conversation' }).focus();
  await page.keyboard.press('Tab');
  await roleExplanation(page).waitFor();
  await page.keyboard.press('Escape');
  await roleExplanation(page).waitFor({ state: 'detached' });
  assert.equal(await holdsFocus(info), true, 'focus après Échap, explication ouverte au clavier');
  // Pinned by a click, the pointer still on the button: it does not open again by itself.
  await info.click();
  await roleExplanation(page).waitFor();
  await page.keyboard.press('Escape');
  await roleExplanation(page).waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(await roleExplanation(page).count(), 0, 'explication rouverte sous le pointeur');
  assert.equal(await holdsFocus(info), true, 'focus après Échap, explication épinglée');
});

test('the explanation behind a ⓘ that the keyboard reaches under the bottom of the window stays open once the page has scrolled to it', async (t) => {
  const page = await openBench(browser, '/explication-bas', { width: 390, height: 700 });
  t.after(() => page.close());
  const info = page.getByRole('button', { name: 'À propos des valeurs' });
  const explanation = page.getByRole('note').filter({ hasText: 'Ces valeurs sont celles demandées à la création.' });
  // Several times: the page that scrolls closes an explanation already open, a matter of one frame.
  for (let turn = 1; turn <= 5; turn += 1) {
    await page.getByRole('link', { name: 'Haut de la page' }).focus();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    await page.keyboard.press('Tab');
    assert.equal(await holdsFocus(info), true, `focus, passage ${turn}`);
    await page.waitForFunction(() => window.scrollY > 0);
    // Longer than the frame in which the page tells that it scrolled.
    await page.waitForTimeout(300);
    assert.equal(await explanation.isVisible(), true, `explication ouverte après le défilement, passage ${turn}`);
    assert.equal(await info.getAttribute('aria-expanded'), 'true', `passage ${turn}`);
    await page.keyboard.press('Escape');
    await explanation.waitFor({ state: 'detached' });
  }
});

test('Escape closes first the explanation open behind ⓘ in a dialog: the dialog and the menu behind it stay open, and the next Escape closes the dialog', async (t) => {
  const { page, dialog } = await openMessage(t);
  const info = dialog.getByRole('button', { name: 'À propos du rôle' });
  await info.focus();
  await roleExplanation(page).waitFor();
  await page.keyboard.press('Escape');
  await roleExplanation(page).waitFor({ state: 'detached' });
  // Longer than the exit of a dialog.
  await page.waitForTimeout(600);
  assert.equal(await dialog.isVisible(), true);
  assert.equal(await page.getByText('Menu ouvert').count(), 1);
  assert.equal(await holdsFocus(info), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
});

// A colour as CSS computes it (« rgb(71, 91, 130) »), as a hex code; with its opacity when it has one.
const hex = (computed) => {
  if (!computed.startsWith('rgb')) return computed;
  const [red, green, blue, alpha] = computed.match(/[\d.]+/g).map(Number);
  const code = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  return alpha === undefined || alpha === 1 ? code : `${code} à ${alpha}`;
};

// What an element paints, once the transitions its state started are over (a spinner turns for ever: it is left
// aside).
async function paint(locator) {
  await locator.page().waitForFunction(() => document.getAnimations()
    .every((animation) => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fond: style.backgroundColor, bord: style.borderTopColor, police: style.fontSize };
  });
}

// Hue and lightness of a colour given as a hex code, by the definition of HSL.
function hueAndLightness(code) {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(code.slice(at, at + 2), 16) / 255);
  const [high, low] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  const spread = high - low;
  const sixth = !spread ? 0 : high === red ? ((green - blue) / spread + 6) % 6 : high === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return { hue: sixth * 60, lightness: (high + low) / 2 };
}

// Under the mouse: a field takes the border gris-texte and the background fond-neutre; the primary button the
// couleur primaire mixed at 15 % toward its text; the secondary button and a link of the sidebar soft shades
// of the navy, which take the hue of the couleur primaire under another apparence (DESIGN.md, survols).
test('under the mouse a field, the primary and the secondary button and a link of the sidebar take the hovers of DESIGN.md', async (t) => {
  const page = await openBench(browser, '/survols');
  t.after(() => page.close());
  const hovered = async (screen, target) => {
    const element = page.getByRole('region', { name: screen }).locator(target);
    await element.hover();
    return paint(element);
  };
  const hovers = async (screen) => ({
    champ: await hovered(screen, 'input'),
    principal: (await hovered(screen, 'button:text("Enregistrer")')).fond,
    secondaire: (await hovered(screen, 'button:text("Annuler")')).fond,
    barre: (await hovered(screen, 'a:text("Espaces")')).fond,
    lienPrincipal: (await hovered(screen, 'a:text("Nouvel espace")')).fond,
    lienSecondaire: (await hovered(screen, 'a:text("Voir le registre")')).fond,
  });

  const gaia = await hovers('Gaia par défaut');
  assert.deepEqual([hex(gaia.champ.bord), hex(gaia.champ.fond), hex(gaia.principal), hex(gaia.secondaire), hex(gaia.barre)],
    ['#5b6270', '#f1f4f8', '#475b82', '#dde4ec', '#d0d8e1']);
  // A link drawn as a button takes the hover of its button.
  assert.deepEqual([hex(gaia.lienPrincipal), hex(gaia.lienSecondaire)], ['#475b82', '#dde4ec']);

  const jaune = await hovers('Jaune');
  assert.deepEqual([hex(jaune.champ.bord), hex(jaune.champ.fond), hex(jaune.principal)], ['#5b6270', '#f1f4f8', '#ceab41']);
  const yellow = hueAndLightness('#F2C94C').hue;
  for (const [hover, navyShade] of [[jaune.secondaire, '#dde4ec'], [jaune.barre, '#d0d8e1']]) {
    const shade = hueAndLightness(hex(hover));
    assert.ok(Math.abs(shade.hue - yellow) < 15, `${hex(hover)} ne prend pas la teinte du jaune`);
    assert.ok(Math.abs(shade.lightness - hueAndLightness(navyShade).lightness) <= 1 / 255, `${hex(hover)} n’a pas la clarté de ${navyShade}`);
  }
});

// The same hover for every field of a form: text, several lines, search, date and list (DESIGN.md).
test('under the mouse every kind of field takes the border gris-texte and the background fond-neutre', async (t) => {
  const page = await openBench(browser, '/survols');
  t.after(() => page.close());
  const form = page.getByRole('form', { name: 'Champs de saisie' });
  const fields = {
    'Nom de l’espace': form.getByLabel('Nom de l’espace'),
    'Votre message': form.getByLabel('Votre message'),
    'Rechercher un espace': form.getByLabel('Rechercher un espace'),
    'Fin de l’accès': form.locator('.gaia-date-field:not([data-readonly]) .gaia-date-input'),
    'État': form.getByRole('button', { name: /État/ }),
  };
  const found = {};
  for (const [name, field] of Object.entries(fields)) {
    await field.hover();
    const { bord, fond } = await paint(field);
    found[name] = `${hex(bord)} ${hex(fond)}`;
  }
  assert.deepEqual(found, Object.fromEntries(Object.keys(fields).map((name) => [name, '#5b6270 #f1f4f8'])));

  // A field that can only be read keeps its look under the mouse, a date field as well.
  const readOnly = { 'Identifiant': form.getByLabel('Identifiant'), 'Début du cycle': form.locator('.gaia-date-field[data-readonly] .gaia-date-input') };
  for (const [name, field] of Object.entries(readOnly)) {
    await page.mouse.move(0, 0);
    const rest = await paint(field);
    await field.hover();
    assert.deepEqual(await paint(field), rest, name);
  }
});

// The size of the text typed in each field of the page: inputs, fields of several lines, and the segments of a
// date field; by the name of the field. What assistive technologies do not reach is left out (React Aria's own
// hidden input under a date field), and so is what can only be read.
const typedSizes = (page) => page.locator('input:not([type="hidden"], [readonly]), textarea, [role="spinbutton"]:not([aria-readonly="true"])').evaluateAll((fields) =>
  Object.fromEntries(fields.filter((field) => !field.closest('[aria-hidden="true"]')).map((field) => [
    field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent.trim() ?? field.closest('[role="group"]')?.getAttribute('aria-labelledby'),
    getComputedStyle(field).fontSize,
  ])));

// Under 16 px, Safari on an iPhone zooms the page at each tap in a field (DESIGN.md).
test('on a touch screen every field one types in is at 16 px, sign-in included; with a mouse a field stays at 15 px', async (t) => {
  const touch = await openBench(browser, '/survols', { hasTouch: true });
  t.after(() => touch.close());
  const touched = await typedSizes(touch);
  assert.ok(Object.keys(touched).length >= 8, JSON.stringify(touched));
  assert.deepEqual(Object.entries(touched).filter(([, size]) => size !== '16px'), []);

  const mouse = await openBench(browser, '/survols');
  t.after(() => mouse.close());
  const form = mouse.getByRole('form', { name: 'Champs de saisie' });
  const sizes = await Promise.all([form.getByLabel('Nom de l’espace'), form.getByLabel('Votre message'), mouse.getByLabel('Adresse e-mail')]
    .map((field) => field.evaluate((element) => getComputedStyle(element).fontSize)));
  assert.deepEqual(sizes, ['15px', '15px', '15px']);
});

// The button that deletes is pale red with a red text under every apparence (DESIGN.md, button-destructive): the
// couleur primaire of the espace does not reach it, at rest nor under the mouse.
test('the button that deletes has the same colours under every apparence, at rest and under the mouse', async (t) => {
  const page = await openBench(browser, '/suppression');
  t.after(() => page.close());
  const colours = {};
  for (const name of ['Gaia par défaut', 'Jaune', 'Presque noir', 'Rouge', 'Gris']) {
    const button = page.getByRole('region', { name }).getByRole('button', { name: 'Supprimer' });
    const look = async () => button.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color, style.borderTopColor];
    });
    await page.mouse.move(0, 0);
    const rest = (await look()).map(hex);
    await button.hover();
    await paint(button);
    colours[name] = { rest, hovered: (await look()).map(hex) };
  }
  for (const [name, { rest }] of Object.entries(colours)) assert.deepEqual(rest, ['#faebea', '#b9453b', '#d4574e'], name);
  const hovers = new Set(Object.values(colours).map(({ hovered }) => hovered.join(' ')));
  assert.equal(hovers.size, 1, JSON.stringify(colours));
});

test('a dialog of deletion opens with the focus on « Annuler »', async (t) => {
  const page = await openBench(browser, '/suppression');
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Supprimer la conversation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation\u00a0?' });
  await dialog.waitFor();
  await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]'));
  assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'Annuler');
});

// An underlined action (DESIGN.md, button-tertiary) is obsidienne and underlined; under the mouse its line goes to
// 2 px and its text from Geist 500 to 650, in the room kept for it: the action keeps its width, and the word after
// it stays where it was. While it waits, it is at 65 %. A link of a table row does the same.
test('an underlined action thickens under the mouse without moving anything, and waits at 65 %', async (t) => {
  const page = await openBench(browser, '/actions');
  t.after(() => page.close());
  const actions = {
    'Réessayer': page.getByRole('button', { name: 'Réessayer' }),
    'Modifier les droits': page.getByRole('button', { name: 'Modifier les droits' }),
    'Supprimer gpt-4o': page.getByRole('button', { name: 'Supprimer gpt-4o' }),
    'Reprendre l’invitation': page.getByRole('link', { name: 'Reprendre l’invitation' }),
    'Afficher le lien': page.getByRole('region', { name: 'Console' }).getByRole('button', { name: 'Afficher le lien' }),
    'Modifier': page.getByRole('region', { name: 'Connexion' }).getByRole('button', { name: 'Modifier' }),
  };
  const look = (action) => action.evaluate((element) => {
    const style = getComputedStyle(element);
    const after = element.parentElement.lastChild;
    const range = document.createRange();
    range.selectNodeContents(after);
    return {
      colour: style.color, line: style.textDecorationLine, thickness: style.textDecorationThickness, weight: style.fontWeight,
      width: element.getBoundingClientRect().width, next: element.nextSibling ? range.getBoundingClientRect().left : null,
    };
  });
  for (const [name, action] of Object.entries(actions)) {
    await page.mouse.move(0, 0);
    await paint(action);
    const rest = await look(action);
    assert.deepEqual([hex(rest.colour), rest.line, rest.weight], ['#0f1115', 'underline', '500'], name);
    await action.hover();
    await paint(action);
    const hovered = await look(action);
    assert.deepEqual([hovered.thickness, hovered.weight], ['2px', '650'], name);
    assert.equal(hovered.width, rest.width, `${name} : largeur`);
    assert.equal(hovered.next, rest.next, `${name} : le mot qui suit a bougé`);
  }
  const waiting = page.getByRole('button', { name: /^(Renvoyer|Envoi…)$/ });
  assert.equal(await waiting.evaluate((element) => getComputedStyle(element).opacity), '0.65');

  // An action that waits for its table stays at 65 % and does not thicken under the mouse.
  const disabled = page.getByRole('button', { name: 'Renvoyer l’invitation' });
  await disabled.hover();
  await paint(disabled);
  const held = await look(disabled);
  assert.equal(held.weight, '500');
  assert.equal(await disabled.evaluate((element) => getComputedStyle(element).opacity), '0.65');
});

// /eteints: controls that are off, each of another kind, and an action that waits (#373). How faded one shows:
// its own opacity and that of what holds it.
test('a checkbox, the swatch of a colour, a field and a command of the rail that are off are all faded to 50 %; an action that waits stays at 65 %', async (t) => {
  const page = await openBench(browser, '/eteints');
  t.after(() => page.close());
  const faded = (locator) => locator.evaluate((element) => {
    let opacity = 1;
    for (let node = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  });
  // What is off, and what is drawn of it: the control itself, or the box and the swatch drawn around one that
  // is not seen.
  const [checkbox, palette] = [page.getByRole('checkbox', { name: 'Designer' }), page.getByLabel('Choisir la couleur dans la palette')];
  const [code, field, command] = [page.getByRole('textbox', { name: 'Couleur primaire' }), page.getByRole('textbox', { name: 'Nom de l’espace' }), page.getByRole('button', { name: 'Nouvelle conversation' })];
  const off = [
    ['la case « Designer »', checkbox, page.locator('label').filter({ has: checkbox }).locator('[aria-hidden="true"]').first()],
    ['la pastille de la couleur', palette, page.locator('label').filter({ has: palette })],
    ['le code de la couleur', code, code], ['le champ « Nom de l’espace »', field, field],
    ['la commande « Nouvelle conversation » de la bande', command, command],
  ];
  for (const [name, control, drawn] of off) {
    assert.equal(await control.isDisabled(), true, name);
    assert.equal(await faded(drawn), 0.5, name);
  }
  assert.equal(await faded(page.getByRole('button', { name: 'Enregistrement…' })), 0.65);
});

// The help of a checkbox follows its label 4 px under it (DESIGN.md, ligne-de-liste), its text lined up on the
// label's, after the box.
test('the help of a checkbox follows its label 4 px under it, lined up on its text', async (t) => {
  const page = await openBench(browser, '/case');
  t.after(() => page.close());
  const checkbox = page.getByRole('checkbox', { name: 'Designer' });
  assert.equal(await checkbox.getAttribute('aria-describedby') !== null, true);
  const { gap, offset } = await page.evaluate(() => {
    const label = document.querySelector('input[type="checkbox"]').closest('label');
    const help = document.getElementById(document.querySelector('input[type="checkbox"]').getAttribute('aria-describedby'));
    const textStart = (element) => {
      const text = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect().left;
    };
    return { gap: help.getBoundingClientRect().top - label.getBoundingClientRect().bottom, offset: textStart(help) - textStart(label) };
  });
  assert.equal(gap, 4);
  assert.ok(Math.abs(offset) < 0.5, `l’aide commence ${offset} px à côté du libellé`);
  // Its label still offers a target 32 px high: a press 16 px above or under its middle lands on it.
  const reached = await checkbox.evaluate((input) => {
    const label = input.labels[0];
    const box = label.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    return [middle - 15.5, middle + 15.5].map((y) => label.contains(document.elementFromPoint(box.left + box.width / 2, y)));
  });
  assert.deepEqual(reached, [true, true]);

  // The description a page gives a checkbox stays, beside its help.
  const described = await page.getByRole('checkbox', { name: 'Administrateur' }).evaluate((input) =>
    (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent));
  assert.deepEqual(described.sort(), ['Gère les membres et les crédits.', 'Les droits valent dès la prochaine page.']);
});

// Each button and each field of the page, by its name, with the contours that draw it: the sides of a border and
// the outlines that paint (a style, a width, a colour that is not transparent), its own and those of what it
// contains; for a field, also those of the boxes just around it, no taller than half again the field, as a field
// with an action beside it is drawn. A checkbox or a switch, its input hidden, is drawn by its label.
const contours = (page) => page.evaluate(() => {
  const roles = 'button, input:not([type="hidden"]), textarea, [role="button"], [role="combobox"], [role="group"]:has(> [role="spinbutton"])';
  const reached = (element) => element.checkVisibility() && !element.closest('[aria-hidden="true"], [inert]');
  const painted = (style) => [
    ...['Top', 'Right', 'Bottom', 'Left'].filter((side) => style[`border${side}Style`] !== 'none' && Number.parseFloat(style[`border${side}Width`]) > 0
      && style[`border${side}Color`] !== 'rgba(0, 0, 0, 0)').map((side) => `bord ${style[`border${side}Color`]}`),
    ...(style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 && style.outlineColor !== 'rgba(0, 0, 0, 0)' ? [`contour ${style.outlineColor}`] : []),
  ];
  const found = {};
  for (const control of document.querySelectorAll(roles)) {
    if (!reached(control) && !['checkbox', 'switch'].includes(control.type ?? '')) continue;
    if (control.closest('[aria-hidden="true"]') && !control.closest('label')) continue;
    const subject = control.matches('input[type="checkbox"]') ? control.closest('label') : control;
    if (!subject || !reached(subject)) continue;
    const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
    const name = subject.getAttribute('aria-label') ?? (labelledBy || control.labels?.[0]?.textContent.trim() || subject.textContent.trim());
    const boxes = [subject, ...subject.querySelectorAll('*')];
    if (subject.matches('input, textarea, [role="group"]')) {
      const { height } = subject.getBoundingClientRect();
      for (let node = subject.parentElement; node !== document.body && node.getBoundingClientRect().height <= height * 1.5; node = node.parentElement) boxes.push(node);
    }
    const place = subject.closest('section[aria-label]')?.getAttribute('aria-label');
    found[`${place ? `${place} : ` : ''}${subject.tagName.toLowerCase()} ${name}`] = boxes.flatMap((box) => painted(getComputedStyle(box)));
  }
  return found;
});

// In forced colours a border or an outline is all that still draws a control (DESIGN.md): each button and each
// field has one, the locked address of an invitation and the one of the sign-in card included. Out of that
// mode, nothing changes: the controls drawn without a contour still have none.
test('in forced colours each button and each field has a contour, and out of that mode the ones without keep none', async (t) => {
  const page = await openBench(browser, '/controles');
  t.after(() => page.close());
  const ordinary = await contours(page);
  const withoutContour = Object.keys(ordinary).filter((name) => ordinary[name].length === 0);
  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await contours(page);
  assert.ok(Object.keys(forced).length >= 20, Object.keys(forced).join(', '));
  assert.deepEqual(Object.keys(forced).filter((name) => forced[name].length === 0), []);
  for (const name of ['Invitation : input Adresse e-mail', 'Connexion : input Adresse e-mail', 'Connexion : button Modifier']) {
    assert.ok(Object.hasOwn(forced, name), `${name} manque à la page`);
  }
  assert.deepEqual(withoutContour.sort(), [
    'button Réessayer', 'button Modifier les droits', 'button Actualiser', 'button À propos du rôle', 'button Actions du membre',
    'button Effacer la recherche', 'button Afficher\u00a0: mot de passe', 'button Copier', 'label Connexion Google',
    'Invitation : input Adresse e-mail', 'Connexion : button Modifier',
  ].sort());
});

// The brand of each case of /marque, as a user meets it: whether a logo is drawn and the room it takes in its
// bar, whether the name is shown, on how many lines, and whether « … » cuts it.
const brands = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-cas]')].map((section) => {
  const brand = section.querySelector('.gaia-brand');
  const name = brand.querySelector('.gaia-brand-name');
  const image = brand.querySelector('img');
  const drawn = Boolean(image && image.complete && image.naturalWidth > 0 && image.getBoundingClientRect().width > 0);
  const { height } = name.getBoundingClientRect();
  const shown = height > 1;
  return [section.dataset.cas, {
    logo: drawn,
    // A logo that takes room in the bar, drawn or not: its box, or the gap beside the name.
    room: Boolean(image && image.checkVisibility()),
    name: shown ? name.textContent : null,
    lines: shown ? Math.round(height / Number.parseFloat(getComputedStyle(name).lineHeight)) : 0,
    cut: shown && name.scrollHeight > name.clientHeight + 1,
    // Read by a screen reader even when the logo stands for it.
    read: name.textContent,
  }];
})));

test('the brand shows the logo alone; the name only without a logo or when the logo fails, on two lines then « … » on a computer, one on a phone', async (t) => {
  const long = 'Fiduciaire et Gérance du Léman SA, succursale de Lausanne, de la Riviera, du Chablais vaudois et de la Broye fribourgeoise';
  const word = `Atelier des Alpes ${'W'.repeat(82)}`;
  for (const [width, lines] of [[1366, 2], [390, 1]]) {
    const page = await openBench(browser, '/marque', { width });
    t.after(() => page.close());
    await page.waitForFunction(() => !document.querySelector('[data-cas="echec"] img'));
    assert.deepEqual(await brands(page), {
      logo: { logo: true, room: true, name: null, lines: 0, cut: false, read: 'Boulangerie du Soleil' },
      echec: { logo: false, room: false, name: 'Carbone Architectes', lines: 1, cut: false, read: 'Carbone Architectes' },
      court: { logo: false, room: false, name: 'Rouge Conseil', lines: 1, cut: false, read: 'Rouge Conseil' },
      long: { logo: false, room: false, name: long, lines, cut: true, read: long },
      mot: { logo: false, room: false, name: word, lines, cut: true, read: word },
      // A logo too clear, and one shown as it is (#353): whatever Gaia does with it, the logo stands for the name.
      ...Object.fromEntries([['jaune', 'Miel du Jura'], ['blanc', 'Neige SA'], ['plaque', 'Pastel & Cie'], ['plaque-rouge', 'Pastel & Cie'],
        ['fond-clair', 'Pastel & Fils'], ['en-partie-blanc', 'Alpe'], ['en-partie-blanc-fond-clair', 'Alpe'], ['propre-fond', 'Soleil'],
        ['propre-fond-fond-clair', 'Soleil']]
        .map(([id, read]) => [id, { logo: true, room: true, name: null, lines: 0, cut: false, read }])),
    }, `à ${width} px`);
  }
});

test('a page shows the brand of its screen a second time where it asks for it: the same logo and name, in a plain box and not a second <header>; nothing on a screen without a brand', async (t) => {
  const page = await openBench(browser, '/marque-reprise', { width: 390 });
  t.after(() => page.close());
  const read = (id) => page.locator(`[data-cas="${id}"]`).evaluate((section) => [...section.querySelectorAll('.gaia-brand')].map((brand) => ({
    again: brand.closest('[data-reprise]') !== null,
    tag: brand.tagName,
    logo: brand.querySelector('img')?.getAttribute('src').slice(0, 19),
    name: brand.querySelector('.gaia-brand-name').textContent,
    withName: brand.hasAttribute('data-with-name'),
  })));
  const brand = { logo: 'data:image/svg+xml,', name: 'Boulangerie du Soleil', withName: true };
  assert.deepEqual(await read('espace'), [{ again: false, tag: 'HEADER', ...brand }, { again: true, tag: 'DIV', ...brand }]);
  assert.deepEqual(await read('sans-marque'), []);
});

test('a name with a word longer than the screen breaks it, on one line then « … », and never widens the page, even at 320 px', async (t) => {
  const page = await openBench(browser, '/marque', { width: 320 });
  t.after(() => page.close());
  assert.deepEqual(await page.evaluate(() => {
    const name = document.querySelector('[data-cas="mot"] .gaia-brand-name');
    return { scrolls: document.documentElement.scrollWidth > innerWidth, inside: name.getBoundingClientRect().right <= innerWidth };
  }), { scrolls: false, inside: true });
});

// A logo too clear for the light backgrounds (#234, #353), as the brand shows it: the file shown, through a mask
// at the colour Gaia keeps for it, on a plate, or as it is, and the colour of the mask or of the plate.
test('a logo too clear shows the logo for a light background, else its single colour through a mask, else a white plate, or the logo as it is', async (t) => {
  const page = await openBench(browser, '/marque', { width: 1366 });
  t.after(() => page.close());
  const cases = ['logo', 'jaune', 'blanc', 'plaque', 'plaque-rouge', 'fond-clair', 'en-partie-blanc', 'en-partie-blanc-fond-clair', 'propre-fond', 'propre-fond-fond-clair'];
  const shown = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => {
    const brand = document.querySelector(`[data-cas="${id}"] .gaia-brand`);
    const wrapper = brand.querySelector('.gaia-brand-logo');
    const mask = brand.querySelector('.gaia-brand-mask');
    const image = brand.querySelector('img');
    return [id, {
      correction: wrapper?.dataset.correction ?? 'none',
      colour: mask ? getComputedStyle(mask).backgroundColor : wrapper ? getComputedStyle(wrapper).backgroundColor : null,
      masked: mask ? getComputedStyle(mask).maskImage === `url("${image.src}")` : null,
      // The mask and the plate keep the room of a logo: the height of a logo.
      height: Math.round((wrapper ?? image).getBoundingClientRect().height),
      file: image.src.includes(encodeURIComponent('#3B2F0B')) ? 'pour fond clair ou lisible' : 'logo',
    }];
  })), cases);
  const asItIs = { correction: 'none', colour: null, masked: null, height: 44, file: 'logo' };
  const lightLogo = { correction: 'none', colour: null, masked: null, height: 44, file: 'pour fond clair ou lisible' };
  assert.deepEqual(shown, {
    logo: lightLogo,
    jaune: { correction: 'mask', colour: 'rgb(229, 164, 44)', masked: true, height: 44, file: 'logo' },
    // The couleur primaire, corrected as the screens paint it.
    blanc: { correction: 'mask', colour: 'rgb(208, 0, 19)', masked: true, height: 44, file: 'logo' },
    // The plate is white, whatever the couleur primaire of the espace.
    plaque: { correction: 'plate', colour: 'rgb(255, 255, 255)', masked: null, height: 44, file: 'logo' },
    'plaque-rouge': { correction: 'plate', colour: 'rgb(255, 255, 255)', masked: null, height: 44, file: 'logo' },
    'fond-clair': lightLogo,
    // A white part without a background, a logo kept on a background of its own: as they are, unless the
    // entreprise gave a logo for a light background.
    'en-partie-blanc': asItIs,
    'en-partie-blanc-fond-clair': lightLogo,
    'propre-fond': asItIs,
    'propre-fond-fond-clair': lightLogo,
  });
});

// The relief of DESIGN.md, « ligne choisie »: white, the contour gris-contour of 1 px, and one shadow, the same
// for the plate of a logo, the row in progress of a sidebar and the conversation in progress of the preview.
test('the plate of a logo and the conversation in progress of the preview stand in the relief of the row in progress of a sidebar', async (t) => {
  const page = await openBench(browser, '/marque', { width: 1366 });
  t.after(() => page.close());
  const relief = (element) => page.evaluate((target) => {
    const { backgroundColor, borderTopColor, borderTopWidth, boxShadow } = getComputedStyle(target);
    return { backgroundColor, contour: `${borderTopWidth} ${borderTopColor}`, boxShadow };
  }, element);
  const plate = await relief(await page.locator('[data-cas="plaque-rouge"] .gaia-brand-logo').elementHandle());
  // The shadow is the one of the row in progress of a rail (its test, below).
  assert.deepEqual(plate, { backgroundColor: 'rgb(255, 255, 255)', contour: '1px rgb(195, 204, 215)',
    boxShadow: 'rgba(15, 17, 21, 0.2) 0px 1px 2px 0px, rgba(15, 17, 21, 0.14) 0px 3px 8px 0px' });
  // The plate keeps the room of the logo it holds: its image is 32 px high, 6 px from the top and the bottom.
  assert.deepEqual(await page.locator('[data-cas="plaque-rouge"] .gaia-brand-logo').evaluate((wrapper) => {
    const [outer, image] = [wrapper.getBoundingClientRect(), wrapper.querySelector('img').getBoundingClientRect()];
    return { image: image.height, above: image.top - outer.top, below: outer.bottom - image.bottom, beside: image.left - outer.left };
  }), { image: 32, above: 6, below: 6, beside: 12 });

  const rows = page.locator('[data-apercu] .gaia-preview-row');
  const [open, other] = [rows.filter({ hasText: 'Synthèse du rapport annuel' }), rows.filter({ hasText: 'Traduction d’un courrier client' })];
  assert.deepEqual(await relief(await open.elementHandle()), plate);
  // The plate in the preview is the one of the screens.
  assert.deepEqual(await relief(await page.locator('[data-apercu] .gaia-preview-sidebar .gaia-brand-logo').elementHandle()), plate);
  const others = await relief(await other.elementHandle());
  assert.deepEqual({ backgroundColor: others.backgroundColor, boxShadow: others.boxShadow }, { backgroundColor: 'rgba(0, 0, 0, 0)', boxShadow: 'none' });
  // The contour changes the size of no row: their height as laid out, before the preview is reduced.
  const heights = await rows.evaluateAll((list) => list.map((row) => row.offsetHeight));
  assert.equal(new Set(heights).size, 1, `hauteurs des lignes : ${heights.join(', ')}`);
});

// What moves or changes size, as CSS writes it: a transform, a position, a size or a margin.

// Records, from now on, every animation and transition the page starts: the element (its role or class) and the
// properties it changes. `recorded(page)` gives them, as « element : properties ».
async function recordMovements(page) {
  await page.evaluate(() => {
    window.movements = [];
    const nameOf = (element) => element.className?.toString() || element.getAttribute?.('role') || element.tagName;
    const properties = (animation) => (animation instanceof CSSTransition ? [animation.transitionProperty]
      : [...new Set(animation.effect.getKeyframes().flatMap((frame) => Object.keys(frame)
        .filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key))
        .map((key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))))]);
    const record = (event) => {
      for (const animation of event.target.getAnimations?.() ?? []) {
        window.movements.push(`${nameOf(event.target)} : ${properties(animation).join(', ')}`);
      }
    };
    document.addEventListener('animationstart', record, true);
    document.addEventListener('transitionrun', record, true);
  });
}
const recorded = async (page) => [...new Set(await page.evaluate(() => window.movements))];

// Opens the dialog of deletion, confirms it and waits for the notification, while the movements are recorded.
async function deleteOnce(page) {
  await recordMovements(page);
  await page.getByRole('button', { name: 'Supprimer la conversation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation\u00a0?' });
  await dialog.waitFor();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('region', { name: 'Notifications' }).getByText('Conversation supprimée.').waitFor();
  await page.waitForTimeout(600);
}

test('a pressed button sinks to 97 % in 100 ms, ease-out', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  const button = page.getByRole('button', { name: 'Appuyer' });
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(300);
  const pressed = await button.evaluate((element) => ({ transform: getComputedStyle(element).transform, transition: getComputedStyle(element).transition }));
  await page.mouse.up();
  assert.equal(pressed.transform, 'matrix(0.97, 0, 0, 0.97, 0, 0)');
  assert.match(pressed.transition, /transform 0\.1s ease-out/);
});

// A finger laid on `locator` and held there: a list or a menu opens when the finger leaves the screen, while a
// mouse opens it as soon as its button goes down. Gives what lifts the finger.
async function layFinger(page, locator) {
  const box = await locator.boundingBox();
  const session = await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  return () => session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// The head of a list of the console (/listes): controls of 36 px, a filter of 184 px as « État », a menu « … ».
test('the button of a list or of a menu sinks under the finger, not while it is open: it keeps its size, in line with what it opens', async (t) => {
  const page = await openBench(browser, '/listes', { hasTouch: true });
  t.after(() => page.close());
  const shown = (locator) => locator.evaluate((element) => {
    const { left, right, width, height } = element.getBoundingClientRect();
    return { left, right, width, height };
  });
  for (const [button, opened, panel, size, edge] of [
    [page.getByRole('button', { name: /État/ }), page.getByRole('listbox'), page.locator('.gaia-select-popover'), { width: 184, height: 36 }, 'left'],
    [page.getByRole('button', { name: 'Plus d’actions pour Alpe' }), page.getByRole('menu'), page.locator('.gaia-dropdown'), { width: 32, height: 32 }, 'right'],
  ]) {
    const closed = await shown(button);
    assert.deepEqual({ width: closed.width, height: closed.height }, size);
    const lift = await layFinger(page, button);
    await page.waitForTimeout(300);
    assert.equal(await button.evaluate((element) => getComputedStyle(element).transform), 'matrix(0.97, 0, 0, 0.97, 0, 0)');
    await lift();
    await opened.waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await shown(button), closed);
    assert.equal((await shown(panel))[edge], closed[edge]);
    await page.keyboard.press('Escape');
    await opened.waitFor({ state: 'detached' });
  }
});

test('the button that clears a search is 32 px, as far from the end of its field as from its top and its bottom', async (t) => {
  const page = await openBench(browser, '/listes');
  t.after(() => page.close());
  const field = await page.getByRole('searchbox', { name: 'Rechercher un espace' }).boundingBox();
  const button = await page.getByRole('button', { name: 'Effacer la recherche' }).boundingBox();
  assert.deepEqual([field.height, button.width, button.height], [36, 32, 32]);
  assert.deepEqual({ top: button.y - field.y, bottom: field.y + field.height - button.y - button.height, end: field.x + field.width - button.x - button.width },
    { top: 2, bottom: 2, end: 2 });
});

// The colours of the pixels of the page at `points` ([x, y], a pixel of the screen for a pixel of the page), read
// on a photograph of the whole page.
async function pixels(page, points) {
  const photograph = (await page.screenshot({ fullPage: true })).toString('base64');
  return page.evaluate(async ({ photograph, points }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${photograph}`;
    await image.decode();
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
    context.drawImage(image, 0, 0);
    return points.map(([x, y]) => context.getImageData(x, y, 1, 1).data.slice(0, 3).join(' '));
  }, { photograph, points });
}

test('the line between two rows of a table runs straight to both ends, in a stacked table too; the grey header and the ring of the focus keep their corners', async (t) => {
  const page = await openBench(browser, '/tableaux');
  t.after(() => page.close());
  const edges = async (locator) => {
    const box = await locator.boundingBox();
    return { left: Math.round(box.x), right: Math.round(box.x + box.width) - 1, top: Math.round(box.y), bottom: Math.round(box.y + box.height) - 1, middle: Math.round(box.x + box.width / 2) };
  };
  for (const name of ['Tableau large', 'Tableau empilé']) {
    const table = page.getByRole('grid', { name });
    // Under the first row, from 3 px above its last line of pixels to 1 px below: the same colours at both ends as in the middle.
    const row = await edges(table.getByRole('row', { name: /Alpe Conseil/ }));
    const column = (x) => [-3, -2, -1, 0, 1].map((offset) => [x, row.bottom + offset]);
    const read = await pixels(page, [...column(row.left), ...column(row.middle), ...column(row.right)]);
    const [start, middle, end] = [read.slice(0, 5), read.slice(5, 10), read.slice(10)];
    assert.equal(new Set(middle).size, 2, `${name} : pas de trait sous la ligne (${middle.join(', ')})`);
    assert.deepEqual({ start, end }, { start: middle, end: middle }, `${name} : le trait se courbe à ses bouts`);
  }
  // The grey header of the wide table: a bar with round corners, grey in its middle, the page at its very corner.
  const wide = page.getByRole('grid', { name: 'Tableau large' });
  const header = await edges(wide.getByRole('row', { name: /Entreprise/ }));
  const [corner, inside] = await pixels(page, [[header.left, header.top], [header.middle, header.top + 4]]);
  assert.notEqual(corner, inside, 'l’en-tête gris a perdu ses angles');
  // The ring of the focus round the first cell of a row, reached with the keyboard: its left side is drawn, not its very corners.
  await wide.getByRole('row', { name: /Alpe Conseil/ }).focus();
  await page.keyboard.press('ArrowRight');
  const cell = wide.getByRole('rowheader', { name: 'Alpe Conseil' });
  assert.equal(await cell.evaluate((element) => element === document.activeElement), true);
  const ringed = await edges(cell);
  const [side, top, bottom, within] = await pixels(page, [
    [ringed.left, Math.round((ringed.top + ringed.bottom) / 2)], [ringed.left, ringed.top], [ringed.left, ringed.bottom], [ringed.left + 20, ringed.top + 6]]);
  assert.notEqual(side, within, 'pas d’anneau de focus autour de la cellule');
  assert.equal([top, bottom].includes(side), false, 'l’anneau de focus a perdu ses angles');
});

test('the loading ring turns once in 700 ms, linear: one ring for the whole of @gaia/ui', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  const ring = await page.locator('.gaia-spinner').evaluate((element) => {
    const style = getComputedStyle(element);
    return `${style.animationName} ${style.animationDuration} ${style.animationTimingFunction} ${style.animationIterationCount}`;
  });
  assert.equal(ring, 'gaia-spin 0.7s linear infinite');
});

test('while Gaia thinks, the small arc of its work indicator jumps and falls back in 1,2 s, the ring stays still', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  const indicator = page.locator('.gaia-work-indicator');
  const arc = await indicator.locator('.gaia-work-indicator-arc').evaluate((element) => {
    const style = getComputedStyle(element);
    return `${style.animationName} ${style.animationDuration} ${style.animationTimingFunction} ${style.animationIterationCount}`;
  });
  assert.equal(arc, 'gaia-work-indicator-reflexion 1.2s linear infinite');
  const box = await indicator.boundingBox();
  assert.deepEqual([box.width, box.height], [20, 20]);
  assert.deepEqual(await indicator.evaluate((element) => element.getAnimations({ subtree: true })
    .map((animation) => animation.effect.target.getAttribute('class'))), ['gaia-work-indicator-arc']);
});

test('a dialog enters from 96 % and leaves the same way, its veil fades, and the notification comes down from the top', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  await deleteOnce(page);
  const movements = await recorded(page);
  for (const expected of ['gaia-modal-backdrop : opacity', 'gaia-modal-container : transform', 'gaia-action-toast : opacity, transform']) {
    assert.ok(movements.some((movement) => movement.includes(expected.split(' : ')[0]) && expected.split(' : ')[1].split(', ').every((property) => movement.includes(property))),
      `${expected} manque : ${movements.join(' | ')}`);
  }
});

test('under reduced motion, nothing moves nor changes size: the dialog and the notification fade, the ring and the work indicator pale', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await deleteOnce(page);
  const button = page.getByRole('button', { name: 'Appuyer' });
  await button.hover();
  await page.mouse.down();
  await page.waitForTimeout(300);
  const pressed = await button.evaluate((element) => getComputedStyle(element).transform);
  await page.mouse.up();
  const ring = await page.locator('.gaia-spinner').evaluate((element) => element.getAnimations()
    .map((animation) => Object.keys(animation.effect.getKeyframes()[1] ?? {}).filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key))));
  const movements = await recorded(page);
  assert.deepEqual(movements.filter((movement) => movement.split(' : ')[1].split(', ').some((property) => movingProperties.test(property))), []);
  assert.ok(movements.some((movement) => movement.startsWith('gaia-modal-backdrop') && movement.endsWith('opacity')), movements.join(' | '));
  assert.ok(movements.some((movement) => movement.startsWith('gaia-action-toast') && movement.endsWith('opacity')), movements.join(' | '));
  assert.ok(['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(pressed), pressed);
  assert.deepEqual(ring, [['opacity']]);
  const indicator = await page.locator('.gaia-work-indicator').evaluate((element) => element.getAnimations({ subtree: true })
    .map((animation) => `${animation.effect.target.getAttribute('class')} : ${Object.keys(animation.effect.getKeyframes()[1] ?? {})
      .filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key)).join(', ')}`));
  assert.deepEqual(indicator, ['gaia-work-indicator : opacity'], 'under reduced motion the work indicator stays still and pales');
});

test('while a dialog leaves, it keeps what it showed and sends nothing more; then the focus is back on its command', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Supprimer la conversation' }).click();
  const dialog = page.locator('.gaia-modal');
  await dialog.waitFor();
  await page.waitForTimeout(600);
  const confirm = await page.getByRole('button', { name: 'Supprimer', exact: true }).boundingBox();
  await page.mouse.click(confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
  // Leaving: the same title and subject, and a second click on « Supprimer » or Enter does nothing.
  const leaving = await dialog.evaluate((element) => element.textContent);
  await page.mouse.click(confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
  await page.keyboard.press('Enter');
  assert.match(leaving, /Supprimer cette conversation\s\?/);
  assert.match(leaving, /Synthèse du rapport annuel/);
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await page.getByText(/^Envois : /).textContent(), 'Envois : 1');
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Supprimer la conversation');
});

test('a notification centres on the work area a screen gives with --gaia-work-area-start, and on the page without it', async (t) => {
  for (const [width, start, centre] of [[1366, null, 683], [1366, '17.5rem', 280 + (1366 - 280) / 2], [390, null, 195]]) {
    const page = await openBench(browser, '/mouvements', { width });
    t.after(() => page.close());
    if (start) await page.evaluate((value) => document.documentElement.style.setProperty('--gaia-work-area-start', value), start);
    await deleteOnce(page);
    const box = await page.locator('.gaia-action-toast').boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - centre) <= 0.5, `${width} px, ${start ?? 'sans zone'} : centre ${box.x + box.width / 2}, attendu ${centre}`);
  }
});

// With a bar of @gaia/ui on the page, the bar itself gives the start of the work area: its width, the width of
// its rail once folded, nothing where its application puts it on top of the page (under 48rem, or under 60rem
// for the console, /barre-console).
test('a notification centres on the work area right of the bar: after the bar open, after its rail once folded, on the page where the bar is on top', async (t) => {
  for (const [path, width, start] of [
    ['/barre', 1366, 280], ['/barre-repliee', 1366, 64], ['/barre', 900, 280], ['/barre-repliee', 900, 64], ['/barre', 390, 0], ['/barre-repliee', 390, 0],
    ['/barre-console', 1366, 64], ['/barre-console', 900, 0],
  ]) {
    const page = await openBench(browser, path, { width });
    t.after(() => page.close());
    await page.getByRole('button', { name: 'Action de la page' }).click();
    await page.getByRole('region', { name: 'Notifications' }).getByText('Action faite.').waitFor();
    await page.waitForTimeout(600);
    const box = await page.locator('.gaia-action-toast').boundingBox();
    const centre = start + (width - start) / 2;
    assert.ok(Math.abs(box.x + box.width / 2 - centre) <= 0.5, `${path} à ${width} px : centre ${box.x + box.width / 2}, attendu ${centre}`);
  }
  // Folded while the notification shows, the bar takes it along.
  const page = await openBench(browser, '/barre');
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Action de la page' }).click();
  await page.getByRole('region', { name: 'Notifications' }).getByText('Action faite.').waitFor();
  await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
  await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
  await page.waitForTimeout(600);
  const box = await page.locator('.gaia-action-toast').boundingBox();
  assert.ok(Math.abs(box.x + box.width / 2 - (64 + (1366 - 64) / 2)) <= 0.5, `repliée ensuite : centre ${box.x + box.width / 2}`);
});

test('a page left with a dialog on it removes the dialog at once, without its exit', async (t) => {
  const page = await openBench(browser, '/mouvements');
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Supprimer la conversation' }).click();
  await page.locator('.gaia-modal').waitFor();
  const left = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    return document.querySelectorAll('.gaia-modal, .gaia-modal-backdrop').length;
  });
  assert.equal(left, 0);
});

// The entry of what opens in a popover (#371): a menu, a list, an explanation behind ⓘ. Records, from now on,
// each animation and transition that starts on what holds one of them: what it holds, the properties it changes,
// its duration and its curve, where it stands and how clear it is at its very start, and whether the focus is
// already in it. `entries(page)` gives them once nothing moves any more, each with how far it started from the
// place where it arrived.
async function recordEntries(page) {
  await page.evaluate(() => {
    window.entries = [];
    const record = (event) => {
      const held = event.target.matches?.('[role="menu"], [role="listbox"], [role="note"]') ? event.target
        : event.target.querySelector?.('[role="menu"], [role="listbox"], [role="note"]');
      const animation = event.target.getAnimations?.().find((candidate) => (event.type === 'transitionrun'
        ? candidate.transitionProperty === event.propertyName : candidate.animationName === event.animationName));
      if (!held || !animation) return;
      const frames = animation.effect.getKeyframes();
      const now = animation.currentTime;
      animation.currentTime = 0;
      const { x, y, width, height } = event.target.getBoundingClientRect();
      const opacity = getComputedStyle(event.target).opacity;
      animation.currentTime = now;
      window.entries.push({
        element: event.target,
        what: held.getAttribute('role'),
        properties: [...new Set(frames.flatMap((frame) => Object.keys(frame)))].filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key)).sort(),
        duration: animation.effect.getComputedTiming().duration,
        curve: frames[0].easing,
        start: { x, y, width, height, opacity },
        focus: held.contains(document.activeElement),
      });
    };
    document.addEventListener('animationstart', record, true);
    document.addEventListener('transitionrun', record, true);
  });
}
const entries = async (page) => {
  await settled(page);
  return page.evaluate(() => window.entries.splice(0).map(({ element, start, ...entry }) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return {
      ...entry, from: `${start.x - x} px, ${start.y - y} px, opacité ${start.opacity}`, sameSize: start.width === width && start.height === height,
      arrived: `${getComputedStyle(element).transform}, opacité ${getComputedStyle(element).opacity}`,
    };
  }));
};
const arrival = { properties: ['opacity', 'transform'], duration: 150, curve: 'ease-out', sameSize: true, arrived: 'none, opacité 1' };
// What a popover of /menus holds, once open: the menu, the list or the explanation, and its surface around it.
const menusOfBench = (page) => [
  ['Actions du membre', page.getByRole('menu'), 'menu'], [/Rôle/, page.getByRole('listbox'), 'listbox'],
  ['Actions de la conversation', page.getByRole('menu'), 'menu'], ['À propos du rôle', roleExplanation(page), 'note'],
  ['Modèle du chat', page.getByRole('menu'), 'menu'],
];
const surfaceOf = (held) => held.evaluate((element) => {
  const { x, y, width, height } = element.closest('[data-trigger], [data-placement]').getBoundingClientRect();
  return { x, y, width, height };
});

test('a menu, a list and an explanation behind ⓘ join their command over 4 px while they fade in, in 150 ms, ease-out: they rise when they open under it, also when they had no room above it', async (t) => {
  const page = await openBench(browser, '/menus');
  const still = await openBench(browser, '/menus');
  t.after(() => Promise.all([page.close(), still.close()]));
  await still.emulateMedia({ reducedMotion: 'reduce' });
  await recordEntries(page);
  await recordEntries(still);
  const stillMenus = menusOfBench(still);
  for (const [index, [name, opened, what]] of menusOfBench(page).entries()) {
    const command = page.getByRole('button', { name });
    await command.click();
    await opened.waitFor();
    // The focus is in the menu or the list as soon as it starts; an explanation takes none.
    assert.deepEqual(await entries(page), [{ ...arrival, what, from: '0 px, 4 px, opacité 0', focus: what !== 'note' }], String(name));
    const surface = await surfaceOf(opened);
    assert.ok(surface.y > (await box(command)).y, `${name} : ouvert sous sa commande`);
    // Under reduced motion it opens at once, without a fade, where the other arrives: its place and its size of before.
    await still.getByRole('button', { name }).click();
    await stillMenus[index][1].waitFor();
    assert.deepEqual(await entries(still), [], String(name));
    assert.deepEqual(await surfaceOf(stillMenus[index][1]), surface, String(name));
    for (const shown of [page, still]) await shown.keyboard.press('Escape');
    await opened.waitFor({ state: 'detached' });
    await stillMenus[index][1].waitFor({ state: 'detached' });
  }
});

test('the menu of the account comes down to the line of the account, above which it opens, and goes left to the rail, on the right of which it opens', async (t) => {
  for (const [path, from, side] of [['/barre-console-ouverte', '0 px, -4 px, opacité 0', 'above'], ['/barre-console', '4 px, 0 px, opacité 0', 'right']]) {
    const page = await openBench(browser, path);
    t.after(() => page.close());
    await recordEntries(page);
    const command = accountLine(page);
    await command.click();
    await accountMenu(page).waitFor();
    assert.deepEqual(await entries(page), [{ ...arrival, what: 'menu', from, focus: true }], path);
    const [surface, button] = [await surfaceOf(accountMenu(page)), await box(command)];
    assert.ok(side === 'above' ? surface.y + surface.height < button.y : surface.x > button.x + button.width, `${path} : ${JSON.stringify(surface)}`);
  }
});

test('a menu, a list and an explanation behind ⓘ leave the page at once, without a movement; an entry is chosen before the menu has arrived', async (t) => {
  const page = await openBench(browser, '/menus');
  t.after(() => page.close());
  await recordEntries(page);
  for (const [name, opened] of menusOfBench(page)) {
    await page.getByRole('button', { name }).click();
    await opened.waitFor();
    // Its arrival is over and forgotten: what is read next is how it leaves.
    await entries(page);
    // Gone in the frame that follows the key: nothing keeps it in the page while it would leave.
    await page.keyboard.press('Escape');
    await frames(page);
    assert.equal(await opened.count(), 0, String(name));
    assert.deepEqual(await entries(page), [], String(name));
  }
  // Held at the very start of its entry, still clear and 4 px away, the menu already answers a press on an entry.
  // Put back at its start: the page hears of an entry a frame or two after it began, more on a busy machine.
  await page.evaluate(() => document.addEventListener('animationstart', (event) => {
    for (const animation of event.target.getAnimations()) {
      animation.pause();
      animation.currentTime = 0;
    }
  }, { capture: true, once: true }));
  await page.getByRole('button', { name: 'Actions du membre' }).click();
  const entry = page.getByRole('menuitem', { name: 'Renommer' });
  await entry.waitFor();
  assert.equal(await entry.evaluate((element) => getComputedStyle(element.closest('[data-placement]')).opacity), '0');
  await entry.click();
  await page.getByText('Dernière commande : Renommer').waitFor();
  assert.equal(await page.getByRole('menu').count(), 0);
});

test('closed while it still arrives, a menu, a list or an explanation behind ⓘ leaves the page at once all the same', async (t) => {
  const page = await openBench(browser, '/menus');
  t.after(() => page.close());
  // Its entry made twenty times longer: a key that follows the press finds it on its way, whatever the machine.
  await page.evaluate(() => document.addEventListener('animationstart', (event) => {
    for (const animation of event.target.getAnimations()) animation.playbackRate = 0.05;
  }, true));
  for (const [name, opened] of menusOfBench(page)) {
    await page.getByRole('button', { name }).click();
    await opened.waitFor();
    assert.equal(await opened.evaluate((element) => element.closest('[data-placement]').getAnimations().some((animation) => animation.playState === 'running')), true, String(name));
    await page.keyboard.press('Escape');
    await frames(page);
    assert.equal(await opened.count(), 0, String(name));
  }
});

// The bar that folds into a rail (#333, /barre and /barre-repliee): what a user meets of it. The bar is the
// landmark « Navigation principale »; its commands are the buttons and links it exposes.
const bar = (page) => page.getByRole('complementary', { name: 'Navigation principale' });
const box = async (locator) => {
  const { x, y, width, height } = await locator.boundingBox();
  return { x, y, width, height };
};
// Once what the last press started is over: the bar at its width, the rail or the bar faded in, a menu arrived
// where it opens.
const settled = (page) => page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
const focusedName = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent.trim());
// The account of the bar (#345): its line at the foot of the open bar, its initials in the rail, and their menu.
const account = 'Compte\u00a0: lea.martin@example.test';
const accountLine = (page) => bar(page).getByRole('button', { name: account });
const accountMenu = (page) => page.getByRole('menu', { name: 'Compte', exact: true });
const colourOf = (locator, property = 'color') => locator.evaluate((element, name) => getComputedStyle(element)[name], property).then(hex);

test('the button of the bar folds it into a rail of 64 px and shows it again: it says which, stays at the same height and keeps the focus', async (t) => {
  const page = await openBench(browser, '/barre');
  t.after(() => page.close());
  const fold = page.getByRole('button', { name: 'Replier la barre latérale' });
  assert.equal(await fold.getAttribute('aria-expanded'), 'true');
  assert.equal((await box(bar(page))).width, 280);
  // Open: 32 px, at the top right of the bar, 12 px from its edge, its middle 40 px from the top.
  assert.deepEqual(await box(fold), { x: 280 - 12 - 32, y: 24, width: 32, height: 32 });
  assert.equal(await page.getByRole('link', { name: 'Historique' }).count(), 1);
  assert.equal(await bar(page).getByRole('button', { name: 'Rechercher' }).count(), 0);

  await fold.focus();
  await page.keyboard.press('Enter');
  const show = page.getByRole('button', { name: 'Afficher la barre latérale' });
  await show.waitFor();
  await settled(page);
  assert.equal(await show.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByRole('button', { name: 'Replier la barre latérale' }).count(), 0);
  assert.equal(await focusedName(page), 'Afficher la barre latérale');
  assert.equal((await box(bar(page))).width, 64);
  // Folded: 40 px, in the middle of the rail, its middle still 40 px from the top.
  assert.deepEqual(await box(show), { x: 12, y: 20, width: 40, height: 40 });
  // Each command of the rail is a button of 40 px; what the open bar showed is no longer reached.
  const commands = await bar(page).getByRole('button').or(bar(page).getByRole('link')).all();
  assert.equal(commands.length, 8);
  for (const command of commands) {
    const { width, height } = await box(command);
    assert.deepEqual([width, height], [40, 40], await command.getAttribute('aria-label'));
    assert.equal((await box(command)).x, 12, await command.getAttribute('aria-label'));
  }
  assert.equal(await page.getByRole('link', { name: 'Historique' }).count(), 0);
  // The work area starts after the rail, and the application is told.
  assert.equal((await box(page.getByRole('main'))).x, 64);
  await page.getByText('État dit à l’application : repliée').waitFor();

  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Replier la barre latérale' }).waitFor();
  await settled(page);
  assert.equal(await focusedName(page), 'Replier la barre latérale');
  assert.equal((await box(bar(page))).width, 280);
  assert.equal((await box(page.getByRole('main'))).x, 280);
  await page.getByText('État dit à l’application : ouverte').waitFor();
});

test('folded, Tab goes through the button, the commands of the top, those of the bottom, then the page', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  const order = [];
  for (let stop = 0; stop < 9; stop += 1) {
    await page.keyboard.press('Tab');
    order.push(await focusedName(page));
  }
  assert.deepEqual(order, [
    'Afficher la barre latérale', 'Rechercher', 'Nouvelle conversation',
    'Espace de travail', 'Administration', 'Réglages', 'Donner votre avis', 'Compte\u00a0: lea.martin@example.test',
    'Action de la page',
  ]);
  // Enter and Space press a command; a destination is a link.
  await page.getByRole('button', { name: 'Rechercher' }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Dernière commande : Rechercher').waitFor();
  await page.getByRole('button', { name: 'Donner votre avis' }).focus();
  await page.keyboard.press('Space');
  await page.getByText('Dernière commande : Donner votre avis').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Réglages' }).getAttribute('href'), '#reglages');
  // A command does its work without showing the bar again.
  assert.equal((await box(bar(page))).width, 64);
});

// The tooltip shown, with its text and its box.
const tooltip = async (page) => {
  const shown = page.getByRole('tooltip');
  await shown.waitFor();
  return { text: await shown.textContent(), ...await box(shown) };
};

test('a command of the rail shows its label in a tooltip on its right, under the mouse and with the keyboard focus, not at a touch', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  // Under the mouse, once it has moved: the label of the bar word for word, 8 px right of the button, at its height.
  await page.mouse.move(700, 400);
  for (const [role, name, text] of [
    ['button', 'Afficher la barre latérale', 'Afficher la barre latérale'], ['button', 'Rechercher', 'Rechercher'],
    ['link', 'Administration', 'Administration'], ['button', 'Compte\u00a0: lea.martin@example.test', 'lea.martin@example.test'],
  ]) {
    const command = page.getByRole(role, { name });
    await command.hover();
    const shown = await tooltip(page);
    const target = await box(command);
    assert.equal(shown.text, text);
    assert.ok(Math.abs(shown.x - (target.x + target.width + 8)) <= 0.5, `${name} : infobulle à ${shown.x}`);
    assert.ok(Math.abs(shown.y + shown.height / 2 - (target.y + target.height / 2)) <= 0.5, `${name} : hauteur ${shown.y}`);
    await page.mouse.move(700, 400);
    await page.getByRole('tooltip').waitFor({ state: 'detached' });
  }
  // With the keyboard focus.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal((await tooltip(page)).text, 'Rechercher');

  // Open, the tooltip of the button of the bar is under it.
  const open = await openBench(browser, '/barre');
  t.after(() => open.close());
  const fold = open.getByRole('button', { name: 'Replier la barre latérale' });
  await open.mouse.move(700, 400);
  await fold.hover();
  const under = await tooltip(open);
  assert.equal(under.text, 'Replier la barre latérale');
  assert.ok(under.y >= (await box(fold)).y + 32, `infobulle à ${under.y}`);

  // At a touch, no tooltip: the command does its work.
  const touch = await openBench(browser, '/barre-repliee', { hasTouch: true });
  t.after(() => touch.close());
  await touch.getByRole('button', { name: 'Rechercher' }).tap();
  await touch.getByText('Dernière commande : Rechercher').waitFor();
  await touch.waitForTimeout(600);
  assert.equal(await touch.getByRole('tooltip').count(), 0);
});

// How long the tooltip of `command` takes to show once the mouse is on it, in milliseconds, read in the page.
// Its own tooltip, the one that describes it: the tooltip of the command the mouse has just left does not count.
async function tooltipDelay(page, command) {
  const shown = command.evaluate((button) => new Promise((resolve) => {
    let entered;
    button.addEventListener('pointerenter', () => { entered = performance.now(); }, { once: true });
    const described = () => (button.getAttribute('aria-describedby') ?? '').split(' ')
      .some((id) => document.getElementById(id)?.matches('[role="tooltip"]'));
    const observer = new MutationObserver(() => {
      if (entered === undefined || !described()) return;
      observer.disconnect();
      resolve(performance.now() - entered);
    });
    observer.observe(document.body, { attributeFilter: ['aria-describedby'], childList: true, subtree: true });
  }));
  await command.hover();
  return shown;
}

// /infobulles: two commands that write no delay, « Copier le code » of a block of code and a button made of what
// @gaia/ui gives the applications. The library alone would wait 1,5 s.
test('the tooltip of a command shows 0,3 s after the mouse is on it, wherever the command is; just after another tooltip, at once', async (t) => {
  const page = await openBench(browser, '/infobulles');
  t.after(() => page.close());
  const commands = [['Copier le code', 'Copier'], ['Refaire la réponse', 'Refaire la réponse']];
  for (const [name, text] of commands) {
    // The pointer has moved in the page first, as a hand moves a mouse; and the last tooltip is long gone.
    await page.mouse.move(700, 600);
    await page.getByRole('tooltip').waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    const delay = await tooltipDelay(page, page.getByRole('button', { name }));
    // 0,3 s, and far from the 1,5 s of the library alone, on a machine that is busy too.
    assert.ok(delay >= 250 && delay < 1_200, `${name} : infobulle après ${Math.round(delay)} ms`);
    assert.equal(await page.getByRole('tooltip').textContent(), text);
  }
  // From a command to the other while a tooltip shows: no new wait.
  const next = await tooltipDelay(page, page.getByRole('button', { name: commands[0][0] }));
  assert.ok(next < 250, `d’une commande à l’autre : ${Math.round(next)} ms`);
  assert.equal(await page.getByRole('tooltip').textContent(), commands[0][1]);
});

test('the initials open the menu of the account of the application on the right of the rail; Escape closes it and gives the focus back to them', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  const initials = accountLine(page);
  assert.equal(await initials.textContent(), 'LM');
  await initials.click();
  const menu = accountMenu(page);
  await menu.waitFor();
  assert.equal(await initials.getAttribute('aria-expanded'), 'true');
  // In its head, in grey, who is signed in; then the entries of the application, lines of menu and no button.
  for (const text of ['lea.martin@example.test', /^12\u00a0% de crédits consommés$/]) assert.equal(await colourOf(menu.getByText(text, { exact: true })), '#5b6270', String(text));
  assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), ['Réglages', 'Administration', 'Donner votre avis', 'Se déconnecter']);
  assert.equal(await page.getByRole('button', { name: 'Se déconnecter' }).count(), 0);
  // On the right of the rail, 8 px from it, as wide as a menu, and inside the page.
  await settled(page);
  const surface = await box(page.locator('.gaia-dropdown'));
  assert.deepEqual([surface.x, surface.width], [72, 280]);
  assert.ok(surface.y + surface.height <= 768 - 12, `bas du menu à ${surface.y + surface.height}`);
  assert.equal(await page.getByRole('tooltip').count(), 0);
  // Under their open menu the initials keep their size: the press that opened it is over.
  await settled(page);
  const { width, height } = await initials.evaluate((element) => element.getBoundingClientRect());
  assert.deepEqual([width, height], [40, 40]);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  // The focus comes back once the menu has left the page.
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  assert.equal((await box(bar(page))).width, 64);
  // An entry that opens something is given the initials, to which the focus is back: the bar stays folded.
  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Donner votre avis' }).click();
  await page.getByText(`Dernière commande : Donner votre avis, depuis « ${account} »`).waitFor();
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  assert.equal((await box(bar(page))).width, 64);
});

test('the page in progress is the only command of the rail in relief: white, the contour gris-contour and the shadow « ligne choisie »', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  const look = (locator) => locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return { fond: style.backgroundColor, bord: `${style.borderTopWidth} ${style.borderTopColor}`, ombre: style.boxShadow, texte: style.color };
  });
  const current = page.getByRole('link', { name: 'Administration' });
  assert.equal(await current.getAttribute('aria-current'), 'page');
  const relief = await look(current);
  assert.deepEqual([hex(relief.fond), relief.bord, hex(relief.texte)], ['#ffffff', '1px rgb(195, 204, 215)', '#0f1115']);
  assert.equal(relief.ombre, 'rgba(15, 17, 21, 0.2) 0px 1px 2px 0px, rgba(15, 17, 21, 0.14) 0px 3px 8px 0px');
  for (const [role, name] of [['button', 'Rechercher'], ['link', 'Réglages'], ['link', 'Espace de travail'], ['button', 'Donner votre avis']]) {
    const plain = await look(page.getByRole(role, { name }));
    assert.deepEqual([plain.fond, plain.ombre, hex(plain.texte)], ['rgba(0, 0, 0, 0)', 'none', '#0f1115'], name);
    assert.equal(await page.getByRole(role, { name }).getAttribute('aria-current'), null, name);
  }
  // « Nouvelle conversation »: white, circled in gris-texte, without relief.
  const fresh = await look(page.getByRole('button', { name: 'Nouvelle conversation' }));
  assert.deepEqual([hex(fresh.fond), fresh.bord, fresh.ombre], ['#ffffff', '1px rgb(91, 98, 112)', 'none']);
});

// Records, from now on, each transition the page starts: what changes (the name of a landmark or of a command,
// else its class), the property, how long and on which curve.
async function recordTransitions(page) {
  await page.evaluate(() => {
    window.transitions = [];
    document.addEventListener('transitionrun', (event) => {
      const transition = event.target.getAnimations().find((animation) => animation.transitionProperty === event.propertyName);
      const { duration, easing } = transition.effect.getTiming();
      window.transitions.push({
        element: event.target.getAttribute('aria-label') ?? event.target.className, property: event.propertyName, duration, easing,
      });
    }, true);
  });
}
const transitions = async (page) => {
  const found = await page.evaluate(() => window.transitions.splice(0));
  return { moving: found.filter(({ property }) => movingProperties.test(property)), fading: found.filter(({ property }) => property === 'opacity') };
};
const spring = 'cubic-bezier(0.29, 0.52, 0.06, 1)';

test('the bar folds in sortie and opens in entree, the work area following; the bar and the rail replace each other in a fade of 150 ms', async (t) => {
  const page = await openBench(browser, '/barre');
  t.after(() => page.close());
  await recordTransitions(page);
  await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
  // On its way: the bar narrows and the work area beside it widens at the same pace.
  await page.waitForTimeout(100);
  // Both read in the same frame: read one after the other, the bar would have moved in between.
  const { width, start } = await page.evaluate(() => ({
    width: document.querySelector('aside[aria-label="Navigation principale"]').getBoundingClientRect().width,
    start: document.querySelector('main').getBoundingClientRect().x,
  }));
  assert.ok(width > 64 && width < 280, `largeur en chemin : ${width}`);
  assert.ok(Math.abs(start - width) <= 1, `zone de travail à ${start}, barre large de ${width}`);
  await settled(page);
  const folding = await transitions(page);
  assert.ok(folding.moving.some(({ element, property }) => element === 'Navigation principale' && property === 'width'), JSON.stringify(folding.moving));
  assert.deepEqual(folding.moving.filter(({ duration, easing }) => duration !== 300 || easing !== spring), []);
  assert.equal(folding.fading.length, 2, JSON.stringify(folding.fading));
  assert.deepEqual(folding.fading.filter(({ duration }) => duration !== 150), []);

  await page.getByRole('button', { name: 'Afficher la barre latérale' }).click();
  await settled(page);
  const opening = await transitions(page);
  assert.ok(opening.moving.some(({ element, property }) => element === 'Navigation principale' && property === 'width'), JSON.stringify(opening.moving));
  assert.deepEqual(opening.moving.filter(({ duration, easing }) => duration !== 500 || easing !== spring), []);
  assert.equal(opening.fading.length, 2, JSON.stringify(opening.fading));
  assert.deepEqual(opening.fading.filter(({ duration }) => duration !== 150), []);
});

test('under reduced motion the bar changes width at once: only the fade is left, 150 ms at the folding and 200 ms at the opening', async (t) => {
  const page = await openBench(browser, '/barre');
  t.after(() => page.close());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordTransitions(page);
  await page.getByRole('button', { name: 'Replier la barre latérale' }).click();
  await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
  assert.equal((await box(bar(page))).width, 64);
  assert.equal((await box(page.getByRole('main'))).x, 64);
  await settled(page);
  const folding = await transitions(page);
  assert.deepEqual(folding.moving, []);
  assert.deepEqual(folding.fading.map(({ duration, easing }) => `${duration} ${easing}`), ['150 ease', '150 ease']);

  await page.getByRole('button', { name: 'Afficher la barre latérale' }).click();
  await page.getByRole('button', { name: 'Replier la barre latérale' }).waitFor();
  assert.equal((await box(bar(page))).width, 280);
  await settled(page);
  const opening = await transitions(page);
  assert.deepEqual(opening.moving, []);
  assert.deepEqual(opening.fading.map(({ duration, easing }) => `${duration} ${easing}`), ['200 ease', '200 ease']);
});

test('in forced colours each button of the rail has its contour, and the page in progress a contour of 2 px in the colour of the selection', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active' });
  const selection = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'Highlight';
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  const commands = await bar(page).getByRole('button').or(bar(page).getByRole('link')).all();
  assert.equal(commands.length, 8);
  for (const command of commands) {
    const name = await command.getAttribute('aria-label');
    const border = await command.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.borderTopStyle, width: style.borderTopWidth, colour: style.borderTopColor };
    });
    assert.equal(border.style, 'solid', name);
    assert.notEqual(border.colour, 'rgba(0, 0, 0, 0)', name);
    if (name === 'Administration') assert.deepEqual([border.width, border.colour], ['2px', selection], name);
    else assert.equal(border.width, '1px', name);
  }
  // Open, the button of the bar has its contour too.
  const open = await openBench(browser, '/barre');
  t.after(() => open.close());
  await open.emulateMedia({ forcedColors: 'active' });
  const fold = await open.getByRole('button', { name: 'Replier la barre latérale' }).evaluate((element) => getComputedStyle(element).borderTopWidth);
  assert.equal(fold, '1px');
});

test('at 390 px there is no rail and no button that folds, even for a browser that kept the bar folded: what the bar holds is behind the button of the drawer', async (t) => {
  for (const path of ['/barre', '/barre-repliee']) {
    const page = await openBench(browser, path, { width: 390, height: 844 });
    t.after(() => page.close());
    assert.equal(await page.getByRole('button', { name: /barre latérale/ }).count(), 0, path);
    assert.deepEqual(await bar(page).getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))), ['Navigation'], path);
    assert.equal(await page.getByRole('link', { name: 'Administration' }).count(), 0, path);
    assert.equal(await page.getByRole('link', { name: 'Historique' }).count(), 0, path);
    await page.getByRole('button', { name: 'Navigation', exact: true }).click();
    const opened = page.getByRole('dialog', { name: 'Navigation', exact: true });
    assert.ok((await box(opened.getByRole('link', { name: 'Historique' }))).width > 0, path);
    // The drawer shows the open bar, never its rail.
    assert.equal(await opened.getByRole('button', { name: 'Rechercher' }).count(), 0, path);
  }
});

test('between 48rem and 60rem the bar of the application still folds; above 60rem the bar of the console folds as the other', async (t) => {
  // At 900 px the bar of the console (/barre-console) is a drawer, even for a browser that kept it folded.
  const onTop = await openBench(browser, '/barre-console', { width: 900, height: 768 });
  t.after(() => onTop.close());
  assert.equal(await onTop.getByRole('button', { name: /barre latérale/ }).count(), 0);
  assert.equal(await bar(onTop).getByRole('link', { name: 'Espaces' }).count(), 0);
  const application = await openBench(browser, '/barre-repliee', { width: 900, height: 768 });
  t.after(() => application.close());
  await application.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor();
  assert.equal((await box(bar(application))).width, 64);
  assert.equal(await application.getByRole('button', { name: 'Navigation', exact: true }).count(), 0);

  // Above 60rem the bar of the console is folded into its rail: the button, three pages, the initials.
  const page = await openBench(browser, '/barre-console', { width: 1024, height: 768 });
  t.after(() => page.close());
  assert.equal((await box(bar(page))).width, 64);
  const commands = await bar(page).getByRole('button').or(bar(page).getByRole('link')).all();
  assert.deepEqual(await Promise.all(commands.map((command) => command.getAttribute('aria-label'))),
    ['Afficher la barre latérale', 'Espaces', 'Service IA', 'Avis', 'Compte\u00a0: lea.martin@example.test']);
  assert.equal(await page.getByRole('link', { name: 'Historique' }).count(), 0);
});

test('a command of the rail whose page is above the page shown is in relief too, and says so without naming itself the page', async (t) => {
  const page = await openBench(browser, '/barre-console');
  t.after(() => page.close());
  const look = (locator) => locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.backgroundColor, `${style.borderTopWidth} ${style.borderTopColor}`, style.boxShadow];
  });
  const above = page.getByRole('link', { name: 'Espaces' });
  assert.equal(await above.getAttribute('aria-current'), 'true');
  assert.deepEqual(await look(above), ['rgb(255, 255, 255)', '1px rgb(195, 204, 215)', 'rgba(15, 17, 21, 0.2) 0px 1px 2px 0px, rgba(15, 17, 21, 0.14) 0px 3px 8px 0px']);
  assert.equal(await page.getByRole('link', { name: 'Service IA' }).getAttribute('aria-current'), null);
});

// Where one was (#335): what of the rule lives in the bar itself. The application decides where a second
// press leads; the bar tells it each link followed, lets it keep the page, and never folds on Escape.
test('the bar tells its application each link followed by a plain press, of the rail as of the open bar, and lets it keep the page', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  const hash = () => page.evaluate(() => window.location.hash);
  // Another page: the application is told, and the browser goes on.
  await page.getByRole('link', { name: 'Réglages' }).click();
  await page.getByText('Lien suivi : #reglages').waitFor();
  assert.equal(await hash(), '#reglages');
  // The page in progress, pressed again, here from the keyboard: the application keeps the page (it leads
  // where one was).
  await page.getByRole('link', { name: 'Administration' }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Lien suivi : #administration').waitFor();
  assert.equal(await hash(), '#reglages');
  // Back on a page that is not a conversation, the focus goes on its title, without a ring; the title keeps
  // its ring for another focus.
  const title = page.getByRole('heading', { name: 'Zone de travail' });
  assert.deepEqual(await title.evaluate((heading) => [document.activeElement === heading, getComputedStyle(heading).outlineStyle]), [true, 'none']);
  await page.keyboard.press('Tab');
  assert.deepEqual(await title.evaluate((heading) => [document.activeElement === heading, heading.style.outline]), [false, '']);
  await page.getByRole('link', { name: 'Espace de travail' }).click();
  await page.getByText('Lien suivi : #espace').waitFor();
  assert.equal(await hash(), '#espace');
  // A press that opens the link elsewhere (a new tab) leaves this page where it is: nothing is told.
  await page.getByRole('link', { name: 'Réglages' }).evaluate((link) => {
    window.addEventListener('click', (event) => event.preventDefault(), { once: true });
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }));
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }));
  });
  await page.getByText('Lien suivi : #espace').waitFor();
  // A command that is not a link tells nothing.
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await page.getByText('Dernière commande : Rechercher').waitFor();
  await page.getByText('Lien suivi : #espace').waitFor();

  // Open, the bar tells the links it holds the same way.
  const open = await openBench(browser, '/barre');
  t.after(() => open.close());
  await open.getByRole('link', { name: 'Historique' }).click();
  await open.getByText('Lien suivi : #historique').waitFor();
  assert.equal(await open.evaluate(() => window.location.hash), '#historique');
});

test('a second press on the initials closes the menu of the account, and leaves the focus on them', async (t) => {
  const page = await openBench(browser, '/barre-repliee');
  t.after(() => page.close());
  const initials = accountLine(page);
  const menu = accountMenu(page);
  await initials.click();
  await menu.waitFor();
  // Where the initials are: under their open menu, the rest of the page is out of reach of anything but a press.
  const { x, y, width, height } = await initials.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Compte\u00a0: lea.martin@example.test');
  // The press that closed the menu does not open it again.
  await page.waitForTimeout(400);
  assert.equal(await menu.count(), 0);
  assert.equal(await initials.getAttribute('aria-expanded'), 'false');
  assert.equal((await box(bar(page))).width, 64);
});

test('Escape never folds the bar nor shows it again, wherever the focus is', async (t) => {
  for (const [path, width, name] of [['/barre', 280, 'Replier la barre latérale'], ['/barre-repliee', 64, 'Afficher la barre latérale']]) {
    const page = await openBench(browser, path);
    t.after(() => page.close());
    // On the button of the bar (the first Escape closes its tooltip), then in the page.
    await page.getByRole('button', { name }).focus();
    for (let press = 0; press < 3; press += 1) await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Action de la page' }).focus();
    await page.keyboard.press('Escape');
    await settled(page);
    assert.equal((await box(bar(page))).width, width, path);
    assert.equal(await page.getByRole('button', { name }).getAttribute('aria-expanded'), String(width === 280), path);
    await page.getByText('État dit à l’application : rien').waitFor();
  }
});

// « Entrée et Espace activent » (#326): a destination of the bar is a link, which a browser left alone only
// follows by Enter, Space scrolling the page. The bar makes Space a plain press, second press included (#335).
test('Space presses a link of the rail and of the open bar as a plain press does, the second press included, without scrolling the page; a field of the bar keeps its spaces', async (t) => {
  const page = await openBench(browser, '/barre-repliee', { height: 400 });
  t.after(() => page.close());
  // A page long enough to scroll.
  await page.evaluate(() => { document.body.style.minHeight = '300vh'; });
  const hash = () => page.evaluate(() => window.location.hash);
  // Another page: the application is told, and the browser goes on.
  await page.getByRole('link', { name: 'Réglages' }).focus();
  await page.keyboard.press('Space');
  await page.getByText('Lien suivi : #reglages').waitFor({ timeout: 5000 });
  assert.equal(await hash(), '#reglages');
  // The page in progress, pressed again: the application keeps the page, and puts the focus on its title.
  await page.getByRole('link', { name: 'Administration' }).focus();
  await page.keyboard.press('Space');
  await page.getByText('Lien suivi : #administration').waitFor({ timeout: 5000 });
  assert.equal(await hash(), '#reglages');
  assert.equal(await page.getByRole('heading', { name: 'Zone de travail' }).evaluate((heading) => document.activeElement === heading), true);
  // Held, the key presses once and still scrolls nothing.
  await page.getByRole('link', { name: 'Espace de travail' }).focus();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await page.getByText('Lien suivi : #espace').waitFor({ timeout: 5000 });
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  // A command that is a button is pressed as before, and tells nothing of a link.
  await page.getByRole('button', { name: 'Rechercher' }).focus();
  await page.keyboard.press('Space');
  await page.getByText('Dernière commande : Rechercher').waitFor();
  await page.getByText('Lien suivi : #espace').waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  // Out of the bar the key is the one of the browser: on the page, it scrolls.
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.scrollY > 0);

  // Open, the bar does the same for the links it holds, and leaves a field its spaces.
  const open = await openBench(browser, '/barre');
  t.after(() => open.close());
  await open.getByRole('link', { name: 'Historique' }).focus();
  await open.keyboard.press('Space');
  await open.getByText('Lien suivi : #historique').waitFor({ timeout: 5000 });
  assert.equal(await open.evaluate(() => window.location.hash), '#historique');
  const field = open.getByRole('textbox', { name: 'Champ de la barre' });
  await field.focus();
  await open.keyboard.type('deux mots');
  assert.equal(await field.inputValue(), 'deux mots');
  await open.getByText('Lien suivi : #historique').waitFor();
});

// A browser that shows a page again as it kept it (its Back button) runs no script again: the bar would show
// the state it had when the page was left, whatever was pressed on another page since.
test('shown again as the browser kept it, the bar takes the state the browser keeps now: folded or shown on another page since', async (t) => {
  const page = await openBench(browser, '/barre');
  t.after(() => page.close());
  const shownAgain = (persisted) => page.evaluate((kept) => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: kept })); }, persisted);
  await page.getByRole('button', { name: 'Replier sur une autre page' }).click();
  // A page that only loads (not kept by the browser) arrives as the server rendered it: nothing is read again.
  await shownAgain(false);
  await page.waitForTimeout(300);
  assert.equal((await box(bar(page))).width, 280);
  await shownAgain(true);
  await page.getByRole('button', { name: 'Afficher la barre latérale' }).waitFor({ timeout: 5000 });
  await settled(page);
  assert.equal((await box(bar(page))).width, 64);
  assert.equal((await box(page.getByRole('main'))).x, 64);
  // The application kept it itself: it is told nothing.
  await page.getByText('État dit à l’application : rien').waitFor();
  await page.getByRole('button', { name: 'Afficher sur une autre page' }).click();
  await shownAgain(true);
  await page.getByRole('button', { name: 'Replier la barre latérale' }).waitFor({ timeout: 5000 });
  await settled(page);
  assert.equal((await box(bar(page))).width, 280);
  // Nothing changed elsewhere: the bar stays as it is.
  await shownAgain(true);
  await page.waitForTimeout(300);
  assert.equal((await box(bar(page))).width, 280);
  await page.getByText('État dit à l’application : rien').waitFor();
});

// The line of the account and its menu (#346, /barre-console-ouverte, /barre-console and /barre-compte): at the
// foot of the open bar, the line shows who is signed in; a press opens the menu of the account above it. Folded,
// the initials of the rail open the same menu on its right.

test('the foot of the open bar is the line of the account; a press opens its menu above it, as wide as it, 8 px above the line of the foot', async (t) => {
  const page = await openBench(browser, '/barre-console-ouverte');
  t.after(() => page.close());
  const line = accountLine(page);
  // The line: the initials in their pill of 28 px, the address, the line of detail. Nothing signs out yet.
  assert.deepEqual((await line.innerText()).split('\n').map((text) => text.trim()).filter(Boolean), ['LM', 'lea.martin@example.test', 'Super administrateur']);
  assert.equal(await line.getAttribute('aria-expanded'), 'false');
  assert.equal(await line.getAttribute('aria-haspopup'), 'true');
  assert.equal(await page.getByText('Se déconnecter').count(), 0);
  const row = await box(line);
  assert.deepEqual([row.x, row.width, row.height], [20, 240, 54]);
  const initials = line.getByText('LM', { exact: true });
  assert.deepEqual([(await box(initials)).width, (await box(initials)).height], [28, 28]);
  assert.equal(await colourOf(initials, 'backgroundColor'), '#dde4ec');
  assert.equal(await colourOf(line, 'backgroundColor'), '#000000 à 0');
  assert.equal(await colourOf(line.getByText('Super administrateur')), '#5b6270');

  await line.click();
  const menu = accountMenu(page);
  await menu.waitFor();
  assert.equal(await line.getAttribute('aria-expanded'), 'true');
  // Above the line and as wide as it; the foot of the bench has its line 9 px above the line of the account.
  await settled(page);
  const surface = await box(page.locator('.gaia-dropdown'));
  assert.deepEqual([surface.x, surface.width], [row.x, row.width]);
  assert.equal(row.y - (surface.y + surface.height), 17);
  // In its head, in grey, who is signed in; then one line of menu, with its pictogram of 18 px in grey.
  for (const text of ['lea.martin@example.test', 'Super administrateur']) assert.equal(await colourOf(menu.getByText(text, { exact: true })), '#5b6270', text);
  const entries = menu.getByRole('menuitem');
  assert.deepEqual(await entries.allInnerTexts(), ['Se déconnecter']);
  assert.equal((await box(entries.first())).height, 32);
  const pictogram = entries.first().locator('svg');
  assert.deepEqual([(await box(pictogram)).width, (await box(pictogram)).height], [18, 18]);
  assert.equal(await colourOf(pictogram), '#5b6270');
  assert.equal(await pictogram.locator('use').getAttribute('href'), '/icons.svg#sortie');
  assert.equal(await menu.getByRole('button').count(), 0);
  // The line keeps the background of its hover while its menu is open, the mouse elsewhere.
  await page.mouse.move(700, 300);
  await settled(page);
  assert.equal(await colourOf(line, 'backgroundColor'), '#d0d8e1');
  // On that background its line of detail is in the colour of the text: grey would be too pale to read.
  assert.equal(await colourOf(line.getByText('Super administrateur')), '#0f1115');
  // Under the mouse an entry takes the background of a line of menu.
  await entries.first().hover();
  assert.equal(await colourOf(entries.first(), 'backgroundColor'), '#f1f4f8');

  // A press beside the menu closes it, and does nothing else.
  await page.mouse.click(700, 300);
  await menu.waitFor({ state: 'detached' });
  assert.equal(await line.getAttribute('aria-expanded'), 'false');
  await page.getByText('Dernière commande : aucune').waitFor();
  await settled(page);
  assert.equal(await colourOf(line, 'backgroundColor'), '#000000 à 0');

  // The entry does what the application gave it, and the menu closes.
  await line.click();
  await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await page.getByText('Dernière commande : Se déconnecter').waitFor();
  await menu.waitFor({ state: 'detached' });
});

test('with the keyboard, Enter or Space on the line opens the menu on its first entry; the arrows, Home and End go from an entry to another, never to its head; Escape or Tab closes it and gives the focus back to the line', async (t) => {
  const page = await openBench(browser, '/barre-compte');
  t.after(() => page.close());
  const line = accountLine(page);
  const menu = accountMenu(page);
  // The entries in their order, a line before the last; the head names their group for a screen reader.
  await line.focus();
  await page.keyboard.press('Enter');
  await menu.waitFor();
  assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), ['Réglages', 'Administration', 'Donner votre avis', 'Se déconnecter']);
  await menu.getByRole('group', { name: /^lea\.martin@example\.test\s*12\s% de crédits consommés$/ }).waitFor();
  const separator = await box(menu.getByRole('separator'));
  assert.ok(separator.y > (await box(menu.getByRole('menuitem', { name: 'Donner votre avis' }))).y, 'trait après « Donner votre avis »');
  assert.ok(separator.y < (await box(menu.getByRole('menuitem', { name: 'Se déconnecter' }))).y, 'trait avant « Se déconnecter »');
  // The focus is on the first entry, with the ring of the application inside it.
  assert.equal(await focusedName(page), 'Réglages');
  const ring = await menu.getByRole('menuitem', { name: 'Réglages' }).evaluate((entry) => {
    const { outlineStyle, outlineWidth, outlineOffset, outlineColor, backgroundColor } = getComputedStyle(entry);
    return { outlineStyle, outlineWidth, outlineOffset, outlineColor, backgroundColor };
  });
  assert.deepEqual([ring.outlineStyle, ring.outlineWidth, ring.outlineOffset], ['solid', '2px', '-2px']);
  assert.equal(hex(ring.backgroundColor), '#f1f4f8');
  const visited = [];
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'End', 'Home']) {
    await page.keyboard.press(key);
    visited.push(await focusedName(page));
  }
  assert.deepEqual(visited, ['Administration', 'Donner votre avis', 'Administration', 'Se déconnecter', 'Réglages']);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  assert.equal(await line.getAttribute('aria-expanded'), 'false');

  // Space opens it too; Tab closes it and gives the focus back to the line.
  await page.keyboard.press('Space');
  await menu.waitFor();
  assert.equal(await focusedName(page), 'Réglages');
  await page.keyboard.press('Tab');
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);

  // Enter does what the entry under the focus does: the menu closes, the focus back on the line, which the
  // application is given.
  await page.keyboard.press('Enter');
  await menu.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByText(`Dernière commande : Donner votre avis, depuis « ${account} »`).waitFor();
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
});

test('opened with the mouse, the menu of the account takes the focus itself, without a ring; a second press on the line closes it', async (t) => {
  const page = await openBench(browser, '/barre-compte');
  t.after(() => page.close());
  const line = accountLine(page);
  const menu = accountMenu(page);
  await line.click();
  await menu.waitFor();
  const focused = await page.evaluate(() => {
    const { outlineStyle, outlineWidth } = getComputedStyle(document.activeElement);
    return { role: document.activeElement.getAttribute('role'), name: document.activeElement.getAttribute('aria-label'), ring: outlineStyle !== 'none' && outlineWidth !== '0px' };
  });
  assert.deepEqual(focused, { role: 'menu', name: 'Compte', ring: false });
  assert.equal(await menu.getByRole('menuitem').evaluateAll((entries) => entries.filter((entry) => entry.matches(':focus-visible, [data-focus-visible]')).length), 0);
  // The menu stands 13 px above the line here: 8 px above the line of the foot of this bar.
  await settled(page);
  const [row, surface] = [await box(line), await box(page.locator('.gaia-dropdown'))];
  assert.deepEqual([surface.x, surface.width], [row.x, row.width]);
  assert.equal(row.y - (surface.y + surface.height), 13);
  // The hidden buttons that close it, for a screen reader on a phone, are named.
  assert.deepEqual(await hiddenCloseButtons(page), ['Fermer', 'Fermer']);
  // Where the line is: under its open menu, the rest of the page is out of reach of anything but a press.
  await page.mouse.click(row.x + row.width / 2, row.y + row.height / 2);
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  // The press that closed the menu does not open it again.
  await page.waitForTimeout(400);
  assert.equal(await menu.count(), 0);
  assert.equal(await line.getAttribute('aria-expanded'), 'false');
});

test('an entry of the menu of the account that is a link is told to the application as a link of the bar, which can keep the page', async (t) => {
  const page = await openBench(browser, '/barre-compte');
  t.after(() => page.close());
  const line = accountLine(page);
  const menu = accountMenu(page);
  // A page elsewhere: the application is told, and the browser goes there.
  await line.click();
  await menu.getByRole('menuitem', { name: 'Réglages' }).click();
  await page.getByText('Lien suivi : #reglages').waitFor();
  await page.waitForFunction(() => window.location.hash === '#reglages');
  await menu.waitFor({ state: 'detached' });
  // The page in progress: the application keeps the page; the menu closes, the focus back on the line.
  await line.focus();
  await page.keyboard.press('Enter');
  await menu.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByText('Lien suivi : #administration').waitFor();
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  assert.equal(await page.evaluate(() => window.location.hash), '#reglages');
});

test('an entry that waits keeps the menu of the account open: it says so with the ring, and no longer answers until its application says the wait is over', async (t) => {
  const page = await openBench(browser, '/barre-compte');
  t.after(() => page.close());
  const menu = accountMenu(page);
  await accountLine(page).click();
  await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  const waiting = menu.getByRole('menuitem', { name: 'Déconnexion…' });
  await waiting.waitFor();
  await page.getByText('Déconnexions demandées : 1').waitFor();
  assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), ['Réglages', 'Administration', 'Donner votre avis', 'Déconnexion…']);
  // The ring takes the place of the pictogram.
  assert.equal(await waiting.locator('svg').count(), 0);
  assert.equal(await waiting.locator('span[aria-hidden="true"]').evaluate((ring) => ring.getAnimations().length), 1);
  // A second press, a second Enter: nothing more is asked, and the menu stays.
  await waiting.click();
  await waiting.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.getByText('Déconnexions demandées : 1').waitFor();
  assert.equal(await menu.isVisible(), true);
  // The wait is over without signing out: the entry is itself again, in the menu still open, and answers.
  await page.evaluate(() => { window.dispatchEvent(new Event('banc:echec')); });
  await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await page.getByText('Déconnexions demandées : 2').waitFor();
});

test('folded, the initials of the rail open the same menu of the account on its right; Escape closes it and gives the focus back to them', async (t) => {
  const page = await openBench(browser, '/barre-console');
  t.after(() => page.close());
  const initials = accountLine(page);
  assert.equal(await initials.textContent(), 'LM');
  await initials.click();
  const menu = accountMenu(page);
  await menu.waitFor();
  assert.equal(await initials.getAttribute('aria-expanded'), 'true');
  for (const text of ['lea.martin@example.test', 'Super administrateur']) assert.equal(await colourOf(menu.getByText(text, { exact: true })), '#5b6270', text);
  assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), ['Se déconnecter']);
  assert.equal(await page.getByRole('button', { name: 'Se déconnecter' }).count(), 0);
  // On the right of the rail, 8 px from it, as wide as a menu, and inside the page.
  await settled(page);
  const surface = await box(page.locator('.gaia-dropdown'));
  assert.deepEqual([surface.x, surface.width], [72, 280]);
  assert.ok(surface.y + surface.height <= 768 - 12, `bas du menu à ${surface.y + surface.height}`);
  assert.equal(await page.getByRole('tooltip').count(), 0);
  // Under their open menu the initials keep their size: the press that opened it is over.
  await settled(page);
  const { width, height } = await initials.evaluate((element) => element.getBoundingClientRect());
  assert.deepEqual([width, height], [40, 40]);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, account);
  assert.equal((await box(bar(page))).width, 64);
  // The entry does its work from here too.
  await initials.focus();
  await page.keyboard.press('Enter');
  assert.equal(await focusedName(page), 'Se déconnecter');
  await page.keyboard.press('Enter');
  await page.getByText('Dernière commande : Se déconnecter').waitFor();
  await menu.waitFor({ state: 'detached' });
});

test('in forced colours the menu of the account and the line of the account have their contour, and the ring of the entry under the focus is in the colour of the selection', async (t) => {
  const page = await openBench(browser, '/barre-console-ouverte');
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active' });
  const system = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    const colours = ['Highlight', 'ButtonText'].map((name) => {
      probe.style.color = name;
      return getComputedStyle(probe).color;
    });
    probe.remove();
    return colours;
  });
  const line = accountLine(page);
  const contour = await line.evaluate((element) => {
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(element);
    return [outlineStyle, outlineWidth, outlineColor];
  });
  assert.deepEqual(contour, ['solid', '1px', system[1]]);
  await line.focus();
  await page.keyboard.press('Enter');
  const menu = accountMenu(page);
  await menu.waitFor();
  const surface = await page.locator('.gaia-dropdown').evaluate((element) => {
    const { borderTopStyle, borderTopWidth, borderTopColor } = getComputedStyle(element);
    return { style: borderTopStyle, width: borderTopWidth, colour: borderTopColor };
  });
  assert.deepEqual([surface.style, surface.width], ['solid', '1px']);
  assert.notEqual(surface.colour, 'rgba(0, 0, 0, 0)');
  const ring = await menu.getByRole('menuitem', { name: 'Se déconnecter' }).evaluate((entry) => {
    const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(entry);
    return [outlineStyle, outlineWidth, outlineColor];
  });
  assert.deepEqual(ring, ['solid', '2px', system[0]]);
});

// The bar as a drawer on a phone (#348, /barre-tiroir): under the width where its application puts the bar on
// top of the page, a button opens the bar as a drawer that comes from the left and pushes the page.
const drawerButton = (page) => page.getByRole('button', { name: 'Navigation', exact: true, includeHidden: true });
const drawer = (page) => page.getByRole('dialog', { name: 'Navigation', exact: true });
const pageStrip = (page) => page.getByRole('button', { name: 'Fermer la navigation' });
const workArea = (page) => page.locator('main').evaluate((main) => main.getBoundingClientRect().x);
// A menu, a dialog and the drawer give the focus back a frame or two after they have left.
const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
// Once the drawer is open and at rest: on a touch screen, React Aria holds a new window back two frames.
async function drawerShown(page) {
  await drawer(page).waitFor();
  await frames(page);
  await page.waitForFunction(() => document.querySelector('[role="dialog"][aria-label="Navigation"]').getBoundingClientRect().x === 0);
  await settled(page);
}
async function openDrawer(page) {
  await drawerButton(page).click();
  await drawerShown(page);
}
// Once the drawer has left the page, and the focus is back where it goes.
async function drawerGone(page) {
  await drawer(page).waitFor({ state: 'detached' });
  await settled(page);
  await frames(page);
}

test('at 390 px the button « Navigation » is 44 px, at the left of the band, and opens the bar as a drawer of 326 px that pushes the page: 64 px of it stay under the veil of the dialogs', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  // Closed: the button alone, no rail, no button that folds, and nothing of what the bar holds.
  const button = drawerButton(page);
  const closed = await box(button);
  assert.deepEqual([closed.width, closed.height], [44, 44]);
  assert.ok(closed.x < 16, `bouton à ${closed.x} px du bord gauche`);
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await button.textContent(), '');
  assert.equal(await page.getByRole('button', { name: /barre latérale/ }).count(), 0);
  assert.deepEqual(await bar(page).getByRole('button').or(bar(page).getByRole('link')).evaluateAll((commands) => commands.map((command) => command.getAttribute('aria-label'))), ['Navigation']);
  assert.equal(await page.getByRole('link', { name: 'Historique' }).count(), 0);
  const start = await workArea(page);

  await openDrawer(page);
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await box(drawer(page)), { x: 0, y: 0, width: 326, height: 844 });
  // The drawer has the background and the right line of the bar.
  const surface = await drawer(page).evaluate((element) => {
    const { backgroundImage, borderRightWidth, borderRightStyle } = getComputedStyle(element);
    return { gradient: backgroundImage.startsWith('linear-gradient'), line: `${borderRightWidth} ${borderRightStyle}` };
  });
  assert.deepEqual(surface, { gradient: true, line: '1px solid' });
  // It holds what the bar holds, under its head, the line of the account at its foot.
  await drawer(page).getByText('Cabinet d’essai').waitFor();
  await drawer(page).getByRole('link', { name: 'Historique' }).waitFor();
  const line = await box(drawer(page).getByRole('button', { name: account }));
  assert.ok(line.y + line.height > 844 - 24 && line.y + line.height <= 844, `ligne du compte jusqu’à ${line.y + line.height}`);
  // The page is pushed, not covered: it starts where the drawer ends, and its 64 px left in sight are a button
  // under the veil of the dialogs. Nothing passes the edge of the screen.
  assert.equal(await workArea(page) - start, 326);
  assert.deepEqual(await box(pageStrip(page)), { x: 326, y: 0, width: 64, height: 844 });
  assert.equal(await colourOf(pageStrip(page), 'backgroundColor'), '#0f1115 à 0.32');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  // A modal window: the page behind is out of reach and does not scroll.
  assert.equal(await page.locator('main').evaluate((main) => main.closest('[inert]') !== null), true);
  await page.mouse.move(358, 400);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.scrollY), 0);

  // The button shows in the strip of page, under the veil: the strip takes the press, and closes the drawer.
  const shown = await box(button);
  assert.equal(shown.x - closed.x, 326);
  await page.mouse.click(shown.x + 22, shown.y + 22);
  await drawerGone(page);
  assert.equal(await workArea(page), start);
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await focusedName(page), 'Navigation');
  await page.getByRole('heading', { name: 'Zone de travail' }).waitFor();
});

test('the drawer is the screen less 64 px, 360 px at most; the bar of the console is a drawer under 60rem, behind « Menu », its band showing what its application puts beside the button', async (t) => {
  const wide = await openBench(browser, '/barre-tiroir', { width: 600, height: 800 });
  t.after(() => wide.close());
  await openDrawer(wide);
  assert.deepEqual(await box(drawer(wide)), { x: 0, y: 0, width: 360, height: 800 });
  assert.deepEqual(await box(pageStrip(wide)), { x: 360, y: 0, width: 240, height: 800 });

  const console = await openBench(browser, '/barre-console', { width: 900, height: 768 });
  t.after(() => console.close());
  const menu = console.getByRole('button', { name: 'Menu', exact: true });
  assert.deepEqual(await bar(console).getByRole('button').or(bar(console).getByRole('link')).evaluateAll((commands) => commands.map((command) => command.getAttribute('aria-label') ?? command.textContent)), ['Menu', 'Logo de la console']);
  const [button, logo] = [await box(menu), await box(console.getByRole('link', { name: 'Logo de la console' }))];
  assert.deepEqual([button.width, button.height], [44, 44]);
  assert.ok(logo.x >= button.x + button.width, 'le logo à droite du bouton');
  await menu.click();
  await drawerShown(console);
  assert.equal((await box(drawer(console))).width, 360);
  await drawer(console).getByRole('link', { name: 'Historique' }).waitFor();
  await drawer(console).getByRole('button', { name: account }).waitFor();
  // The band is the one of the page: the drawer does not show it again.
  assert.equal(await drawer(console).getByRole('link', { name: 'Logo de la console' }).count(), 0);
  // Above 60rem the drawer has no button: the bar folds into its rail.
  const computer = await openBench(browser, '/barre-console', { width: 1024, height: 768 });
  t.after(() => computer.close());
  assert.equal(await computer.getByRole('button', { name: 'Menu', exact: true }).count(), 0);
  assert.equal(await computer.getByRole('link', { name: 'Logo de la console' }).count(), 0);
});

test('a link, a conversation, « Nouvelle conversation » and « Rechercher » close the drawer; the focus goes back to the button, unless the choice takes it to the page', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await openDrawer(page);
  await drawer(page).getByRole('link', { name: 'Historique' }).click();
  await drawerGone(page);
  await page.getByText('Lien suivi : #historique').waitFor();
  assert.equal(await focusedName(page), 'Navigation');

  await openDrawer(page);
  await drawer(page).getByRole('button', { name: 'Nouvelle conversation' }).click();
  await drawerGone(page);
  await page.getByText('Dernière commande : Nouvelle conversation').waitFor();
  assert.equal(await focusedName(page), 'Navigation');

  for (const choice of ['Rechercher', 'Conversation 2']) {
    await openDrawer(page);
    await drawer(page).getByRole('button', { name: choice, exact: true }).click();
    await drawerGone(page);
    await page.getByText(`Dernière commande : ${choice}`).waitFor();
    assert.equal(await focusedName(page), 'Champ de la page', choice);
  }
});

test('Escape closes first what is open in the drawer (a menu, a field that renames, a dialog), then the drawer, and gives the focus back to the button', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await openDrawer(page);
  // A field that keeps the key for itself.
  await drawer(page).getByRole('textbox', { name: 'Titre à renommer' }).focus();
  await page.keyboard.press('Escape');
  await page.getByText('Dernière commande : Renommage annulé').waitFor({ state: 'attached' });
  assert.equal(await drawer(page).count(), 1);
  // The menu of a conversation, then the dialog it opens: each above the drawer, each closed alone.
  await drawer(page).getByRole('button', { name: 'Actions de la conversation' }).click();
  const menu = page.getByRole('menu', { name: 'Actions de la conversation' });
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  await frames(page);
  assert.equal(await drawer(page).count(), 1);
  assert.equal(await focusedName(page), 'Actions de la conversation');
  await page.keyboard.press('Enter');
  await menu.getByRole('menuitem', { name: 'Supprimer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation\u00a0?' });
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await settled(page);
  await frames(page);
  assert.equal(await drawer(page).count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement.closest('[role="dialog"]')?.getAttribute('aria-label')), 'Navigation');
  // Then the drawer itself.
  await page.keyboard.press('Escape');
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');
});

test('when what had the focus in the open drawer is gone and the focus with it, Tab still goes into the drawer and Escape still closes it', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  // As when a dialog opened from a menu of the drawer closes, and the entry it would give the focus back to is
  // no longer there: the focus is left on the page, which the drawer holds out of reach.
  const lose = () => page.evaluate(() => {
    const gone = document.querySelector('.gaia-drawer').appendChild(document.createElement('button'));
    gone.focus();
    gone.remove();
    return document.activeElement === document.body;
  });
  await openDrawer(page);
  assert.equal(await lose(), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.gaia-drawer-frame'))), true);
  assert.equal(await lose(), true);
  await page.keyboard.press('Escape');
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');
  // Under a dialog opened from the drawer, the drawer leaves the keys alone: the dialog closes first.
  await openDrawer(page);
  await drawer(page).getByRole('button', { name: 'Actions de la conversation' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation\u00a0?' });
  await dialog.waitFor();
  await settled(page);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  await frames(page);
  assert.equal(await drawer(page).count(), 1);
});

test('once a conversation is deleted from its menu in the drawer, its line gone and nothing left to give the focus back to, the drawer takes the focus itself and stays open', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await openDrawer(page);
  await drawer(page).getByRole('button', { name: 'Actions de la conversation' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation\u00a0?' });
  await dialog.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('Dernière commande : Conversation supprimée').waitFor({ state: 'attached' });
  await settled(page);
  await frames(page);
  await frames(page);
  assert.equal(await drawer(page).count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Actions de la conversation' }).count(), 0);
  // The focus is on the drawer, as when a press opens it: without a ring, and Tab goes on from there.
  const focused = await page.evaluate(() => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement);
    return { role: document.activeElement.getAttribute('role'), name: document.activeElement.getAttribute('aria-label'), ring: outlineStyle === 'none' || outlineWidth === '0px' ? boxShadow : 'anneau' };
  });
  assert.deepEqual(focused, { role: 'dialog', name: 'Navigation', ring: 'none' });
  await page.keyboard.press('Tab');
  assert.equal(await focusedName(page), 'Rechercher');
  await page.keyboard.press('Escape');
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');
});

test('opened by a press, the drawer takes the focus without a ring; opened by the keyboard, its first command does; Tab stays in the drawer and the strip of page', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await openDrawer(page);
  const focused = await page.evaluate(() => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement);
    return { role: document.activeElement.getAttribute('role'), name: document.activeElement.getAttribute('aria-label'), ring: outlineStyle === 'none' || outlineWidth === '0px' ? boxShadow : 'anneau' };
  });
  assert.deepEqual(focused, { role: 'dialog', name: 'Navigation', ring: 'none' });
  await page.keyboard.press('Escape');
  await drawerGone(page);

  await page.keyboard.press('Enter');
  await drawerShown(page);
  assert.equal(await focusedName(page), 'Rechercher');
  assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible')), true);
  // Tab goes round what the drawer holds, then the strip of page, and never to the page behind.
  const stops = [];
  for (let press = 0; press < 37; press += 1) {
    await page.keyboard.press('Tab');
    stops.push(await focusedName(page));
  }
  assert.deepEqual(stops.slice(0, 4), ['Nouvelle conversation', 'Historique', 'Titre à renommer', 'Actions de la conversation']);
  assert.deepEqual(stops.slice(-3), ['Compte\u00a0: lea.martin@example.test', 'Fermer la navigation', 'Rechercher']);
  assert.deepEqual(stops.filter((name) => ['Champ de la page', 'Action de la page', 'Navigation'].includes(name)), []);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focusedName(page), 'Fermer la navigation');
  // The ring of the strip is drawn inside it, in the colour of the text whatever the couleur primaire, which the
  // veil would dull, on a white line.
  assert.deepEqual(await page.evaluate(() => {
    const { outlineStyle, outlineWidth, outlineOffset, outlineColor, boxShadow } = getComputedStyle(document.activeElement);
    return [outlineStyle, outlineWidth, outlineOffset, outlineColor, boxShadow];
  }), ['solid', '2px', '-4px', 'rgb(15, 17, 21)', 'rgb(255, 255, 255) 0px 0px 0px 2px inset']);
  // On the strip, Enter closes as a press does.
  await page.keyboard.press('Enter');
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');
});

test('in the drawer the menu of the account opens above the line of the account, as wide as it; under 48rem its entries are 44 px high', async (t) => {
  const page = await openBench(browser, '/barre-console-ouverte', { width: 390, height: 844, hasTouch: true });
  t.after(() => page.close());
  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  await drawerShown(page);
  const line = drawer(page).getByRole('button', { name: account });
  await line.tap();
  const menu = accountMenu(page);
  await menu.waitFor();
  assert.equal((await box(menu.getByRole('menuitem', { name: 'Se déconnecter' }))).height, 44);
  await settled(page);
  const [row, surface] = [await box(line), await box(page.locator('.gaia-dropdown'))];
  assert.deepEqual([surface.x, surface.width], [row.x, row.width]);
  assert.equal(row.y - (surface.y + surface.height), 17);
  // Between 48rem and 60rem, where the bar of the console is a drawer too, an entry keeps its 32 px.
  const wider = await openBench(browser, '/barre-console-ouverte', { width: 900, height: 768 });
  t.after(() => wider.close());
  await wider.getByRole('button', { name: 'Menu', exact: true }).click();
  await drawerShown(wider);
  await drawer(wider).getByRole('button', { name: account }).click();
  assert.equal((await box(accountMenu(wider).getByRole('menuitem', { name: 'Se déconnecter' }))).height, 32);
});

test('a line of the bar is 44 px high in the drawer, under 48rem as between 48rem and 60rem; beside the page it keeps its 34 px', async (t) => {
  for (const [width, height] of [[390, 44], [900, 44]]) {
    const page = await openBench(browser, '/barre-console-ouverte', { width, height: 768 });
    t.after(() => page.close());
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await drawerShown(page);
    assert.equal((await box(drawer(page).getByRole('link', { name: 'Historique' }))).height, height, `à ${width} px`);
  }
  const computer = await openBench(browser, '/barre-console-ouverte', { width: 1024, height: 768 });
  t.after(() => computer.close());
  assert.equal((await box(bar(computer).getByRole('link', { name: 'Historique' }))).height, 34);
});

// Where the drawer, the page and the veil are, read in the same frame: the right edge of the drawer, the start of
// the work area, the left edge of the strip of page and how dark its veil is.
const drawerPlaces = (page) => page.evaluate(() => {
  const strip = document.querySelector('button[aria-label="Fermer la navigation"]');
  return {
    drawer: document.querySelector('[role="dialog"][aria-label="Navigation"]').getBoundingClientRect().right,
    page: document.querySelector('main').getBoundingClientRect().x,
    strip: strip.getBoundingClientRect().x,
    veil: Number(getComputedStyle(strip).opacity),
  };
});
// The right edge of the drawer at each frame, for `time` ms from now; −1 once the drawer has left the page.
const drawerTrace = (page, time) => page.evaluate((duration) => new Promise((resolve) => {
  const [edges, end] = [[], performance.now() + duration];
  const read = () => {
    edges.push(document.querySelector('[role="dialog"][aria-label="Navigation"]')?.getBoundingClientRect().right ?? -1);
    if (performance.now() < end) requestAnimationFrame(read);
    else resolve(edges);
  };
  requestAnimationFrame(read);
}), time);

test('the drawer enters in entree and leaves in sortie, the page and the veil with it', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  const start = await workArea(page);
  await recordTransitions(page);
  await drawerButton(page).click();
  await drawer(page).waitFor();
  // On its way in: the page starts where the drawer ends, under a veil that darkens.
  await page.waitForTimeout(60);
  const entering = await drawerPlaces(page);
  assert.ok(entering.drawer > 0 && entering.drawer < 326, `tiroir en chemin : ${entering.drawer}`);
  assert.ok(Math.abs(entering.page - start - entering.drawer) <= 1, JSON.stringify(entering));
  assert.ok(Math.abs(entering.strip - entering.drawer) <= 1, JSON.stringify(entering));
  assert.ok(entering.veil > 0 && entering.veil < 1, `voile en chemin : ${entering.veil}`);
  // The veil covers the whole page while it slides, not only what will be left of it.
  assert.equal(await page.evaluate(() => document.elementFromPoint(380, 400)?.getAttribute('aria-label')), 'Fermer la navigation');
  await settled(page);
  const opening = await transitions(page);
  assert.equal(opening.moving.length, 2, JSON.stringify(opening.moving));
  assert.deepEqual(opening.moving.filter(({ property, duration, easing }) => property !== 'translate' || duration !== 500 || easing !== spring), []);
  assert.deepEqual(opening.fading.map(({ element, duration, easing }) => `${element} ${duration} ${easing}`), [`Fermer la navigation 500 ${spring}`]);

  await pageStrip(page).click();
  await page.waitForTimeout(60);
  const leaving = await drawerPlaces(page);
  assert.ok(leaving.drawer > 0 && leaving.drawer < 326, `tiroir en chemin : ${leaving.drawer}`);
  assert.ok(Math.abs(leaving.page - start - leaving.drawer) <= 1, JSON.stringify(leaving));
  assert.ok(leaving.veil > 0 && leaving.veil < 1, `voile en chemin : ${leaving.veil}`);
  await drawerGone(page);
  const closing = await transitions(page);
  assert.equal(closing.moving.length, 2, JSON.stringify(closing.moving));
  assert.deepEqual(closing.moving.filter(({ property, duration, easing }) => property !== 'translate' || duration !== 300 || easing !== spring), []);
  assert.deepEqual(closing.fading.map(({ element, duration, easing }) => `${element} ${duration} ${easing}`), [`Fermer la navigation 300 ${spring}`]);
  assert.equal(await workArea(page), start);
});

test('a press while the drawer moves turns it back from where it is', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  const start = await workArea(page);
  // On its way in: the press closes it, from where it is.
  await drawerButton(page).click();
  await drawer(page).waitFor();
  let tracing = drawerTrace(page, 700);
  await page.waitForTimeout(70);
  await page.mouse.click(380, 400);
  let edges = await tracing;
  const farthest = Math.max(...edges);
  assert.ok(farthest > 0 && farthest < 326, `le tiroir est allé jusqu’à ${farthest}`);
  assert.equal(edges.at(-1), -1);
  // From there it slides back, frame after frame: it neither jumps to the end nor starts again from it.
  const back = edges.slice(edges.indexOf(farthest) + 1).filter((edge) => edge >= 0);
  assert.deepEqual(back.filter((edge, index) => edge > (back[index - 1] ?? farthest)), [], `retour : ${edges.join(', ')}`);
  assert.ok(new Set(back.filter((edge) => edge > 0 && edge < farthest)).size >= 3, `retour : ${edges.join(', ')}`);
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');

  // On its way out: the press opens it again, from where it is.
  await openDrawer(page);
  await pageStrip(page).click();
  tracing = drawerTrace(page, 800);
  await page.waitForTimeout(50);
  await page.mouse.click(380, 400);
  edges = await tracing;
  const nearest = Math.min(...edges);
  assert.ok(nearest > 0 && nearest < 326, `le tiroir est revenu depuis ${nearest}`);
  assert.equal(edges.at(-1), 326);
  const again = edges.slice(edges.indexOf(nearest) + 1);
  assert.deepEqual(again.filter((edge, index) => edge < (again[index - 1] ?? nearest)), [], `retour : ${edges.join(', ')}`);
  assert.ok(new Set(again.filter((edge) => edge > nearest && edge < 326)).size >= 3, `retour : ${edges.join(', ')}`);
  assert.equal(await drawerButton(page).getAttribute('aria-expanded'), 'true');
  assert.equal(await workArea(page) - start, 326);
  // Open again, it is the modal window it was: the page behind is out of reach.
  assert.equal(await page.locator('main').evaluate((main) => main.closest('[inert]') !== null), true);
});

test('under reduced motion nothing slides: the drawer and its veil fade in over the page in 200 ms and out in 150 ms, the page still', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const start = await workArea(page);
  await recordTransitions(page);
  await drawerButton(page).click();
  await drawer(page).waitFor();
  assert.deepEqual(await box(drawer(page)), { x: 0, y: 0, width: 326, height: 844 });
  assert.equal(await workArea(page), start);
  await settled(page);
  const opening = await transitions(page);
  assert.deepEqual(opening.moving, []);
  assert.deepEqual(opening.fading.map(({ duration, easing }) => `${duration} ${easing}`), ['200 ease']);
  // The strip of page is what the drawer leaves in sight, under the veil; the page has not moved.
  assert.deepEqual(await box(pageStrip(page)), { x: 326, y: 0, width: 64, height: 844 });
  assert.equal(await colourOf(pageStrip(page), 'backgroundColor'), '#0f1115 à 0.32');
  assert.equal(await workArea(page), start);

  await pageStrip(page).click();
  await drawerGone(page);
  const closing = await transitions(page);
  assert.deepEqual(closing.moving, []);
  assert.deepEqual(closing.fading.map(({ duration, easing }) => `${duration} ${easing}`), ['150 ease']);
  assert.equal(await focusedName(page), 'Navigation');
});

// A finger on the screen of a phone, through the browser itself: it is put down, moved and lifted as a real
// one, and the browser scrolls what the finger may scroll. The browser hands a move to the page with its next
// frame: each move waits for it.
async function finger(page) {
  const session = await page.context().newCDPSession(page);
  const touch = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  return {
    down: (x, y) => touch('touchStart', [{ x, y }]),
    move: async (x, y) => { await touch('touchMove', [{ x, y }]); await frame(); },
    up: () => touch('touchEnd', []),
  };
}
async function touchDrawer(t, { reducedMotion = 'no-preference' } = {}) {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844, hasTouch: true });
  t.after(() => page.close());
  await page.emulateMedia({ reducedMotion });
  const start = await workArea(page);
  await drawerButton(page).tap();
  await drawerShown(page);
  return { page, start, touch: await finger(page) };
}

test('slid to the left, the drawer, the page and the veil follow the finger; released before a third of its width, the drawer comes back, and the line under the finger is not chosen', async (t) => {
  const { page, start, touch } = await touchDrawer(t);
  // The finger is put down on a conversation.
  assert.match(await page.evaluate(() => document.elementFromPoint(200, 400).closest('button')?.textContent ?? ''), /^Conversation \d+$/);
  await touch.down(200, 400);
  await touch.move(196, 400);
  assert.equal((await drawerPlaces(page)).drawer, 326);
  await touch.move(180, 401);
  await touch.move(150, 402);
  let places = await drawerPlaces(page);
  assert.deepEqual([places.drawer, places.page - start, places.strip], [276, 276, 276]);
  assert.ok(Math.abs(places.veil - 276 / 326) < 0.01, `voile : ${places.veil}`);
  // Back to the right, it follows too, and never further than open.
  await touch.move(170, 402);
  assert.equal((await drawerPlaces(page)).drawer, 296);
  await touch.move(260, 402);
  assert.equal((await drawerPlaces(page)).drawer, 326);
  await touch.move(100, 402);
  places = await drawerPlaces(page);
  assert.deepEqual([places.drawer, places.page - start], [226, 226]);
  // 100 px is less than a third of 326 px: once the finger has stopped, lifting it lets the drawer come back.
  await page.waitForTimeout(250);
  await touch.up();
  await page.waitForTimeout(40);
  places = await drawerPlaces(page);
  assert.ok(places.drawer > 226 && places.drawer <= 326, `retour en chemin : ${places.drawer}`);
  await settled(page);
  places = await drawerPlaces(page);
  assert.deepEqual([places.drawer, places.page - start, places.veil], [326, 326, 1]);
  await page.waitForTimeout(150);
  assert.equal(await drawer(page).count(), 1);
  await page.getByText('Dernière commande : aucune').waitFor({ state: 'attached' });
});

test('released past a third of its width, or on a quick gesture to the left, the drawer closes from where it is', async (t) => {
  const { page, start, touch } = await touchDrawer(t);
  // Slowly, past a third: 120 px of 326.
  await touch.down(220, 300);
  for (const x of [205, 180, 150, 120, 100]) await touch.move(x, 300);
  await page.waitForTimeout(250);
  let tracing = drawerTrace(page, 500);
  await touch.up();
  let edges = await tracing;
  assert.ok(edges[0] <= 206 && edges[0] > 0, `fermeture depuis ${edges[0]}`);
  assert.equal(edges.at(-1), -1);
  await drawerGone(page);
  assert.equal(await workArea(page), start);
  assert.equal(await focusedName(page), 'Navigation');
  await page.getByText('Dernière commande : aucune').waitFor();

  // Quickly, 80 px only, less than a third: more than 0,4 px per ms.
  await drawerButton(page).tap();
  await drawerShown(page);
  await touch.down(220, 300);
  for (const x of [200, 180, 160, 140]) await touch.move(x, 300);
  tracing = drawerTrace(page, 500);
  await touch.up();
  edges = await tracing;
  assert.ok(edges[0] <= 246 && edges[0] > 0, `fermeture depuis ${edges[0]}`);
  assert.equal(edges.at(-1), -1);
  await drawerGone(page);
  await page.getByText('Dernière commande : aucune').waitFor();
});

test('a gesture that starts up or down scrolls the history and never moves the drawer; from the left edge, a swipe opens nothing', async (t) => {
  const { page, touch } = await touchDrawer(t);
  const history = drawer(page).getByRole('list');
  const top = await box(drawer(page).getByRole('button', { name: 'Conversation 3', exact: true }));
  await touch.down(200, top.y + 20);
  for (const [x, y] of [[199, top.y], [198, top.y - 40], [150, top.y - 80], [80, top.y - 90]]) await touch.move(x, y);
  assert.equal((await drawerPlaces(page)).drawer, 326);
  await touch.up();
  await page.waitForTimeout(100);
  assert.ok(await history.evaluate((list) => list.scrollTop) > 0, 'l’historique a défilé');
  assert.equal((await drawerPlaces(page)).drawer, 326);
  await page.getByText('Dernière commande : aucune').waitFor({ state: 'attached' });
  await pageStrip(page).tap();
  await drawerGone(page);

  // Closed: a swipe from the left edge of the screen is left to the browser (its « back »). The drawer is judged
  // while the finger is still down: once it lifts, the browser may take the swipe for « back » and leave the page
  // (in the CI, on Linux, the button of the drawer was then no longer there to be read; not on macOS).
  await touch.down(2, 400);
  for (const x of [20, 60, 120, 200]) await touch.move(x, 400);
  assert.equal(await drawer(page).count(), 0);
  assert.equal(await drawerButton(page).getAttribute('aria-expanded'), 'false');
  await touch.up();
  await page.waitForTimeout(200);
  assert.equal(await drawer(page).count(), 0);
});

test('under reduced motion a finger does not slide the drawer: the strip of page closes it', async (t) => {
  const { page, touch } = await touchDrawer(t, { reducedMotion: 'reduce' });
  await touch.down(220, 300);
  for (const x of [200, 160, 100, 40]) await touch.move(x, 300);
  assert.equal((await drawerPlaces(page)).drawer, 326);
  await touch.up();
  await page.waitForTimeout(250);
  assert.equal(await drawer(page).count(), 1);
  await pageStrip(page).tap();
  await drawerGone(page);
});

test('from the drawer, an entry of the menu of the account that leads to a page closes the drawer; « Donner votre avis » acts once the drawer has left, for the button of the drawer; Escape closes the menu, then the drawer', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  const line = drawer(page).getByRole('button', { name: account });
  const choose = async (name) => {
    await openDrawer(page);
    await line.click();
    await accountMenu(page).getByRole('menuitem', { name }).click();
    await drawerGone(page);
    assert.equal(await accountMenu(page).count(), 0);
  };
  await choose('Réglages');
  await page.getByText('Lien suivi : #reglages').waitFor();
  assert.equal(await focusedName(page), 'Navigation');
  // The page its application keeps (a second press, #335) closes the drawer as well.
  await choose('Administration');
  await page.getByText('Lien suivi : #administration').waitFor();
  assert.equal(new URL(page.url()).hash, '#reglages');
  await choose('Donner votre avis');
  await page.getByText('Dernière commande : Donner votre avis, depuis « Navigation », tiroir parti').waitFor();
  assert.equal(await focusedName(page), 'Navigation');

  // Escape: the menu first, the focus back on the line of the account; then the drawer.
  await openDrawer(page);
  await line.focus();
  await page.keyboard.press('Enter');
  await accountMenu(page).waitFor();
  await page.keyboard.press('Escape');
  await accountMenu(page).waitFor({ state: 'detached' });
  await frames(page);
  assert.equal(await focusedName(page), account);
  assert.equal(await drawer(page).count(), 1);
  await page.keyboard.press('Escape');
  await drawerGone(page);
  assert.equal(await focusedName(page), 'Navigation');
});

test('« Se déconnecter » leaves the drawer and the menu of the account open while it waits; its refusal is said above the veil, where it can be read and closed', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await openDrawer(page);
  await drawer(page).getByRole('button', { name: account }).click();
  const menu = accountMenu(page);
  // Once the menu has arrived: a press that waits for an entry still on its way may move the page to reach it.
  await menu.waitFor();
  await settled(page);
  await menu.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await menu.getByRole('menuitem', { name: 'Déconnexion…' }).waitFor();
  await page.getByText('Déconnexions demandées : 1').waitFor({ state: 'attached' });
  await page.waitForTimeout(400);
  assert.equal(await menu.isVisible(), true);
  assert.equal(await drawer(page).count(), 1);
  assert.equal(await drawerButton(page).getAttribute('aria-expanded'), 'true');

  await page.evaluate(() => { window.dispatchEvent(new Event('banc:echec')); });
  const notice = page.getByRole('region', { name: 'Notifications' });
  await notice.getByText('Déconnexion non confirmée').waitFor();
  await settled(page);
  // Above the veil and the drawer: what is at its place on the screen is the notification itself; and a
  // screen reader reaches it, the page under the drawer being out of reach.
  const read = await page.locator('.gaia-action-toast').evaluate((toast) => {
    const { x, y, width, height } = toast.getBoundingClientRect();
    return {
      onTop: toast.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
      hidden: toast.closest('[inert], [aria-hidden="true"]') !== null,
      pageHidden: document.querySelector('main').closest('[inert]') !== null,
    };
  });
  assert.deepEqual(read, { onTop: true, hidden: false, pageHidden: true });
  assert.equal(await drawer(page).count(), 1);
  // Its button shows under the mouse (or with the focus), as on any page.
  await page.locator('.gaia-action-toast').hover();
  await notice.getByRole('button', { name: 'Fermer la notification' }).click();
  await notice.waitFor({ state: 'detached' });
  assert.equal(await drawer(page).count(), 1);
  assert.equal(await drawerButton(page).getAttribute('aria-expanded'), 'true');
});

test('made wider than a phone, the screen closes the drawer at once: the bar is back beside the page as it was kept, open or folded', async (t) => {
  for (const [path, start, shown] of [['/barre-tiroir', 280, 'Replier la barre latérale'], ['/barre-repliee', 64, 'Afficher la barre latérale']]) {
    const page = await openBench(browser, path, { width: 390, height: 844 });
    t.after(() => page.close());
    await openDrawer(page);
    await page.setViewportSize({ width: 1366, height: 844 });
    await drawer(page).waitFor({ state: 'detached' });
    await frames(page);
    await settled(page);
    assert.equal(await workArea(page), start, path);
    assert.equal(await bar(page).getByRole('button', { name: shown }).isVisible(), true, path);
    assert.equal(await drawerButton(page).isVisible(), false, path);
    assert.equal(await page.locator('main').evaluate((main) => main.closest('[inert]') !== null), false, path);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'visible', path);
    // Back to the width of a phone, the drawer is closed: it opens again as before.
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await drawerButton(page).getAttribute('aria-expanded'), 'false', path);
    assert.equal(await workArea(page), 0, path);
    await openDrawer(page);
    assert.deepEqual(await box(drawer(page)), { x: 0, y: 0, width: 326, height: 844 }, path);
  }
});

test('in forced colours the button of the drawer, the drawer and the strip of page have their contour, and the drawer a plain background', async (t) => {
  const page = await openBench(browser, '/barre-tiroir', { width: 390, height: 844 });
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active' });
  const system = await page.evaluate(() => Object.fromEntries(['ButtonText', 'CanvasText', 'Canvas'].map((name) => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = name;
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return [name, colour];
  })));
  const button = await drawerButton(page).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopStyle, style.borderTopWidth, style.borderTopColor];
  });
  assert.deepEqual(button, ['solid', '1px', system.ButtonText]);
  await openDrawer(page);
  const edge = await drawer(page).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderRightStyle, style.borderRightWidth, style.borderRightColor];
  });
  assert.deepEqual(edge, ['solid', '1px', system.CanvasText]);
  // The browser drops the gradient of the bar: the drawer has a plain background, so that the page it covers
  // under reduced motion does not show through. The strip of page, a button, has its contour too.
  assert.deepEqual(await drawer(page).evaluate((element) => [getComputedStyle(element).backgroundImage, getComputedStyle(element).backgroundColor]), ['none', system.Canvas]);
  const strip = await pageStrip(page).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopStyle, style.borderTopWidth, style.borderTopColor];
  });
  assert.deepEqual(strip, ['solid', '1px', system.ButtonText]);
});

// The row of tabs of @gaia/ui (#364), on the page of the bench that lays it out as the fiche of an espace does.
const phone = { width: 390, height: 844 };
const tabRow = (page) => page.getByRole('navigation', { name: 'Réglages de l’espace' });
const tabOf = (page, name) => tabRow(page).getByRole('link', { name, exact: true });

// What a person sees of the row. Its tabs, where each lies. Its visible part, from `start` to `end`: the row
// begins 10 px before the text of the page, which the text of its first tab lines up with, and ends with it.
// Its rule, the line of pixels under the tabs. How far the row is from its start (`moved`), and whether the page
// or the row can move another way.
const rowView = (page) => tabRow(page).evaluate((nav) => {
  const text = nav.nextElementSibling.getBoundingClientRect();
  const tabs = [...nav.querySelectorAll('a')].map((tab) => {
    const { left, right, top, bottom } = tab.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(tab);
    return { name: tab.textContent, left, right, top, bottom, text: range.getBoundingClientRect().left };
  });
  return {
    tabs,
    start: text.left - 10,
    end: text.right,
    rule: Math.round(tabs[0].bottom) - 1,
    below: text.top - tabs[0].bottom,
    above: tabs[0].top - nav.parentElement.getBoundingClientRect().top,
    moved: nav.scrollLeft,
    most: nav.scrollWidth - nav.clientWidth,
    rowMovesDown: nav.scrollHeight - nav.clientHeight,
    pageMovesSideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    scrollbar: getComputedStyle(nav).scrollbarWidth,
  };
});
const tabIn = ({ tabs }, name) => tabs.find((tab) => tab.name === name);
const wholeInView = (view, name) => tabIn(view, name).left >= view.start - 0.5 && tabIn(view, name).right <= view.end + 0.5;
const moveRow = (page, left) => tabRow(page).evaluate((nav, left) => new Promise((resolve) => {
  nav.scrollTo({ left: left === 'end' ? nav.scrollWidth : left, behavior: 'instant' });
  requestAnimationFrame(() => requestAnimationFrame(resolve));
}), left);

// How far a colour is from another, channel by channel.
const distance = (colour, other) => {
  const [a, b] = [colour, other].map((code) => code.split(' ').map(Number));
  return a.reduce((sum, channel, index) => sum + Math.abs(channel - b[index]), 0);
};

// How much of the rule under the tabs shows at each `x` of the screen, from 0 (the page alone) to 1 (the rule
// as it is drawn in the middle half of the row, away from its edges, where the underline of the chosen tab is
// not): read on the line of pixels of the rule, against the page a few pixels below.
async function ruleShown(page, view, xs) {
  const away = [0.25, 0.375, 0.5, 0.625, 0.75].map((share) => Math.round(view.start + (view.end - view.start) * share));
  const columns = [...away, ...xs.map(Math.round)];
  const read = await pixels(page, columns.flatMap((x) => [[x, view.rule], [x, view.rule + 6]]));
  const strengths = columns.map((_, index) => distance(read[index * 2], read[index * 2 + 1]));
  const whole = Math.min(...strengths.slice(0, away.length));
  assert.ok(whole > 20, `pas de trait sous les onglets, loin des bords de la rangée (${read.slice(0, away.length * 2).join(', ')})`);
  return strengths.slice(away.length).map((strength) => Math.min(1, strength / whole));
}

// The two edges of the row, as a person sees them: « net » when the rule runs to the edge, « effacé » when it
// fades away over 48 px (gone at the edge, half there 24 px in, whole 49 px in).
async function rowEdges(page) {
  const view = await rowView(page);
  const [startEdge, startHalf, startWhole, endWhole, endHalf, endEdge] = await ruleShown(page, view,
    [view.start + 1, view.start + 24, view.start + 49, view.end - 50, view.end - 25, view.end - 2]);
  const edge = (atEdge, half, whole) => {
    if (whole < 0.95) return `trait incomplet à 49 px du bord (${whole.toFixed(2)})`;
    if (atEdge >= 0.95) return 'net';
    return atEdge <= 0.15 && half > 0.3 && half < 0.7 ? 'effacé' : `ni net ni effacé sur 48 px (${atEdge.toFixed(2)} au bord, ${half.toFixed(2)} à 24 px)`;
  };
  return { début: edge(startEdge, startHalf, startWhole), fin: edge(endEdge, endHalf, endWhole) };
}

test('the tabs stay on one row: on a phone the row moves sideways under the finger, without a scrollbar, and neither it nor the page moves another way; on a laptop every tab fits', async (t) => {
  const page = await openBench(browser, '/onglets', { ...phone, hasTouch: true });
  t.after(() => page.close());
  const narrow = await rowView(page);
  assert.equal(new Set(narrow.tabs.map(({ top }) => top)).size, 1, 'une seule rangée');
  assert.ok(tabIn(narrow, 'Crédits IA').left > narrow.end, 'le dernier onglet est au-delà du bord');
  assert.ok(narrow.most > 0, 'la rangée défile');
  assert.equal(narrow.scrollbar, 'none', 'sans barre de défilement');
  assert.deepEqual([narrow.rowMovesDown, narrow.pageMovesSideways], [0, 0], 'ni la rangée vers le bas, ni la page de côté');
  // The text of the first tab lines up with the text of the page.
  assert.equal(narrow.tabs[0].text, narrow.start + 10);
  // Under the finger, to its end: the last tab is whole, and nothing else has moved.
  const row = await tabRow(page).boundingBox();
  await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
  await page.mouse.wheel(600, 0);
  await page.waitForFunction(() => { const nav = document.querySelector('nav'); return nav.scrollLeft > 0 && nav.scrollLeft >= nav.scrollWidth - nav.clientWidth - 1; });
  const moved = await rowView(page);
  assert.equal(wholeInView(moved, 'Crédits IA'), true, 'dernier onglet entier au bout');
  assert.deepEqual([moved.rowMovesDown, moved.pageMovesSideways, moved.tabs[0].top], [0, 0, narrow.tabs[0].top]);
  await tabRow(page).evaluate((nav) => nav.scrollTo({ top: 40, behavior: 'instant' }));
  assert.equal((await rowView(page)).tabs[0].top, narrow.tabs[0].top, 'la rangée ne défile pas verticalement');

  const laptop = await openBench(browser, '/onglets');
  t.after(() => laptop.close());
  const wide = await rowView(laptop);
  assert.equal(new Set(wide.tabs.map(({ top }) => top)).size, 1);
  assert.equal(wide.most, 0, 'tout tient à l’ordinateur');
  assert.equal(wholeInView(wide, 'Crédits IA'), true);
});

test('on a laptop the row of tabs keeps its look: its tabs, its rule from end to end of the row, the underline of the chosen tab on the rule, and what is around it', async (t) => {
  const page = await openBench(browser, '/onglets');
  t.after(() => page.close());
  const view = await rowView(page);
  const round = (value) => Math.round(value * 100) / 100;
  // A tab: a line of 14 px at 1.4, 11 px under it, 2 px of underline; 24 px between two tabs.
  assert.deepEqual(view.tabs.map(({ top, bottom }) => round(bottom - top)), Array(5).fill(round(view.tabs[0].bottom - view.tabs[0].top)));
  assert.ok(Math.abs(view.tabs[0].bottom - view.tabs[0].top - 32.6) < 0.05, `hauteur d’un onglet : ${view.tabs[0].bottom - view.tabs[0].top}`);
  assert.deepEqual(view.tabs.slice(1).map((tab, index) => round(tab.left - view.tabs[index].right)), [24, 24, 24, 24]);
  assert.equal(view.tabs[0].text, view.start + 10, 'le texte du premier onglet s’aligne sur celui de la page');
  // The row takes no more room than its tabs: 16 px of the page above, the 20 px of the grid below.
  assert.deepEqual([round(view.above), round(view.below)], [16, 20]);
  // The rule runs from the start of the row to its end, not past them; under the chosen tab, the underline
  // of 2 px covers it.
  const [before, first, last, past] = await ruleShown(page, view, [view.start - 2, view.start, view.end - 1, view.end + 1]);
  assert.deepEqual([before, past], [0, 0], 'le trait dépasse la rangée');
  assert.ok(first >= 0.95 && last >= 0.95, `le trait ne va pas d’un bout à l’autre (${first}, ${last})`);
  const chosen = tabIn(view, 'Apparence');
  const x = Math.round((chosen.left + chosen.right) / 2);
  const [aboveUnderline, underlineTop, underlineBottom, underRow] = await pixels(page, [[x, view.rule - 2], [x, view.rule - 1], [x, view.rule], [x, view.rule + 1]]);
  assert.equal(underlineTop, underlineBottom, 'soulignement de 2 px');
  assert.ok(distance(underlineTop, underRow) > 200 && aboveUnderline === underRow, `soulignement de l’onglet choisi : ${[aboveUnderline, underlineTop, underlineBottom, underRow].join(', ')}`);
});

test('the edge of the row fades over 48 px only towards the tabs that remain: its end at the start, both in the middle, its start at the end; neither when every tab fits', async (t) => {
  const page = await openBench(browser, '/onglets', phone);
  t.after(() => page.close());
  assert.deepEqual(await rowEdges(page), { début: 'net', fin: 'effacé' });
  // In the middle, with a tab chosen away from both edges.
  await tabOf(page, 'Capacités').click();
  await page.getByText('Réglages de la section « Capacités ».').waitFor();
  // The pointer away from the row: under it, another tab would show its own underline.
  await page.mouse.move(0, 400);
  await moveRow(page, Math.round((await rowView(page)).most / 2));
  assert.deepEqual(await rowEdges(page), { début: 'effacé', fin: 'effacé' });
  await moveRow(page, 'end');
  assert.deepEqual(await rowEdges(page), { début: 'effacé', fin: 'net' });
  await moveRow(page, 0);
  assert.deepEqual(await rowEdges(page), { début: 'net', fin: 'effacé' });

  const laptop = await openBench(browser, '/onglets');
  t.after(() => laptop.close());
  assert.deepEqual(await rowEdges(laptop), { début: 'net', fin: 'net' });
  // A window made narrow: the edge fades as soon as a tab is past it.
  await laptop.setViewportSize(phone);
  await laptop.waitForFunction(() => { const nav = document.querySelector('nav'); return nav.scrollWidth > nav.clientWidth; });
  await moveRow(laptop, 0);
  assert.deepEqual(await rowEdges(laptop), { début: 'net', fin: 'effacé' });
});

// Where the row has been while it moved, from the moment `act` runs to the moment it is at `left`.
async function rowPath(page, act, left) {
  await tabRow(page).evaluate((nav) => {
    window.rowPath = [];
    nav.addEventListener('scroll', () => window.rowPath.push(Math.round(nav.scrollLeft)));
  });
  await act();
  await page.waitForFunction((left) => Math.round(document.querySelector('nav').scrollLeft) === left, left);
  await page.waitForTimeout(100);
  return page.evaluate(() => [...new Set(window.rowPath)]);
}

test('the chosen tab is whole in view when the page opens, and the row slides to it when it changes; under reduced motion it is there at once', async (t) => {
  const page = await openBench(browser, '/onglets-fin', phone);
  t.after(() => page.close());
  const opened = await rowView(page);
  assert.equal(wholeInView(opened, 'Crédits IA'), true, 'onglet choisi visible à l’ouverture');
  assert.equal(opened.pageMovesSideways, 0);
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'la page n’a pas bougé');
  // « Apparence » is past the start of the row: chosen from there, it slides into view.
  assert.equal(wholeInView(opened, 'Apparence'), false);
  const slid = await rowPath(page, () => tabOf(page, 'Apparence').evaluate((tab) => tab.click()), 0);
  assert.ok(slid.length > 2, `la rangée glisse vers l’onglet choisi (${slid.join(', ')})`);
  assert.equal(wholeInView(await rowView(page), 'Apparence'), true);

  const still = await openBench(browser, '/onglets-fin', phone);
  t.after(() => still.close());
  await still.emulateMedia({ reducedMotion: 'reduce' });
  assert.deepEqual(await rowPath(still, () => tabOf(still, 'Apparence').evaluate((tab) => tab.click()), 0), [0], 'sans glisser en mouvement réduit');
  assert.equal(wholeInView(await rowView(still), 'Apparence'), true);
});

// The tabs with an underline, as a person sees them: for each, the line of pixels above the rule, read near the
// start, in the middle and near the end of the tab, is in one colour that is not the page's.
async function underlinedTabs(page) {
  const view = await rowView(page);
  const read = await pixels(page, view.tabs.flatMap(({ left, right }) => [left + 3, (left + right) / 2, right - 3]
    .flatMap((x) => [[Math.round(x), view.rule - 1], [Math.round(x), view.rule + 6]])));
  return view.tabs.filter((_, tab) => {
    const [start, underStart, middle, underMiddle, end, underEnd] = read.slice(tab * 6, tab * 6 + 6);
    return start === middle && middle === end && [[start, underStart], [middle, underMiddle], [end, underEnd]].every(([line, under]) => distance(line, under) > 40);
  }).map(({ name }) => name);
}

test('wherever the row is, the underline of the chosen tab and the one that follows the mouse stay under their tab, from its start to its end', async (t) => {
  const page = await openBench(browser, '/onglets-fin', phone);
  t.after(() => page.close());
  // The row opens at its end.
  assert.ok((await rowView(page)).moved > 100);
  assert.deepEqual(await underlinedTabs(page), ['Crédits IA']);
  // Another tab chosen: the underline slides to it; then the row moves, and the underline with its tab.
  await tabOf(page, 'Capacités').evaluate((tab) => tab.click());
  await page.getByText('Réglages de la section « Capacités ».').waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual(await underlinedTabs(page), ['Capacités']);
  await moveRow(page, 100);
  assert.equal((await rowView(page)).moved, 100);
  assert.deepEqual(await underlinedTabs(page), ['Capacités']);
  // Under the mouse, a tab that is not chosen has the second underline, under itself.
  const { left, right, top, bottom } = tabIn(await rowView(page), 'Routes IA');
  await page.mouse.move((left + right) / 2, (top + bottom) / 2);
  await page.waitForTimeout(400);
  assert.deepEqual(await underlinedTabs(page), ['Capacités', 'Routes IA']);
});

// The ring of the focus round a tab, 2 px wide and 2 px away from it: the colour of the screen in the middle of
// each of its four sides, and of the page 3 px past the ring.
async function ringOf(page, name) {
  const view = await rowView(page);
  const { left, right, top, bottom } = tabIn(view, name);
  const [x, y] = [Math.round((left + right) / 2), Math.round((top + bottom) / 2)];
  const [start, end, above, below, beside] = await pixels(page, [
    [Math.round(left) - 3, y], [Math.round(right) + 2, y], [x, Math.round(top) - 3], [x, Math.round(bottom) + 2], [x, Math.round(bottom) + 8],
  ]);
  return { start: distance(start, beside), end: distance(end, beside), above: distance(above, beside), below: distance(below, beside) };
}
const wholeRing = (ring) => Object.values(ring).every((side) => side > 200);

test('the tab that takes the focus of the keyboard comes whole into view, clear of the edge that fades, its ring drawn on its four sides', async (t) => {
  const page = await openBench(browser, '/onglets', phone);
  t.after(() => page.close());
  await page.keyboard.press('Tab');
  assert.equal(await tabOf(page, 'Apparence').evaluate((tab) => tab === document.activeElement), true);
  assert.equal(wholeRing(await ringOf(page, 'Apparence')), true, `anneau du premier onglet : ${JSON.stringify(await ringOf(page, 'Apparence'))}`);
  // « Routes IA » is cut by the edge at the start: with the focus, it is whole, and so is its ring, before
  // the 48 px that fade.
  for (let tab = 0; tab < 3; tab += 1) await page.keyboard.press('Tab');
  assert.equal(await tabOf(page, 'Routes IA').evaluate((tab) => tab === document.activeElement), true);
  await page.waitForTimeout(400);
  const middle = await rowView(page);
  assert.equal(wholeInView(middle, 'Routes IA'), true, JSON.stringify(middle));
  assert.ok(middle.moved >= middle.most - 1 || tabIn(middle, 'Routes IA').right + 4 <= middle.end - 48,
    `« Routes IA » sous le bord qui s’efface : fin à ${tabIn(middle, 'Routes IA').right}, bord à ${middle.end}`);
  assert.equal(wholeRing(await ringOf(page, 'Routes IA')), true, `anneau de « Routes IA » : ${JSON.stringify(await ringOf(page, 'Routes IA'))}`);
  // The last tab, at the end of the row: its ring is whole past the last tab too.
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  assert.equal(wholeInView(await rowView(page), 'Crédits IA'), true);
  assert.equal(wholeRing(await ringOf(page, 'Crédits IA')), true, `anneau du dernier onglet : ${JSON.stringify(await ringOf(page, 'Crédits IA'))}`);
  // And back to the first.
  for (let tab = 0; tab < 4; tab += 1) await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(400);
  assert.equal(wholeInView(await rowView(page), 'Apparence'), true);
  assert.equal(wholeRing(await ringOf(page, 'Apparence')), true);
});

test('when the window changes size, the tab that has the focus of the keyboard stays in view; without it, the chosen tab does', async (t) => {
  const page = await openBench(browser, '/onglets', phone);
  t.after(() => page.close());
  // The chosen tab is the first; the keyboard goes to the last, at the other end of the row.
  for (let tab = 0; tab < 5; tab += 1) await page.keyboard.press('Tab');
  assert.equal(await tabOf(page, 'Crédits IA').evaluate((tab) => tab === document.activeElement), true);
  await page.waitForTimeout(400);
  assert.equal(wholeInView(await rowView(page), 'Crédits IA'), true);
  await page.setViewportSize({ width: phone.width - 30, height: phone.height });
  await page.waitForTimeout(400);
  const narrower = await rowView(page);
  assert.equal(wholeInView(narrower, 'Crédits IA'), true, `l’onglet qui a le focus n’est plus en vue : ${JSON.stringify(narrower)}`);
  // The focus gone to the page, the row moved by hand: the next change of size brings the chosen tab back.
  await page.evaluate(() => document.activeElement.blur());
  await page.setViewportSize({ width: phone.width, height: phone.height });
  await page.waitForTimeout(400);
  assert.equal(wholeInView(await rowView(page), 'Apparence'), true);
});

test('on a touch screen each tab has a zone of 44 px to touch and keeps its place and its size; with a mouse it has none', async (t) => {
  const touch = await openBench(browser, '/onglets', { ...phone, hasTouch: true });
  t.after(() => touch.close());
  const mouse = await openBench(browser, '/onglets', phone);
  t.after(() => mouse.close());
  const place = ({ tabs, below, above }) => ({ tabs: tabs.map(({ name, left, top, bottom }) => ({ name, left, top, bottom })), below, above });
  assert.deepEqual(place(await rowView(touch)), place(await rowView(mouse)));
  await assertTouchZones([[tabOf(touch, 'Apparence'), 33], [tabOf(touch, 'Accès'), 33]]);
  // A touch in the zone, under the tab, chooses it.
  const tab = await tabOf(touch, 'Accès').boundingBox();
  await touch.touchscreen.tap(tab.x + tab.width / 2, tab.y + tab.height + 4);
  await touch.getByText('Réglages de la section « Accès ».').waitFor();
  await assertNoTouchZone(tabOf(mouse, 'Accès'));
});

test('under forced colours the chosen tab keeps its underline and the row its rule, and the tab with the focus its ring', async (t) => {
  const page = await openBench(browser, '/onglets', phone);
  t.after(() => page.close());
  await page.emulateMedia({ forcedColors: 'active' });
  const view = await rowView(page);
  const [afterChosen] = await ruleShown(page, view, [tabIn(view, 'Accès').left + 10]);
  assert.ok(afterChosen >= 0.95, 'trait sous les onglets');
  const chosen = tabIn(view, 'Apparence');
  const x = Math.round((chosen.left + chosen.right) / 2);
  const [underline, underRow] = await pixels(page, [[x, view.rule - 1], [x, view.rule + 6]]);
  assert.ok(distance(underline, underRow) > 200, `soulignement de l’onglet choisi : ${underline} sur ${underRow}`);
  await page.keyboard.press('Tab');
  assert.equal(wholeRing(await ringOf(page, 'Apparence')), true, JSON.stringify(await ringOf(page, 'Apparence')));
});

test('laid out as a bar from edge to edge of its panel, as the Administration does, the row of tabs keeps its 47 px, its tabs at its foot and its rule to both ends of the bar', async (t) => {
  for (const [options, padding] of [[{}, 20], [phone, 8]]) {
    const page = await openBench(browser, '/onglets-barre', options);
    t.after(() => page.close());
    const bar = await page.getByRole('navigation', { name: 'Administration' }).evaluate((nav) => {
      const box = (element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      return { panel: box(nav.parentElement), tabs: [...nav.querySelectorAll('a')].map(box), content: box(nav.nextElementSibling), most: nav.scrollWidth - nav.clientWidth };
    });
    const round = (value) => Math.round(value * 100) / 100;
    const [first] = bar.tabs;
    // Under the 56 px of the head of the panel, the 47 px of the bar: its tabs at its foot, the content right
    // under them.
    assert.deepEqual([round(first.bottom - bar.panel.top), round(bar.content.top - bar.panel.top)], [103, 103]);
    assert.ok(Math.abs(first.bottom - first.top - 32.6) < 0.05, `hauteur d’un onglet : ${first.bottom - first.top}`);
    // The tabs start at the padding of the bar, 6 px apart, and all fit.
    assert.equal(round(first.left - bar.panel.left), padding);
    assert.deepEqual(bar.tabs.slice(1).map((tab, index) => round(tab.left - bar.tabs[index].right)), [6, 6]);
    assert.equal(bar.most, 0);
    // The rule runs at the foot of the bar, from one end of the panel to the other, and no further.
    const [left, right, rule] = [Math.round(bar.panel.left), Math.round(bar.panel.right) - 1, Math.round(first.bottom) - 1];
    const [start, end, before, past, above, under] = await pixels(page, [[left, rule], [right, rule], [left - 1, rule], [right + 1, rule], [right, rule - 1], [right, rule + 1]]);
    assert.ok(distance(end, under) > 20, `pas de trait au pied de la barre (${end} sur ${under})`);
    assert.deepEqual({ start, before, past, above }, { start: end, before: under, past: under, above: under });
  }
});
