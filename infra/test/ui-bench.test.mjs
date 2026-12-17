// The bench of @gaia/ui (packages/ui/test/bench): its components in their states, with the React and the CSS of
// the applications, in the Chromium of the design check. The tests read what a user meets: names, messages,
// boxes; not the structure of the DOM.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { buildBench, openBench } from '../../packages/ui/test/bench/bench.mjs';
import { movingProperties } from '../../scripts/check-design/motion.mjs';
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
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation ?' });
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
    'button Effacer la recherche', 'button Afficher : mot de passe', 'button Copier', 'label Connexion Google',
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
      ...Object.fromEntries([['jaune', 'Miel du Jura'], ['blanc', 'Neige SA'], ['plaque', 'Pastel & Cie'], ['fond-clair', 'Pastel & Fils']]
        .map(([id, read]) => [id, { logo: true, room: true, name: null, lines: 0, cut: false, read }])),
    }, `à ${width} px`);
  }
});

test('a name with a word longer than the screen breaks it, on one line then « … », and never widens the page, even at 320 px', async (t) => {
  const page = await openBench(browser, '/marque', { width: 320 });
  t.after(() => page.close());
  assert.deepEqual(await page.evaluate(() => {
    const name = document.querySelector('[data-cas="mot"] .gaia-brand-name');
    return { scrolls: document.documentElement.scrollWidth > innerWidth, inside: name.getBoundingClientRect().right <= innerWidth };
  }), { scrolls: false, inside: true });
});

// A logo too clear for the light backgrounds (#234), as the brand shows it: the file shown, through a mask at the
// colour Gaia keeps for it, on a plate, or as it is, and the colour of the mask or of the plate.
test('a logo too clear shows the logo for a light background, else its single colour through a mask, else a plate of the couleur primaire', async (t) => {
  const page = await openBench(browser, '/marque', { width: 1366 });
  t.after(() => page.close());
  const shown = await page.evaluate(() => Object.fromEntries(['logo', 'jaune', 'blanc', 'plaque', 'fond-clair'].map((id) => {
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
  })));
  assert.deepEqual(shown, {
    logo: { correction: 'none', colour: null, masked: null, height: 44, file: 'pour fond clair ou lisible' },
    jaune: { correction: 'mask', colour: 'rgb(229, 164, 44)', masked: true, height: 44, file: 'logo' },
    // The couleur primaire, corrected as the screens paint it.
    blanc: { correction: 'mask', colour: 'rgb(208, 0, 19)', masked: true, height: 44, file: 'logo' },
    plaque: { correction: 'plate', colour: 'rgb(38, 62, 108)', masked: null, height: 44, file: 'logo' },
    'fond-clair': { correction: 'none', colour: null, masked: null, height: 44, file: 'pour fond clair ou lisible' },
  });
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
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette conversation ?' });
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
  assert.match(leaving, /Supprimer cette conversation \?/);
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
