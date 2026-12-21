// The whole trip of an avis d’utilisateur (#272), on the two espaces of the recette: the provider turns « Recueillir
// les avis » on from the console, a person sends an avis from the espace, and the provider reads it on the page
// « Avis ». The other espace, left off, shows neither the command nor a line. Turned off again, the espace keeps the
// avis it received (ADR 0002). Each half is tested alone elsewhere (apps/backend/test/feedback.test.mjs, the tests of
// the console): here, the real console talks to the real espaces.

// Fictitious and fixed. An avis is confidential (ADR 0002): the recette never prints it, not even in an error; on
// one line, so that no error can quote it escaped.
export const feedbackMessage = 'Message fictif de la recette : le résumé de la conversation arrive après la réponse.';

// `collecting` turns collection on then off; `silent` stays off. Each one is { slug, origin, name }, `name` being
// the name the console holds for the espace; `email`, the address of the person signed in to both espaces.
export default async function replayFeedback(page, { supplier, email, workspaces: [collecting, silent] }) {
  const opener = page.getByRole('button', { name: 'Donner votre avis', exact: true });
  const feedbackSwitch = page.getByRole('switch', { name: 'Recueillir les avis', exact: true });
  // The field of the interrupteur is visually hidden: its label is what a pointer reaches.
  const feedbackSwitchLabel = page.locator('.gaia-switch').filter({ hasText: 'Recueillir les avis' });
  const capabilities = `${supplier}/workspaces/${collecting.slug}/capabilities`;

  // An element React has hydrated: before that, a click reaches the server-rendered markup only.
  async function hydrated(locator) {
    await locator.waitFor();
    await page.waitForFunction(element => Object.keys(element).some(key => key.startsWith('__reactProps$')),
      await locator.elementHandle());
  }

  // The chat of an espace, as the person signed in finds it; « Donner votre avis » shown or not.
  async function expectCommand(workspace, shown, subject) {
    await page.goto(workspace.origin);
    await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
    if (await opener.count() !== (shown ? 1 : 0)) {
      throw Error(`${subject} : « Donner votre avis » ${shown ? 'absent' : 'présent'} dans ${workspace.name}`);
    }
  }

  // The interrupteur of the console as the espace answers it, checked or not, its change over.
  const switchState = enabled => feedbackSwitch.and(page.locator(enabled ? ':checked' : ':not(:checked)'));
  async function expectSwitch(enabled, subject) {
    await page.getByRole('heading', { name: 'Avis des utilisateurs', exact: true }).waitFor();
    try {
      await switchState(enabled).waitFor({ state: 'attached' });
    } catch (error) {
      throw Error(`${subject} : « Recueillir les avis » ${enabled ? 'éteint' : 'allumé'} dans la console`, { cause: error });
    }
  }

  // The provider turns collection on or off in the fiche of the espace, then reads the page again: what the switch
  // shows comes from the espace, not from the console.
  async function setCollection(enabled) {
    await page.goto(capabilities);
    await expectSwitch(!enabled, 'Avant le changement');
    await hydrated(feedbackSwitchLabel);
    await feedbackSwitchLabel.click();
    // Shown only once the espace confirmed it.
    await expectSwitch(enabled, 'Après le changement');
    await page.reload();
    await expectSwitch(enabled, 'Après le rechargement');
  }

  // The page « Avis » of the console: exactly the avis sent, from the espace that collects them, whole; every espace
  // answered, so the espace left off has none.
  async function expectFeedbackPage(subject) {
    await page.goto(`${supplier}/avis`);
    await page.getByRole('heading', { name: 'Avis', exact: true }).waitFor();
    await page.getByRole('status').filter({ hasText: /^1 avis\.$/ }).waitFor();
    if (await page.getByText(/n’(a|ont) pas répondu/).count()) throw Error(`${subject} : un espace n’a pas répondu à la console`);
    const rows = page.getByRole('row').filter({ has: page.getByRole('rowheader') });
    if (await rows.count() !== 1) throw Error(`${subject} : ${await rows.count()} lignes d’avis au lieu d’une`);
    const workspace = (await rows.getByRole('rowheader').innerText()).trim();
    if (workspace !== collecting.name) throw Error(`${subject} : avis de ${workspace} au lieu de ${collecting.name}`);
    const [date, person, origin, message] = await rows.getByRole('gridcell').allTextContents();
    if (!date.trim()) throw Error(`${subject} : avis sans date`);
    if (person !== email) throw Error(`${subject} : avis de ${person} au lieu de ${email}`);
    if (origin !== 'Chat') throw Error(`${subject} : avis envoyé depuis ${origin} au lieu de Chat`);
    if (message !== feedbackMessage) throw Error(`${subject} : le message affiché n’est pas celui envoyé`);
  }

  // A message written and not sent (#343): neither Escape nor a click beside « Votre avis sur Gaia » loses it or moves
  // the focus. Its text is compared, never quoted in the error.
  async function keepsMessage(dialog, subject) {
    const field = dialog.getByRole('textbox', { name: 'Votre message', exact: true });
    for (const [gesture, dismissal] of [['Échap', () => page.keyboard.press('Escape')], ['Clic à côté', () => page.mouse.click(1, 1)]]) {
      await dismissal();
      // Longer than the exit of a dialog.
      await page.waitForTimeout(600);
      if (!await dialog.isVisible()) throw Error(`${subject} : ${gesture} ferme « Votre avis sur Gaia »`);
      if (await field.inputValue() !== feedbackMessage) throw Error(`${subject} : ${gesture} perd le message`);
      if (!await field.evaluate(element => element === document.activeElement)) throw Error(`${subject} : ${gesture} déplace le focus`);
    }
  }

  // The dialog closed, the focus is back on « Donner votre avis », on a phone in « Navigation » still open.
  async function closed(dialog, subject) {
    await dialog.waitFor({ state: 'hidden' });
    try {
      await page.waitForFunction(element => element === document.activeElement, await opener.elementHandle({ timeout: 5000 }), { timeout: 5000 });
    } catch (error) {
      throw Error(`${subject} : le focus n’est pas revenu à « Donner votre avis »`, { cause: error });
    }
  }

  // Collection off, as both espaces start: neither shows the command.
  await expectCommand(collecting, false, 'Recueil éteint au départ');
  await expectCommand(silent, false, 'Recueil éteint au départ');

  await setCollection(true);

  // The person writes from the chat of the espace that now collects avis.
  await expectCommand(collecting, true, 'Recueil allumé');
  await hydrated(opener);
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Votre avis sur Gaia', exact: true });
  const message = dialog.getByRole('textbox', { name: 'Votre message', exact: true });
  const send = dialog.getByRole('button', { name: 'Envoyer', exact: true });
  await message.fill(feedbackMessage);
  await keepsMessage(dialog, 'Message tapé');
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await closed(dialog, '« Annuler »');
  // Opened again, the field is empty; spaces alone are no text to keep.
  await opener.click();
  if (await message.inputValue()) throw Error('« Votre avis sur Gaia » se rouvre avec le message abandonné');
  await message.fill('   ');
  await page.keyboard.press('Escape');
  await closed(dialog, 'Échap sans texte');

  // On a phone, « Navigation » stays open under the dialog, Escape included.
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  await opener.click();
  await message.fill(feedbackMessage);
  await keepsMessage(dialog, 'Message tapé à 390 px');
  await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
  await closed(dialog, '« Annuler » à 390 px');
  await page.getByRole('button', { name: 'Navigation', exact: true }).click();
  await page.setViewportSize(viewport);

  // A sending that fails, never reaching the espace, keeps the message; the next one leaves.
  await opener.click();
  await message.fill(feedbackMessage);
  const failing = `${collecting.origin}/api/feedback`;
  await page.route(failing, route => route.fulfill({ status: 503 }));
  await send.click();
  await dialog.getByText('Le message n’est pas parti. Votre texte est gardé : réessayez.', { exact: true }).waitFor();
  await page.unroute(failing);
  await keepsMessage(dialog, 'Envoi raté');
  await send.click();
  await page.getByRole('region', { name: 'Notifications' }).getByText('Merci, votre message est envoyé.', { exact: true }).waitFor();
  await dialog.waitFor({ state: 'hidden' });

  // The other espace, left off, has nothing of it.
  await expectCommand(silent, false, 'Autre espace resté éteint');
  await expectFeedbackPage('Avis reçu');

  // Off again: the command leaves the espace, the avis received stays.
  await setCollection(false);
  await expectCommand(collecting, false, 'Recueil éteint');
  await expectFeedbackPage('Avis gardé après l’arrêt du recueil');

  console.log(`OK : avis — recueil allumé depuis la console pour ${collecting.name} et relu dans l’espace, avis envoyé depuis le chat et lu dans « Avis » (espace, personne, page, message, 1 avis), ${silent.name} éteint sans commande ni ligne, recueil éteint et avis gardé.`);
}
