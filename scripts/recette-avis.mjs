import { accountMenuOf } from './recette-account-menu.mjs';
import { closesOn, keepsUnsavedText } from './recette-unsaved-text.mjs';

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
  // « Donner votre avis » is an entry of the menu of the account (#345), which the line of the account opens at
  // the foot of the bar; the fenêtre gives the focus back to that line.
  const accountMenu = accountMenuOf(page);
  const account = page.getByRole('button', { name: `Compte\u00a0: ${email}`, exact: true });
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

  // The fenêtre, opened from the menu of the account, which closes.
  async function openFeedback() {
    await accountMenu.choose('Donner votre avis');
    await accountMenu.menu.waitFor({ state: 'detached' });
  }

  // The chat of an espace, as the person signed in finds it; « Donner votre avis » in the menu of the account or
  // not, and nowhere else.
  async function expectCommand(workspace, shown, subject) {
    await page.goto(workspace.origin);
    await page.getByRole('textbox', { name: 'Votre message', exact: true }).waitFor();
    if (await accountMenu.offers('Donner votre avis') !== shown) {
      throw Error(`${subject} : « Donner votre avis » ${shown ? 'absent' : 'présent'} dans ${workspace.name}`);
    }
    if (await page.getByText('Donner votre avis', { exact: true }).count()) throw Error(`${subject} : « Donner votre avis » hors du menu du compte dans ${workspace.name}`);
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

  // Collection off, as both espaces start: neither shows the command.
  await expectCommand(collecting, false, 'Recueil éteint au départ');
  await expectCommand(silent, false, 'Recueil éteint au départ');

  await setCollection(true);

  // The person writes from the chat of the espace that now collects avis.
  await expectCommand(collecting, true, 'Recueil allumé');
  await openFeedback();
  const dialog = page.getByRole('dialog', { name: 'Votre avis sur Gaia', exact: true });
  const message = dialog.getByRole('textbox', { name: 'Votre message', exact: true });
  const send = dialog.getByRole('button', { name: 'Envoyer', exact: true });
  // Written and not sent, the message holds the dialog, which only « Annuler » closes (#343).
  await message.fill(feedbackMessage);
  await keepsUnsavedText(dialog, [message], 'Message tapé');
  await closesOn('Annuler', dialog, account, 'Message tapé');
  // Opened again, the field is empty; spaces alone are no text to keep.
  await openFeedback();
  if (await message.inputValue()) throw Error('« Votre avis sur Gaia » se rouvre avec le message abandonné');
  await message.fill('   ');
  await closesOn('Échap', dialog, account, 'Espaces seuls');

  // On a phone the line of the account is in the drawer behind « Navigation » (#348): the fenêtre opens once the
  // drawer has left, and gives the focus back to « Navigation », the line being out of the screen.
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const navigation = page.getByRole('button', { name: 'Navigation', exact: true });
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true });
  await navigation.click();
  await drawer.waitFor();
  await openFeedback();
  await dialog.waitFor();
  if (await drawer.count()) throw Error('« Votre avis sur Gaia » ouvert au-dessus du tiroir « Navigation »');
  await message.fill(feedbackMessage);
  await keepsUnsavedText(dialog, [message], 'Message tapé à 390 px');
  await closesOn('Annuler', dialog, navigation, 'Message tapé à 390 px');
  await page.setViewportSize(viewport);

  // A sending that fails, never reaching the espace, keeps the message; the next one leaves.
  await openFeedback();
  await message.fill(feedbackMessage);
  const failing = `${collecting.origin}/api/feedback`;
  await page.route(failing, route => route.fulfill({ status: 503 }));
  await send.click();
  await dialog.getByText('Le message n’est pas parti. Votre texte est gardé\u00a0: réessayez.', { exact: true }).waitFor();
  await page.unroute(failing);
  // The failure gives the focus back to the message.
  await page.waitForFunction(element => element === document.activeElement, await message.elementHandle());
  await keepsUnsavedText(dialog, [message], 'Envoi raté');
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
