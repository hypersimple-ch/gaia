// The screens of the console fournisseur the rendered design check opens, each in every state it can take,
// as screens.mjs lists those of the espace d'entreprise, and read the same way (planOf).
//
// The console runs with a disposable state (disposable-console.mjs), signed in as the fournisseur
// (`session: 'fournisseur'`), with the inventory of console.mjs; a state that names `inventaire: 'vide'` is
// shown in a second console, which lists no espace. The console reads each espace from its server: what a
// fictitious espace answers it for the time of one state is named in `espaceFictif`, in the form of
// `reponses` (see answers.mjs); by default, it answers what console.mjs describes. As for the espace, a state
// changes nothing: the browser holds or answers every request that would change the console, and the
// command refuses the others, but for the reads the console makes with POST (consoleReaders). Every screen of
// the console is also shown on a large screen (`grandEcran`, see screens.mjs).
import { answered, held, kept } from './answers.mjs';
import * as fournisseur from './console.mjs';
import { dialogLeft, folded, openDrawer } from './gestures.mjs';

// Who a console screen can be shown to, signed in.
export const consoleSessions = ['fournisseur'];

const { espaceOuvert } = fournisseur;
const espaceDe = (suivi) => fournisseur.inventaire.find((espace) => espace.suivi === suivi);
const enAttente = espaceDe('Invitation non confirmée');
const enEchec = espaceDe('Échec du déploiement');
const enCours = espaceDe('Déploiement en cours');
const transmis = espaceDe('Invitation transmise');
const refuse = espaceDe('Renouvellement refusé');

// The pages and interfaces of the espace whose sections are opened, or of another espace of the inventory.
const pageOf = (tab, espace = espaceOuvert) => `/workspaces/${espace.slug}/${tab}`;
const api = `/api/workspaces/${espaceOuvert.slug}`;

// The requests that read, though they are POST: the apparence, which the console reconciles as it reads it,
// and the invitation link, which it only shows.
export const consoleReaders = [`${api}/branding/verify`, `${api}/invitation/handoff`];

// The address of the fournisseur as the connexion screen is given it; any valid address shows the next step.
const adresse = 'exploitation@example.test';

// A server-rendered page once React has hydrated every element of a selector: before, a click submits the
// native form or does nothing. A page is hydrated in order, so each control a state uses is waited for.
const hydrated = (page, selector) => page.waitForFunction((selector) => {
  const elements = document.querySelectorAll(selector);
  return elements.length > 0 && [...elements].every((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$')));
}, selector);

// The row of tabs of a fiche on a phone (#364), once it has brought its chosen tab into view and says which of
// its edges fades: at its start, tabs remain after; at its end, before.
const tabsAt = (page, edge) => page.waitForFunction((remain) => {
  const row = document.querySelector('nav[aria-label="Réglages de l’espace"]');
  const [shown, chosen] = [row?.getBoundingClientRect(), row?.querySelector('[aria-current="page"]')?.getBoundingClientRect()];
  return row?.dataset.gaiaTabsRemain === remain && chosen.left >= shown.left && chosen.right <= shown.right;
}, { début: 'after', bout: 'before' }[edge]);

// How a state that ends on a success toast is reached, after `reach`, and kept while the page is inspected:
// React Aria pauses the toast's timer under the pointer, which therefore holds the state (`survol`).
const withKeptToast = (title, reach) => ({
  survol: true,
  async reached(page) {
    await reach(page);
    const toast = page.locator('.gaia-action-toast').filter({ hasText: title });
    await toast.waitFor();
    await toast.hover();
  },
});

// The pending icon of a refresh button: the console reads its server again.
const refreshing = (page, label) => page.locator('.gaia-refresh[data-pending]').and(page.getByRole('button', { name: label })).waitFor();

// What shows the connexion screen at its first step.
async function addressStep(page) {
  await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Continuer' }).waitFor();
  await hydrated(page, '.gaia-email-form');
}

// The address of the connexion screen that says the session expired, and what it says (#366).
const sessionExpiredPath = '/connexion?session=expiree';
const sessionExpired = 'Votre session a expiré. Reconnectez-vous pour continuer.';

// The connexion screen at its second step.
async function passwordStep(page) {
  await addressStep(page);
  await page.getByLabel('Adresse e-mail').fill(adresse);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor();
}

// « Page introuvable », in the frame of the console.
async function notFoundShown(page) {
  await page.getByRole('heading', { name: 'Page introuvable', level: 1 }).waitFor();
  await page.getByRole('link', { name: 'Retour aux espaces' }).waitFor();
}

// The row of an espace in the list.
const row = (page, espace) => page.getByRole('row').filter({ hasText: espace.nom });
// The menu of the account (#346), open above its line or right of the rail.
const accountMenu = (page) => page.getByRole('menu', { name: 'Compte', exact: true });

// The list of espaces, each with its follow-up, once React has hydrated its rows and the controls above them.
async function listed(page) {
  await page.getByRole('heading', { name: 'Espaces', level: 1 }).waitFor();
  for (const espace of fournisseur.inventaire) await row(page, espace).getByText(espace.suivi, { exact: true }).waitFor();
  await hydrated(page, '[role="row"]');
}

// The state filter of the list: its trigger, and the choice of one of its states, which closes its list.
const stateFilter = (page) => page.getByRole('button', { name: /État/ });
async function filtered(page, label) {
  await stateFilter(page).click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await page.getByRole('listbox').waitFor({ state: 'hidden' });
  await stateFilter(page).filter({ hasText: label }).waitFor();
}

// A dialog of a page, open, by its title.
async function dialog(page, title) {
  const shown = page.getByRole('dialog');
  await shown.getByRole('heading', { name: title, exact: true }).waitFor();
  return shown;
}

// The dialog that shows the first invitation of the espace, opened from its row.
async function invitationDialog(page) {
  await listed(page);
  await row(page, espaceOuvert).getByRole('button', { name: 'Afficher le lien' }).click();
  return dialog(page, 'Transmettre la première invitation');
}

// The dialog that shows the invitation, with its link.
async function invitationShown(page) {
  const shown = await invitationDialog(page);
  await shown.getByRole('textbox', { name: 'Lien d’invitation' }).waitFor();
  return shown;
}

// The new espace form, once React has hydrated it.
async function newForm(page) {
  await page.getByRole('heading', { name: 'Nouvel espace', level: 1 }).waitFor();
  await hydrated(page, '.workspace-create-form');
}

// A logo chosen in « Nouvel espace » (#237), received by the console before the espace exists.
const newLogoReceived = {
  'POST /api/new-workspace/logos': answered(201, (espace, { headers }) => fournisseur.logoRecu(headers)),
  'GET /api/new-workspace/logos/*': answered(200, (espace, { params: [id] }) => fournisseur.fichierLogo(id), 'image/svg+xml'),
};

// The new espace form, filled in and submitted.
async function created(page) {
  await newForm(page);
  await page.getByLabel('Identifiant de l’espace').fill('atelier-neuchatel');
  await page.getByLabel('Nom de l’entreprise', { exact: true }).fill('Atelier de Neuchâtel');
  await page.getByLabel('Adresse e-mail').fill('direction@atelier-neuchatel.example.test');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
}

// The apparence of the espace, read, with its preview (#236).
async function brandingShown(page) {
  await page.getByRole('heading', { name: 'Réglages de l’espace' }).waitFor();
  await page.getByRole('heading', { name: 'Aperçu', exact: true }).waitFor();
}

// A couleur primaire written, once React has hydrated its field, and what Gaia says under it (#235).
const colorWritten = (color, said) => async (page) => {
  await brandingShown(page);
  await hydrated(page, '.gaia-color-input');
  await page.getByRole('textbox', { name: 'Couleur des actions' }).fill(color);
  if (said) await page.getByText(said, { exact: true }).waitFor();
};

// The box « Afficher aussi le nom de l’entreprise » ticked (#235), by its label, as a pointer ticks it.
async function nameTicked(page) {
  await hydrated(page, '.gaia-checkbox');
  await page.getByText('Afficher aussi le nom de l’entreprise', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Afficher aussi le nom de l’entreprise' }).and(page.locator(':checked')).waitFor();
}

// A logo field of the page Apparence, by its label, once React has hydrated its zone: before, a file chosen is
// lost.
async function logoField(page, label) {
  await brandingShown(page);
  await hydrated(page, '.gaia-logo-drop');
  return page.getByRole('group', { name: `${label} (facultatif)`, exact: true });
}

// A file chosen in a logo field, as the file chooser gives it.
async function chooseLogo(page, label, { name, type = 'image/svg+xml', svg }) {
  const field = await logoField(page, label);
  await field.locator('input[type="file"]').setInputFiles({ name, mimeType: type, buffer: Buffer.from(svg) });
  return field;
}

// A logo chosen, received by the console, then measured: the field shows its name and what Gaia does with it.
async function logoChosen(page, label, logo, said) {
  const field = await chooseLogo(page, label, logo);
  await field.getByText(logo.name, { exact: true }).waitFor();
  await field.getByRole('button', { name: 'Retirer' }).waitFor();
  if (said) await field.getByText(said).waitFor();
  return field;
}

// What the console answers for a logo file: received, then served for its thumbnail.
const logoReceived = {
  [`POST ${api}/branding/logos`]: answered(201, (espace, { headers }) => fournisseur.logoRecu(headers)),
  [`GET ${api}/branding/logos/*`]: answered(200, (espace, { params: [id] }) => fournisseur.fichierLogo(id), 'image/svg+xml'),
};

// The access of the espace, its invitation read, once React has hydrated its actions.
async function accessShown(page) {
  await page.getByRole('heading', { name: 'Accès', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Première invitation' }).waitFor();
  await hydrated(page, '.provider-form-actions button');
}

// The access of the espace with its Google login read as enabled.
async function googleShown(page) {
  await accessShown(page);
  await page.getByText('Connexion Google\u00a0: Activée').waitFor();
}

// An invitation dialog of the access page, opened from the action of that name.
async function accessDialog(page, action, title) {
  await googleShown(page);
  await page.getByRole('button', { name: action, exact: true }).click();
  return dialog(page, title);
}

// The dialog that confirms disabling the Google login.
async function disableDialog(page) {
  await googleShown(page);
  await page.getByRole('button', { name: 'Désactiver la connexion Google' }).click();
  return dialog(page, 'Désactiver la connexion Google\u00a0?');
}

// The Google login disabled, confirmed in its dialog.
async function disabled(page) {
  const shown = await disableDialog(page);
  await shown.getByRole('button', { name: 'Désactiver', exact: true }).click();
  return shown;
}

// The fiche of an espace whose deployment failed: its recovery block, with its form, and, under the tabs, the
// encadré of an espace not confirmed, then its initial apparence.
async function recoveryShown(page) {
  await page.getByRole('region', { name: 'Reprise du déploiement' }).waitFor();
  await page.getByRole('heading', { name: 'Renseigner le déploiement vérifié', exact: true }).waitFor();
  await page.getByText(reglagesDistants, { exact: true }).waitFor();
  await page.getByText('Apparence initiale non confirmée par l’instance').waitFor();
  await hydrated(page, '.sheet-recovery form');
}

// The recovery form of the failed deployment, filled in and submitted.
async function recovered(page) {
  await recoveryShown(page);
  await page.getByLabel('Origine HTTPS confirmée').fill(`https://${enEchec.slug}.localhost`);
  await page.getByLabel('Secret de provisionnement').fill('secret-de-provisionnement-fictif');
  await page.getByRole('button', { name: 'Reprendre sur l’instance vérifiée' }).click();
}

// The capabilities of the espace, its three sections shown.
async function capabilitiesShown(page) {
  await page.getByRole('heading', { name: 'Capacités', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Avis des utilisateurs' }).waitFor();
  await page.getByRole('heading', { name: 'Outils métier Google' }).waitFor();
  await page.getByRole('heading', { name: 'Options métier de l’espace' }).waitFor();
}

// « Recueillir les avis » (#238): the interrupteur, which says what the espace answered, once React has
// hydrated it. Its field is visually hidden: its label is what a pointer reaches.
const feedbackSwitch = (page) => page.getByRole('switch', { name: 'Recueillir les avis' });
async function feedbackShown(page, { enabled = true } = {}) {
  await capabilitiesShown(page);
  await feedbackSwitch(page).and(page.locator(enabled ? ':checked' : ':not(:checked)')).waitFor({ state: 'attached' });
  await hydrated(page, '.gaia-switch');
}

// The interrupteur pressed: the console asks the espace for the other state.
async function feedbackChanged(page) {
  await feedbackShown(page);
  await page.locator('.gaia-switch').filter({ hasText: 'Recueillir les avis' }).click();
}

// The espace does not answer: the console cannot tell whether it collects avis.
const feedbackUnread = { 'GET /api/feedback/setting': answered(503, { error: 'unavailable' }) };
async function feedbackUnavailable(page) {
  await capabilitiesShown(page);
  await page.getByText('Recueillir les avis\u00a0: État indisponible').waitFor();
  await hydrated(page, '.provider-form-actions button');
}

const googleToolsUnread = { 'GET /api/google-tools/capabilities': answered(503, { error: 'unavailable' }) };
async function googleToolsShown(page) {
  await feedbackShown(page);
  await page.getByRole('switch', { name: 'Google Drive (lecture)' }).and(page.locator(':checked')).waitFor({ state: 'attached' });
  await page.getByRole('switch', { name: 'Google Docs' }).and(page.locator(':not(:checked)')).waitFor({ state: 'attached' });
}

// The routes IA of the espace, its current assignments shown and the section hydrated.
async function assignmentsShown(page) {
  await page.getByRole('heading', { name: 'Routes IA', exact: true }).waitFor();
  await page.locator('.assignments-current').getByText('Good', { exact: true }).waitFor();
  await hydrated(page, '.assignments-routes');
}

// The credits of the espace, their cycle shown.
async function creditsShown(page) {
  await page.getByRole('heading', { name: 'Enveloppe actuelle et renouvellement' }).waitFor();
  await page.getByRole('heading', { name: 'Ajuster l’enveloppe' }).waitFor();
  await hydrated(page, '.provider-credit-form');
}

// The adjustment of the envelope, sent.
async function adjusted(page) {
  await creditsShown(page);
  await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
}

// What the fiche says of the remote settings of an espace whose provisioning is not confirmed.
const reglagesDistants = 'Les réglages distants sont indisponibles tant que le provisionnement n’est pas confirmé.';

// The fiche of an espace whose provisioning is not confirmed (#365): the label of its status in the banner above
// the tabs (« Invitation non confirmée. <instruction> ») and, under the tabs, the encadré that says its settings
// are unavailable, alone. Its section is still announced, by a heading no one sees.
async function unconfirmed(page, section) {
  await page.getByRole('heading', { name: section, exact: true }).waitFor();
  await page.getByText('Invitation non confirmée.', { exact: true }).waitFor();
  await page.getByText(reglagesDistants, { exact: true }).waitFor();
}

// The page « Avis »: its table, a message with its line breaks, the count and « Actualiser les avis », once
// the page answers to a press.
async function feedbackListed(page) {
  await page.getByRole('heading', { name: 'Avis', level: 1 }).waitFor();
  await page.locator('.feedback-table').getByRole('link', { name: espaceOuvert.nom }).first().waitFor();
  await page.locator('.feedback-message').filter({ hasText: 'Le bouton « Copier » ne répond pas sur mon téléphone.' }).waitFor();
  await page.getByText('5 avis.', { exact: true }).waitFor();
  await hydrated(page, '.feedback-follow-up .gaia-refresh');
}

const noDialog = 'aucune boîte de dialogue ne s’y ouvre.';
const noMenu = 'aucun menu ne s’y ouvre.';
const noList = 'aucune liste ne s’y affiche.';
const serverRendered = 'l’écran arrive complet du serveur : le navigateur n’attend aucune réponse pour l’afficher.';
const sessionLapsed = 'une session expirée ramène à l’écran de connexion, vérifiée dans son état « accès retiré, session expirée ».';

// The common registry of AI services (« Service IA »), one card per service and one table per connection,
// always open. A console asks no discovery of its own: its endpoints are fictitious, and the states below
// give it the answers of the services, as the browser does for the fictitious espaces. flash-v4, which
// disappeared from Service B, carries its alert line under its row.
async function serviceIaShown(page) {
  await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Service A', level: 3 }).waitFor();
  await page.getByRole('heading', { name: 'Service B', level: 3 }).waitFor();
  await page.getByRole('heading', { name: 'clé 1 · 2 espaces', level: 4, exact: true }).waitFor();
  await page.getByRole('heading', { name: 'clé 2 · aucun espace', level: 4, exact: true }).waitFor();
  await page.getByText('«\u00a0—\u00a0»\u00a0: information que le service ne communique pas.', { exact: true }).waitFor();
  await page.getByText('flash-v4 a disparu du service le 2 décembre').waitFor();
  await hydrated(page, '.service-ia-registry');
}

// A connection of the registry, by its title: « clé 1 · 2 espaces ».
const connectionNamed = (page, title) => page.locator('.service-ia-connection')
  .filter({ has: page.getByRole('heading', { name: title, level: 4, exact: true }) });

// The connection A/clé 1 asked for the models its key gives access to: alpha-v2 and beta-v3 are
// pre-registered, gamma-v1 is discovered and offered in the same table, under the row of its group.
async function modelesDecouverts(page) {
  await serviceIaShown(page);
  await page.getByRole('button', { name: 'Découvrir les modèles de «\u00a0clé 1\u00a0»', exact: true }).first().click();
  await page.getByRole('button', { name: 'Préenregistrer gamma-v1' }).waitFor();
  await page.getByText('Découverts, pas encore préenregistrés (1)', { exact: true }).waitFor();
}

// A/clé 1 discovered nine models it did not pre-register: beyond eight, a field filters them.
const decouverteNombreuse = (() => {
  const answer = fournisseur.reponseDecouverte(fournisseur.registreModeles[0].connectionId);
  const [gamma] = answer.discovery.models.filter(({ id }) => id === 'gamma-v1');
  const more = ['delta-v1', 'delta-v2', 'epsilon-v1', 'zeta-v1', 'eta-v1', 'theta-v1', 'iota-v1', 'kappa-v1']
    .map((id) => ({ ...gamma, id }));
  return { ...answer, discovery: { ...answer.discovery, models: [...answer.discovery.models, ...more] } };
})();

async function filtreDecouverts(page) {
  await serviceIaShown(page);
  await page.getByRole('button', { name: 'Découvrir les modèles de «\u00a0clé 1\u00a0»', exact: true }).first().click();
  await page.getByText('Découverts, pas encore préenregistrés (9)', { exact: true }).waitFor();
  return page.getByRole('searchbox', { name: 'Filtrer les modèles découverts de «\u00a0clé 1\u00a0»', exact: true });
}

// The model A/clé 1 discovered and did not pre-register yet: its pre-registration asked.
async function modelRegister(page) {
  await modelesDecouverts(page);
  await page.getByRole('button', { name: 'Préenregistrer gamma-v1' }).click();
}

const decouverteA1 = fournisseur.reponseDecouverte(fournisseur.registreModeles[0].connectionId);
const decouverteB1 = fournisseur.reponseDecouverte(fournisseur.registreModeles[2].connectionId);

// A service declared in the registry: its modal opened, filled in and sent.
async function serviceDeclare(page) {
  await serviceIaShown(page);
  await page.getByRole('button', { name: 'Déclarer un service IA' }).click();
  await page.getByLabel('Nom du service').fill('Service C');
  await page.getByLabel('Endpoint HTTPS public').fill('https://service-c.example.test/v1');
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
}

// The deletion of the pre-registered model alpha-v2 asked: its confirmation dialog open.
async function modelDeleteAsked(page) {
  await serviceIaShown(page);
  await page.getByRole('button', { name: 'Supprimer alpha-v2', exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Supprimer ce modèle préenregistré\u00a0?' }).waitFor();
}

// The deletion of the connection A/clé 1 asked: its confirmation dialog open.
async function connectionDeleteAsked(page) {
  await serviceIaShown(page);
  await page.getByRole('button', { name: 'Actions de la connexion «\u00a0clé 1\u00a0»', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Supprimer la connexion «\u00a0clé 1\u00a0»', exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Supprimer cette connexion d’inférence\u00a0?' }).waitFor();
}

// The key replacement dialog of A/clé 1 (used by Cabinet des Alpes and Rouge Conseil), open before validation.
async function keyReplaceUsedAsked(page) {
  await serviceIaShown(page);
  await connectionNamed(page, 'clé 1 · 2 espaces').getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const shown = await dialog(page, 'Remplacer la clé de connexion');
  await shown.getByText('Portée inter-espaces — connexion Service A / clé 1\u00a0: cette action remplace la clé pour les espaces Cabinet des Alpes, Rouge Conseil.', { exact: true }).waitFor();
}

// The key replacement dialog of A/clé 2 (unused by any espace), open before validation.
async function keyReplaceUnusedAsked(page) {
  await serviceIaShown(page);
  await connectionNamed(page, 'clé 2 · aucun espace').getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
  const shown = await dialog(page, 'Remplacer la clé de connexion');
  await shown.getByText('Connexion Service A / clé 2\u00a0: aucun espace n’utilise actuellement cette connexion.', { exact: true }).waitFor();
}

// The refusal of a deletion still assigned: the espaces concerned are named in the dialog.
const refusSuppression = (error) => answered(409, {
  error,
  spaces: [{ slug: 'cabinet-alpes', name: 'Cabinet des Alpes' }, { slug: 'rouge-conseil', name: 'Rouge Conseil' }],
});

// The conversational settings of the chat assignments (ticket #213): descriptions, default and reserves.
async function chatSettingsShown(page) {
  await assignmentsShown(page);
  await page.getByRole('heading', { name: 'Réglages du chat de l’espace' }).waitFor();
  await page.getByLabel('Description de Good').waitFor();
}

// The new assignment filled in inside its modal: an exact pre-registered model chosen, a local name and two tariffs, sent.
async function assignmentPushed(page) {
  await assignmentsShown(page);
  await page.getByRole('button', { name: 'Affecter un modèle' }).click();
  const form = page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' });
  await form.getByRole('button', { name: /Modèle préenregistré/ }).click();
  await page.getByRole('option', { name: /Service A\/clé 1 \/ alpha-v2/ }).click();
  await form.getByLabel('Nom de modèle affiché').fill('Alpha');
  await form.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('700');
  await form.getByLabel('Tarif de sortie (crédits IA par million de tokens)').fill('2100');
  await page.getByRole('button', { name: 'Affecter et pousser vers l’espace' }).click();
}

export const consoleScreens = [
  {
    nom: 'console connexion',
    grandEcran: true,
    path: '/connexion',
    etats: [
      { etat: 'repos', reached: addressStep },
      {
        etat: 'erreur sous un champ', variante: 'adresse',
        async reached(page) {
          await addressStep(page);
          await page.getByLabel('Adresse e-mail').fill('adresse-invalide');
          await page.getByRole('button', { name: 'Continuer' }).click();
          await page.getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'mot de passe',
        async reached(page) {
          await passwordStep(page);
          await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
          await page.getByText('Saisissez votre mot de passe.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/login': held },
        async reached(page) {
          await passwordStep(page);
          await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
          await page.getByRole('button', { name: 'Connexion…' }).waitFor();
        },
      },
      {
        // Where the console sends a fournisseur whose session ended (#366), from a page asked or from an action
        // refused: the connexion screen says so, in the encadré of the application.
        etat: 'accès retiré', variante: 'session expirée',
        path: sessionExpiredPath,
        async reached(page) {
          await addressStep(page);
          await page.getByText(sessionExpired, { exact: true }).waitFor();
        },
      },
      {
        // The encadré stays at the step of the password.
        etat: 'accès retiré', variante: 'session expirée, mot de passe',
        path: sessionExpiredPath,
        async reached(page) {
          await passwordStep(page);
          await page.getByText(sessionExpired, { exact: true }).waitFor();
        },
      },
    ],
    exclus: {
      chargement: serverRendered,
      vide: noList,
      réussite: 'la connexion ouvre la liste des espaces, vérifiée dans son état « repos ».',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console espaces',
    grandEcran: true,
    path: '/',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: listed },
      {
        etat: 'repos', variante: 'à traiter',
        async reached(page) {
          await listed(page);
          await filtered(page, 'À traiter');
          await page.waitForURL('**/?vue=a-traiter');
          await row(page, enCours).waitFor({ state: 'detached' });
        },
      },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { 'GET /?_rsc': held },
        async reached(page) {
          await listed(page);
          await page.getByRole('button', { name: 'Actualiser le suivi' }).click();
          await refreshing(page, 'Actualiser le suivi');
        },
      },
      {
        etat: 'chargement', variante: 'invitation',
        reponses: { [`POST ${api}/invitation/handoff`]: held },
        async reached(page) {
          const shown = await invitationDialog(page);
          await shown.getByText('Chargement de l’invitation…').waitFor();
        },
      },
      {
        etat: 'vide',
        inventaire: 'vide',
        async reached(page) {
          await page.getByRole('heading', { name: 'Espaces', level: 1 }).waitFor();
          await page.getByText('Aucun espace pour l’instant.').waitFor();
        },
      },
      {
        // The search finds an espace by its identifier, which its row no longer shows under its name (#230):
        // Menuiserie du Jura, whose state takes several lines.
        etat: 'repos', variante: 'recherche par identifiant',
        path: `/?q=${espaceDe('Échec du déploiement').slug}`,
        async reached(page) {
          const espace = espaceDe('Échec du déploiement');
          await page.getByRole('heading', { name: 'Espaces', level: 1 }).waitFor();
          await row(page, espace).getByText(espace.suivi, { exact: true }).waitFor();
          await page.waitForFunction(() => document.querySelectorAll('tbody [role="row"]').length === 1);
          await hydrated(page, '[role="row"]');
        },
      },
      {
        // No espace matches the search: the list offers to clear it and the filter.
        etat: 'vide', variante: 'aucun résultat',
        path: '/?q=inexistant',
        async reached(page) {
          await page.getByRole('heading', { name: 'Espaces', level: 1 }).waitFor();
          await page.getByText('Aucun espace correspondant.').waitFor();
          await page.getByRole('button', { name: 'Réinitialiser la recherche et les filtres' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'confirmation de la transmission',
        reponses: { [`POST ${api}/invitation/acknowledge`]: held },
        async reached(page) {
          const shown = await invitationShown(page);
          await shown.getByRole('button', { name: 'Confirmer la transmission' }).click();
          await shown.getByRole('button', { name: 'Opération en cours…' }).waitFor();
        },
      },
      {
        // The link copied: the browser lets the page write to its clipboard.
        etat: 'réussite', variante: 'lien copié',
        async reached(page) {
          const shown = await invitationShown(page);
          await shown.getByRole('button', { name: 'Copier le lien' }).click();
          await shown.getByRole('status').getByText('Copié', { exact: true }).waitFor();
        },
      },
      {
        // The session of the fournisseur has lapsed meanwhile: the console answers 401, without a message.
        etat: 'accès retiré',
        reponses: { [`POST ${api}/invitation/handoff`]: answered(401, {}) },
        async reached(page) {
          const shown = await invitationDialog(page);
          await shown.getByText('Votre session a expiré. Actualisez la page pour vous reconnecter.').waitFor();
        },
      },
      { etat: 'dialogue ouvert', variante: 'transmettre l’invitation', reached: invitationShown },
      {
        etat: 'menu ouvert', variante: 'filtre des états',
        async reached(page) {
          await listed(page);
          await stateFilter(page).click();
          await page.getByRole('listbox').getByRole('option', { name: 'Déploiement bloqué', exact: true }).waitFor();
        },
      },
      {
        // The « … » menu of a row: the sections of the fiche, and the espace of the client.
        etat: 'menu ouvert', variante: 'actions d’une ligne',
        async reached(page) {
          await listed(page);
          await row(page, espaceOuvert).getByRole('button', { name: `Plus d’actions pour ${espaceOuvert.nom}` }).click();
          await page.getByRole('menu').getByRole('menuitem', { name: 'Apparence', exact: true }).waitFor();
        },
      },
      {
        // The explanation of a status, behind the ⓘ that follows it (#363), pinned open by a click: that of a
        // failed deployment, which says how to get the espace going again.
        etat: 'menu ouvert', variante: 'explication d’un état',
        async reached(page) {
          await listed(page);
          await hydrated(page, '.gaia-info-button');
          await row(page, enEchec).getByRole('button', { name: `Explication de l’état de ${enEchec.nom}`, exact: true }).click();
          await page.locator('.gaia-info-popover').getByRole('note').waitFor();
        },
      },
      {
        // On a phone, « Menu » opens the bar of the console as a drawer that pushes the page (#348); on a
        // laptop, the bar is beside the page.
        etat: 'menu ouvert', variante: 'tiroir Menu',
        largeurs: [390],
        async reached(page) {
          await listed(page);
          await openDrawer(page, 'Menu');
          await page.getByRole('navigation', { name: 'Console fournisseur' }).getByRole('link', { name: 'Service IA' }).waitFor();
        },
      },
      {
        // The line of the account, at the foot of the open bar (#346): its menu above it, with the address,
        // « Super administrateur » and one line of menu, « Se déconnecter ». On a phone the bar is the drawer behind « Menu ».
        etat: 'menu ouvert', variante: 'compte',
        async reached(page) {
          await listed(page);
          await openDrawer(page, 'Menu');
          await page.getByRole('button', { name: /^Compte : / }).click();
          await accountMenu(page).getByRole('menuitem', { name: 'Se déconnecter' }).waitFor();
        },
      },
      {
        // « Se déconnecter » pressed: the menu stays open, its entry waits with the ring (« Déconnexion… ») until
        // the page leaves. A native form: its request kept, the page stays as it shows itself once submitted.
        etat: 'attente', variante: 'déconnexion', largeurs: [1366],
        reponses: { 'POST /api/logout': kept },
        async reached(page) {
          await listed(page);
          await page.getByRole('button', { name: /^Compte : / }).click();
          await accountMenu(page).getByRole('menuitem', { name: 'Se déconnecter' }).click();
          await accountMenu(page).getByRole('menuitem', { name: 'Déconnexion…' }).waitFor();
        },
      },
      // The sidebar folded into its rail (#334), which exists on a laptop only: « Espaces » in relief.
      { etat: 'repos', variante: 'barre repliée', largeurs: [1366], reached: folded(listed) },
      {
        // The initials of the rail open the same menu of the account, right of the rail.
        etat: 'menu ouvert', variante: 'compte depuis la bande', largeurs: [1366],
        async reached(page) {
          await folded(listed)(page);
          await page.getByRole('button', { name: /^Compte : / }).click();
          await accountMenu(page).getByRole('menuitem', { name: 'Se déconnecter' }).waitFor();
        },
      },
    ],
    exclus: {
      'erreur sous un champ': 'la recherche et le filtre d’état acceptent toute saisie : aucune erreur ne s’y affiche.',
    },
  },
  {
    nom: 'console nouvel espace',
    grandEcran: true,
    path: '/workspaces/new',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: newForm },
      {
        // The apparence chosen with the espace (#237): its name, its logo with its name under it, and its colour,
        // as the preview shows them.
        etat: 'repos', variante: 'logo et aperçu', reponses: newLogoReceived,
        async reached(page) {
          await newForm(page);
          await hydrated(page, '.gaia-logo-drop');
          await page.getByLabel('Nom de l’entreprise', { exact: true }).fill('Atelier de Neuchâtel');
          const field = page.getByRole('group', { name: 'Logo (facultatif)', exact: true });
          const { name, svg } = fournisseur.logos.lisible;
          await field.locator('input[type="file"]').setInputFiles({ name, mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
          await field.getByText(name, { exact: true }).waitFor();
          await nameTicked(page);
          await page.getByRole('textbox', { name: 'Couleur des actions' }).fill('#FDF1B8');
          await page.getByText('Trop pâle pour se voir sur le blanc\u00a0: Gaia l’affiche en #FBE169.', { exact: true }).waitFor();
          await page.locator('.gaia-branding-preview .gaia-brand[data-with-name] img').first().waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'champs requis',
        async reached(page) {
          await newForm(page);
          await page.getByRole('button', { name: 'Créer l’espace' }).click();
          await page.getByText('Saisissez le nom de l’entreprise.').waitFor();
        },
      },
      {
        // The console refuses an identifier already in its inventory, under its field.
        etat: 'erreur sous un champ', variante: 'identifiant existant',
        reponses: {
          'POST /api/workspaces': answered(422, { error: 'Cet identifiant existe déjà. Consultez son suivi dans l’inventaire.', field: 'slug' }),
        },
        async reached(page) {
          await created(page);
          await page.getByText('Cet identifiant existe déjà. Consultez son suivi dans l’inventaire.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/workspaces': held },
        async reached(page) {
          await created(page);
          await page.getByRole('button', { name: 'Création en cours…' }).waitFor();
        },
      },
    ],
    exclus: {
      chargement: serverRendered,
      vide: noList,
      réussite: 'la création ouvre la liste des espaces, où l’espace suit son déploiement, vérifiée dans son état « repos ».',
      'accès retiré': sessionLapsed,
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console apparence',
    grandEcran: true,
    path: pageOf('branding'),
    session: 'fournisseur',
    // POST /api/workspaces/alpe-conseil/branding/verify (`readBranding`) holds the per-slug `inspecting`
    // lock in the console process and must not run concurrently with other console renders.
    serie: true,
    etats: [
      {
        etat: 'chargement',
        reponses: { [`POST ${api}/branding/verify`]: held },
        async reached(page) {
          await page.getByRole('status', { name: 'Chargement de l’apparence…' }).waitFor();
        },
      },
      // At rest, the couleur primaire is Gaia's: « Remettre la couleur de Gaia » is not shown.
      { etat: 'repos', reached: brandingShown },
      {
        etat: 'repos', variante: 'couleur pâle',
        reached: colorWritten('#FDF1B8', 'Trop pâle pour se voir sur le blanc\u00a0: Gaia l’affiche en #FBE169.'),
      },
      {
        etat: 'repos', variante: 'couleur grise',
        reached: colorWritten('#8A8A8A', 'Grise, elle paraîtrait désactivée\u00a0: Gaia l’affiche en #404040.'),
      },
      {
        // A logo the employees would not recognise alone: its name shows under it, in the preview (#235).
        etat: 'repos', variante: 'case cochée', reponses: logoReceived,
        async reached(page) {
          await logoChosen(page, 'Logo', fournisseur.logos.lisible);
          await nameTicked(page);
          await page.locator('.gaia-branding-preview .gaia-brand[data-with-name] img').first().waitFor();
        },
      },
      {
        // A field changed and not saved (#236): the preview follows it, and « Annuler les modifications » shows.
        etat: 'repos', variante: 'formulaire modifié',
        async reached(page) {
          await colorWritten('#D00013')(page);
          await page.getByRole('button', { name: 'Remettre la couleur de Gaia' }).waitFor();
          await page.getByRole('button', { name: 'Annuler les modifications' }).waitFor();
        },
      },
      {
        // The pointer on the empty zone of the logo.
        etat: 'repos', variante: 'survol du logo', survol: true,
        async reached(page) {
          await (await logoField(page, 'Logo')).getByRole('button').hover();
          await page.locator('.gaia-logo-drop[data-hovered]').first().waitFor();
        },
      },
      {
        // A file dragged over the zone, not yet dropped.
        etat: 'repos', variante: 'fichier glissé',
        async reached(page) {
          const field = await logoField(page, 'Logo');
          const dataTransfer = await page.evaluateHandle(() => {
            const dragged = new DataTransfer();
            dragged.items.add(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.svg', { type: 'image/svg+xml' }));
            // As a file dragged from the desktop allows: a DataTransfer made by a script allows nothing, and
            // ignores what is set.
            Object.defineProperty(dragged, 'effectAllowed', { value: 'all' });
            return dragged;
          });
          await field.locator('.gaia-logo-drop-frame').dispatchEvent('dragenter', { dataTransfer });
          await field.getByText('Déposez le fichier pour l’envoyer').waitFor();
        },
      },
      {
        etat: 'repos', variante: 'logo lisible', reponses: logoReceived,
        reached: (page) => logoChosen(page, 'Logo', fournisseur.logos.lisible),
      },
      {
        etat: 'repos', variante: 'logo trop clair d’une seule couleur', reponses: logoReceived,
        reached: (page) => logoChosen(page, 'Logo', fournisseur.logos.uneCouleur, 'Un peu trop clair pour nos fonds'),
      },
      {
        etat: 'repos', variante: 'logo blanc', reponses: logoReceived,
        reached: (page) => logoChosen(page, 'Logo', fournisseur.logos.blanc, 'Ce logo est blanc ou gris clair'),
      },
      {
        etat: 'repos', variante: 'logo trop clair de plusieurs couleurs', reponses: logoReceived,
        reached: (page) => logoChosen(page, 'Logo', fournisseur.logos.plusieursCouleurs,
          'Ce logo est trop clair pour les fonds clairs\u00a0: Gaia le pose sur une plaque blanche.'),
      },
      {
        // A white word without a background, beside a symbol that reads: nothing is corrected, the console warns (#353).
        etat: 'repos', variante: 'logo en partie blanc', reponses: logoReceived,
        reached: (page) => logoChosen(page, 'Logo', fournisseur.logos.enPartieBlanc,
          'Une partie de ce logo est blanche et ne se verra pas. Ajoutez la version du logo avec son propre fond.'),
      },
      {
        etat: 'repos', variante: 'logo pour fond clair ajouté', reponses: logoReceived,
        async reached(page) {
          await logoChosen(page, 'Logo', fournisseur.logos.plusieursCouleurs, 'Gaia le pose sur une plaque blanche');
          const field = await logoChosen(page, 'Logo pour fond clair', fournisseur.logos.fondClair);
          await field.getByText('Affiché à la place du logo, qui est trop clair.').waitFor();
        },
      },
      {
        // A file that is no SVG or PNG image, refused by its first bytes before it is sent.
        etat: 'erreur sous un champ', variante: 'logo refusé',
        async reached(page) {
          const field = await chooseLogo(page, 'Logo', { name: 'photo.webp', type: 'image/webp', svg: 'RIFF\0\0\0\0WEBPVP8 ' });
          await field.getByText('Ce fichier n’est pas une image SVG ou PNG.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          await colorWritten('bleu')(page);
          await page.getByLabel('Nom affiché').fill('');
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
          await page.getByText('Saisissez le nom affiché.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'format de la couleur',
        async reached(page) {
          await colorWritten('#D0001')(page);
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
          await page.getByText('Saisissez la couleur au format #RRGGBB.', { exact: true }).waitFor();
        },
      },
      {
        // The espace did not confirm the change (#236): « Vérifier l’apparence » shows, and only then.
        etat: 'erreur sous un champ', variante: 'enregistrement non confirmé',
        reponses: { [`POST ${api}/branding`]: answered(503, {}) },
        async reached(page) {
          await colorWritten('#D00013')(page);
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
          await page.locator('.gaia-action-toast').filter({ hasText: 'Enregistrement non confirmé' }).waitFor();
          await page.getByRole('button', { name: 'Vérifier l’apparence' }).waitFor();
        },
      },
      {
        // A logo file on its way to the console.
        etat: 'attente', variante: 'envoi du logo',
        reponses: { [`POST ${api}/branding/logos`]: held },
        async reached(page) {
          const field = await chooseLogo(page, 'Logo', fournisseur.logos.lisible);
          await field.getByText(`Envoi de ${fournisseur.logos.lisible.name}…`).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [`POST ${api}/branding`]: held },
        async reached(page) {
          await brandingShown(page);
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
          await page.getByRole('button', { name: 'Enregistrement…' }).waitFor();
        },
      },
      {
        // The apparence saved, and read again as the espace confirms it.
        etat: 'réussite',
        reponses: { [`POST ${api}/branding`]: answered(204) },
        ...withKeptToast('Apparence enregistrée.', async (page) => {
          await colorWritten('#D00013')(page);
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
        }),
      },
      {
        etat: 'accès retiré',
        reponses: { [`POST ${api}/branding/verify`]: answered(401) },
        async reached(page) {
          await page.getByText('La session n’est plus valide. Retournez à la console avant de réessayer.').waitFor();
        },
      },
    ],
    exclus: {
      vide: noList,
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console accès',
    grandEcran: true,
    path: pageOf('access'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: googleShown },
      {
        // On a phone the five tabs of a fiche stay on one row (#364): « Accès » is at its start, and the edge
        // towards the tabs that remain fades.
        etat: 'repos', variante: 'onglets au début', largeurs: [390],
        async reached(page) {
          await googleShown(page);
          await tabsAt(page, 'début');
        },
      },
      {
        etat: 'repos', variante: 'désactivée',
        espaceFictif: { 'GET /api/auth/google/setting': answered(200, fournisseur.connexionGoogleDesactivee) },
        async reached(page) {
          await accessShown(page);
          await page.getByText('Connexion Google\u00a0: Désactivée').waitFor();
        },
      },
      {
        etat: 'repos', variante: 'provisionnement non confirmé',
        path: pageOf('access', enAttente),
        reached: (page) => unconfirmed(page, 'Accès'),
      },
      {
        // The link handed off and still valid: « Invitation transmise » beside the identifier, without a banner.
        etat: 'repos', variante: 'invitation transmise',
        path: pageOf('access', transmis),
        async reached(page) {
          await accessShown(page);
          await page.locator('.sheet-identity').getByText('Invitation transmise', { exact: true }).waitFor();
          await page.getByText('Connexion Google\u00a0: Activée').waitFor();
        },
      },
      {
        // A refused renewal is information: the identifier alone, without a banner; the tab explains it.
        etat: 'repos', variante: 'renouvellement refusé',
        path: pageOf('access', refuse),
        async reached(page) {
          await page.getByRole('heading', { name: 'Première invitation' }).waitFor();
          await page.getByText('L’instance refuse le renouvellement\u00a0: la première invitation a déjà été utilisée ou n’existe pas.').waitFor();
          await page.locator('.sheet-identity').getByText(refuse.slug, { exact: true }).waitFor();
          await page.getByText('Connexion Google\u00a0: Activée').waitFor();
        },
      },
      {
        // The one ⟳ of the tab (#354) reads the invitation and the Google login again: meanwhile, the Google login
        // cannot be changed.
        etat: 'chargement', variante: 'actualisation de l’invitation',
        reponses: { [`GET ${pageOf('access')}?_rsc`]: held },
        async reached(page) {
          await googleShown(page);
          await page.getByRole('button', { name: 'Actualiser les accès' }).click();
          await refreshing(page, 'Actualiser les accès');
          await page.getByRole('button', { name: 'Désactiver la connexion Google' }).and(page.locator(':disabled')).waitFor();
        },
      },
      {
        // The espace does not answer: the console cannot tell the state of its Google login.
        etat: 'erreur sous un champ', variante: 'état indisponible',
        espaceFictif: { 'GET /api/auth/google/setting': answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText('Connexion Google\u00a0: État indisponible').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'modification non confirmée',
        reponses: { [`POST ${api}/google-login`]: answered(503, {}) },
        async reached(page) {
          await disabled(page);
          await page.locator('.gaia-action-toast').filter({ hasText: 'Impossible de confirmer la modification.' }).waitFor();
          // « Réessayer », with its label, takes the place of the button (#354).
          await page.getByText('Connexion Google\u00a0: État indisponible').waitFor();
          await page.getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'adresse e-mail',
        async reached(page) {
          const shown = await accessDialog(page, 'Corriger l’adresse e-mail', 'Corriger l’adresse e-mail');
          await shown.getByRole('button', { name: 'Corriger et créer un nouveau lien' }).click();
          await shown.getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'attente', variante: 'désactivation de la connexion Google',
        reponses: { [`POST ${api}/google-login`]: held },
        async reached(page) {
          const shown = await disabled(page);
          await shown.getByRole('button', { name: 'Désactivation…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'renouvellement du lien',
        reponses: { [`POST ${api}/invitation/reissue`]: held },
        async reached(page) {
          const shown = await accessDialog(page, 'Renouveler le lien', 'Renouveler la première invitation\u00a0?');
          await shown.getByRole('button', { name: 'Renouveler le lien' }).click();
          await shown.getByRole('button', { name: 'Opération en cours…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'reprise de l’invitation',
        path: pageOf('access', enAttente),
        // A native form: its request kept, the page stays as it shows itself once submitted.
        reponses: { [`POST /api/workspaces/${enAttente.slug}/recovery`]: kept },
        async reached(page) {
          await page.getByRole('region', { name: 'Reprise du déploiement' }).waitFor();
          await hydrated(page, '.sheet-recovery form');
          await page.getByRole('button', { name: 'Reprendre l’invitation', exact: true }).click();
          await page.getByRole('button', { name: 'Reprise en cours…' }).waitFor();
        },
      },
      {
        // The espace confirms the change: the next revision, disabled.
        etat: 'réussite',
        reponses: { [`POST ${api}/google-login`]: answered(200, { google: false, revision: fournisseur.connexionGoogle.revision + 1 }) },
        async reached(page) {
          const dialog = await disabled(page);
          await page.getByText('Connexion Google\u00a0: Désactivée').waitFor();
          // The same button now enables it again.
          await dialogLeft(page, dialog, page.getByRole('button', { name: 'Activer la connexion Google' }));
        },
      },
      {
        etat: 'accès retiré',
        reponses: { [`POST ${api}/invitation/handoff`]: answered(401, {}) },
        async reached(page) {
          const shown = await accessDialog(page, 'Afficher le lien', 'Transmettre la première invitation');
          await shown.getByText('Votre session a expiré. Actualisez la page pour vous reconnecter.').waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'transmettre l’invitation',
        async reached(page) {
          const shown = await accessDialog(page, 'Afficher le lien', 'Transmettre la première invitation');
          await shown.getByRole('textbox', { name: 'Lien d’invitation' }).waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'renouveler le lien',
        reached: (page) => accessDialog(page, 'Renouveler le lien', 'Renouveler la première invitation\u00a0?'),
      },
      {
        etat: 'dialogue ouvert', variante: 'corriger l’adresse e-mail',
        reached: (page) => accessDialog(page, 'Corriger l’adresse e-mail', 'Corriger l’adresse e-mail'),
      },
      { etat: 'dialogue ouvert', variante: 'désactiver', reached: disableDialog },
      {
        // The ⓘ of the connection methods, pinned open by a click: its explanation floats beside the heading.
        etat: 'menu ouvert', variante: 'informations',
        async reached(page) {
          await googleShown(page);
          await hydrated(page, '.gaia-info-button');
          await page.getByRole('button', { name: 'Informations sur les méthodes de connexion' }).click();
          await page.locator('.gaia-info-popover').getByRole('note').waitFor();
        },
      },
    ],
    exclus: {
      vide: noList,
    },
  },
  {
    nom: 'console capacités',
    grandEcran: true,
    path: pageOf('capabilities'),
    session: 'fournisseur',
    etats: [
      // « Recueillir les avis » and Google tools at rest, as the espace answers them.
      { etat: 'repos', reached: googleToolsShown },
      {
        etat: 'repos', variante: 'recueil des avis éteint',
        espaceFictif: { 'GET /api/feedback/setting': answered(200, fournisseur.recueilAvisEteint) },
        reached: (page) => feedbackShown(page, { enabled: false }),
      },
      {
        // Neither a block, nor an interrupteur, nor a ⓘ: the encadré alone, under the tabs.
        etat: 'repos', variante: 'provisionnement non confirmé',
        path: pageOf('capabilities', enAttente),
        reached: (page) => unconfirmed(page, 'Capacités'),
      },
      {
        // « Réessayer » reads the espace again: its answer held, the button waits.
        etat: 'chargement', variante: 'nouvelle lecture du recueil des avis',
        espaceFictif: feedbackUnread,
        reponses: { [`GET ${pageOf('capabilities')}?_rsc`]: held },
        async reached(page) {
          await feedbackUnavailable(page);
          await page.getByRole('button', { name: 'Réessayer' }).click();
          await page.locator('.gaia-action-button[data-pending]').filter({ hasText: 'Réessayer' }).waitFor();
        },
      },
      {
        // The interrupteur stays in the state the espace confirmed; the spinner shows after its label.
        etat: 'attente', variante: 'recueil des avis',
        reponses: { [`POST ${api}/feedback`]: held },
        async reached(page) {
          await feedbackChanged(page);
          await page.locator('.gaia-switch[data-pending] .gaia-spinner').waitFor();
          await feedbackSwitch(page).and(page.locator(':checked')).waitFor({ state: 'attached' });
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'état indisponible',
        espaceFictif: feedbackUnread,
        async reached(page) {
          await feedbackUnavailable(page);
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'outils Google indisponibles',
        espaceFictif: googleToolsUnread,
        async reached(page) {
          await feedbackShown(page);
          await page.getByText('Outils métier Google\u00a0: État indisponible').waitFor();
          await hydrated(page, '.provider-form-actions button');
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'modification non confirmée',
        reponses: { [`POST ${api}/feedback`]: answered(503, {}) },
        async reached(page) {
          await feedbackChanged(page);
          await page.locator('.gaia-action-toast').filter({ hasText: 'Impossible de confirmer la modification.' }).waitFor();
          await page.getByText('Recueillir les avis\u00a0: État indisponible').waitFor();
        },
      },
      {
        // The espace confirms the change: off.
        etat: 'réussite', variante: 'recueil des avis éteint',
        reponses: { [`POST ${api}/feedback`]: answered(200, fournisseur.recueilAvisEteint) },
        async reached(page) {
          await feedbackChanged(page);
          await feedbackSwitch(page).and(page.locator(':not(:checked)')).waitFor({ state: 'attached' });
          await page.locator('.gaia-switch:not([data-pending])').filter({ hasText: 'Recueillir les avis' }).waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'désactiver un outil Google',
        async reached(page) {
          await googleToolsShown(page);
          await page.locator('.gaia-switch').filter({ hasText: 'Google Drive (lecture)' }).click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('heading', { name: 'Désactiver Google Drive (lecture)\u00a0?' }).waitFor();
          await dialog.getByRole('button', { name: 'Annuler' }).and(page.locator(':focus')).waitFor();
        },
      },
      {
        // The ⓘ of the avis, pinned open by a click: its explanation floats beside the heading.
        etat: 'menu ouvert', variante: 'informations',
        async reached(page) {
          await feedbackShown(page);
          await hydrated(page, '.gaia-info-button');
          await page.getByRole('button', { name: 'Informations sur les avis des utilisateurs' }).click();
          await page.locator('.gaia-info-popover').getByRole('note').waitFor();
        },
      },
    ],
    exclus: {
      vide: noList,
      'accès retiré': sessionLapsed,
    },
  },
  {
    nom: 'console reprise',
    grandEcran: true,
    path: pageOf('branding', enEchec),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: recoveryShown },
      {
        etat: 'chargement',
        reponses: { [`GET ${pageOf('branding', enEchec)}?_rsc`]: held },
        async reached(page) {
          await recoveryShown(page);
          await page.getByRole('button', { name: 'Actualiser le suivi' }).click();
          await refreshing(page, 'Actualiser le suivi');
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'champs requis',
        async reached(page) {
          await recoveryShown(page);
          await page.getByRole('button', { name: 'Reprendre sur l’instance vérifiée' }).click();
          await page.getByText('Indiquez l’origine HTTPS confirmée.').waitFor();
          await page.getByText('Indiquez le secret de provisionnement.').waitFor();
        },
      },
      {
        // The fiche after the console refused a recovery, as it comes back from it.
        etat: 'erreur sous un champ', variante: 'reprise refusée',
        path: `${pageOf('branding', enEchec)}?reprise=recover#reprise`,
        async reached(page) {
          await recoveryShown(page);
          await page.getByText('Vérifiez l’origine HTTPS et le secret de provisionnement, puis réessayez.').waitFor();
        },
      },
      {
        // The fiche after the espace refused the secret, under the field it belongs to.
        etat: 'erreur sous un champ', variante: 'secret invalide',
        path: `${pageOf('branding', enEchec)}?reprise=secret#reprise`,
        async reached(page) {
          await recoveryShown(page);
          await page.getByText('Le secret de provisionnement est invalide. Vérifiez-le dans l’outil d’exploitation, puis réessayez.').waitFor();
        },
      },
      {
        etat: 'attente',
        // A native form: its request kept, the page stays as it shows itself once submitted.
        reponses: { [`POST /api/workspaces/${enEchec.slug}/recovery`]: kept },
        async reached(page) {
          await recovered(page);
          await page.getByRole('button', { name: 'Reprise en cours…' }).waitFor();
        },
      },
      {
        // The ⓘ of the initial apparence, pinned open by a click (#365): what the values under it are.
        etat: 'menu ouvert', variante: 'informations',
        async reached(page) {
          await recoveryShown(page);
          await hydrated(page, '.sheet-initial .gaia-info-button');
          // The ⓘ is under the recovery block, past the bottom of the screen. An explanation closes when its
          // page scrolls: the page is brought to the ⓘ first, and has told so, before the press.
          const info = page.getByRole('button', { name: 'Informations sur l’apparence initiale' });
          await info.scrollIntoViewIfNeeded();
          await page.evaluate(() => new Promise((settled) => requestAnimationFrame(() => requestAnimationFrame(settled))));
          await info.click();
          await page.locator('.gaia-info-popover').getByRole('note').waitFor();
        },
      },
    ],
    exclus: {
      vide: noList,
      réussite: 'la reprise acceptée change l’espace et rouvre sa fiche dans son nouvel état : la vérification ne modifie aucun espace.',
      'accès retiré': sessionLapsed,
      'dialogue ouvert': 'la reprise se saisit dans la fiche, sans boîte de dialogue.',
    },
  },
  {
    nom: 'console catalogue',
    grandEcran: true,
    path: pageOf('catalogue'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: assignmentsShown },
      {
        // A singleton usage already has its one active assignment: the new one replaces it cleanly.
        etat: 'repos', variante: 'condensation déjà affectée',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('button', { name: 'Affecter un modèle' }).click();
          await page.getByRole('radio', { name: 'Condensation du contexte' }).press('Space');
          await page.getByText('Une seule affectation active pour cet usage\u00a0: la nouvelle affectation remplacera «\u00a0Condensation\u00a0».').waitFor();
        },
      },
      {
        etat: 'repos', variante: 'provisionnement non confirmé',
        path: pageOf('catalogue', enAttente),
        reached: (page) => unconfirmed(page, 'Routes IA'),
      },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { [`GET ${pageOf('catalogue')}?_rsc`]: held },
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('button', { name: 'Actualiser les affectations' }).click();
          await refreshing(page, 'Actualiser les affectations');
        },
      },
      {
        // An espace with no assignment yet shows Non affectée for each usage.
        etat: 'vide',
        espaceFictif: {
          'GET /api/inference/routes': answered(200, fournisseur.affectationsVides),
          'GET /api/inference/chat-catalogue': answered(200, fournisseur.reglagesChatVides),
        },
        async reached(page) {
          await page.getByRole('heading', { name: 'Routes IA', exact: true }).waitFor();
          await page.locator('.assignments-route-unassigned').filter({ hasText: 'Chat' }).getByText('Non affectée').waitFor();
          await page.locator('.assignments-route-unassigned').filter({ hasText: 'Condensation du contexte' }).getByText('Non affectée').waitFor();
          await page.locator('.assignments-route-unassigned').filter({ hasText: 'Mémoire persistante' }).getByText('Non affectée').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'nom en double',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('button', { name: 'Affecter un modèle' }).click();
          await page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' }).getByLabel('Nom de modèle affiché').fill('Good');
          await page.getByText('Ce nom est déjà utilisé par une autre affectation.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'affectations indisponibles',
        espaceFictif: {
          'GET /api/inference/routes': answered(503, { error: 'unavailable' }),
          'GET /api/inference/chat-catalogue': answered(503, { error: 'unavailable' }),
        },
        async reached(page) {
          await page.getByText('Affectations indisponibles.').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [`POST ${api}/assignments`]: held },
        async reached(page) {
          await assignmentPushed(page);
          await page.getByRole('button', { name: 'Affectation…' }).waitFor();
        },
      },
      {
        etat: 'réussite',
        reponses: { [`POST ${api}/assignments`]: answered(201, {}) },
        ...withKeptToast('Affectation poussée vers l’espace.', async (page) => {
          await assignmentPushed(page);
          await dialogLeft(page, page.getByRole('dialog'), page.getByRole('button', { name: 'Affecter un modèle' }));
        }),
      },
      {
        etat: 'menu ouvert', variante: 'modèle préenregistré',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('button', { name: 'Affecter un modèle' }).click();
          await page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' }).getByRole('button', { name: /Modèle préenregistré/ }).click();
          await page.getByRole('listbox').getByRole('option').first().waitFor();
        },
      },
      // A setting of the chat refused by the console (#315): its sentence under its group, which the form could
      // not show before.
      ...[
        ['descriptions refusées', 'descriptions', 'Chaque description compte au plus 300 caractères et nomme une affectation de chat.'],
        ['modèle par défaut refusé', 'defaultRouteId', 'Le modèle par défaut nomme une affectation de chat.'],
        ['secours refusés', 'fallbackOrder', 'L’ordre des secours nomme des affectations de chat distinctes.'],
      ].map(([variante, field, error]) => ({
        etat: 'erreur sous un champ', variante: `réglages du chat, ${variante}`,
        reponses: { [`POST ${api}/assignments/chat`]: answered(400, { error, field }) },
        async reached(page) {
          await chatSettingsShown(page);
          await hydrated(page, '.provider-assignments-form button[type="submit"]');
          await page.getByRole('button', { name: 'Enregistrer les réglages du chat' }).click();
          await page.getByText(error, { exact: true }).waitFor();
        },
      })),
      {
        // A save the console could not confirm (#354): « Réessayer », with its label, beside the save, reads the
        // page again.
        etat: 'erreur sous un champ', variante: 'réglages du chat, enregistrement non confirmé',
        reponses: { [`POST ${api}/assignments/chat`]: answered(503, '') },
        async reached(page) {
          await chatSettingsShown(page);
          await hydrated(page, '.provider-assignments-form button[type="submit"]');
          await page.getByRole('button', { name: 'Enregistrer les réglages du chat' }).click();
          await page.getByText('Réglages refusés. Actualisez avant de réessayer.', { exact: true }).waitFor();
          await page.locator('.provider-assignments-form').getByRole('button', { name: 'Réessayer', exact: true }).waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'réglages du chat',
        reponses: { [`POST ${api}/assignments/chat`]: answered(200, fournisseur.reglagesChat) },
        ...withKeptToast('Réglages du chat poussés vers l’espace.', async (page) => {
          await chatSettingsShown(page);
          await page.getByRole('button', { name: 'Enregistrer les réglages du chat' }).click();
        }),
      },
      {
        etat: 'dialogue ouvert', variante: 'modifier une affectation',
        async reached(page) {
          await assignmentsShown(page);
          await page.locator('.assignments-route-row', { hasText: 'Good' }).getByRole('button', { name: 'Modifier', exact: true }).click();
          await page.getByRole('heading', { name: 'Modifier l’affectation de chat' }).waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'prévisualiser un changement d’affectation',
        async reached(page) {
          await assignmentsShown(page);
          await page.locator('.assignments-route-row', { hasText: 'Good' }).getByRole('button', { name: 'Modifier', exact: true }).click();
          const dlg = page.getByRole('dialog');
          await dlg.getByLabel('Tarif d’entrée (crédits IA par million de tokens)').fill('250');
          await dlg.getByRole('button', { name: 'Prévisualiser le changement' }).click();
          await dlg.getByRole('heading', { name: 'Prévisualiser et approuver le changement' }).waitFor();
        },
      },
    ],
    exclus: {
      'accès retiré': sessionLapsed,
    },
  },
  {
    nom: 'console crédits',
    grandEcran: true,
    path: pageOf('credits'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: creditsShown },
      {
        // « Crédits IA » is the last tab: on a phone the row opens at its end (#364), its start fading.
        etat: 'repos', variante: 'onglets au bout', largeurs: [390],
        async reached(page) {
          await creditsShown(page);
          await tabsAt(page, 'bout');
        },
      },
      {
        etat: 'repos', variante: 'provisionnement non confirmé',
        path: pageOf('credits', enAttente),
        reached: (page) => unconfirmed(page, 'Crédits IA'),
      },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { [`GET ${pageOf('credits')}?_rsc`]: held },
        async reached(page) {
          await creditsShown(page);
          await page.getByRole('button', { name: 'Actualiser l’enveloppe' }).click();
          await refreshing(page, 'Actualiser l’enveloppe');
        },
      },
      {
        // An espace whose envelope Gaia has not set yet.
        etat: 'vide',
        espaceFictif: { 'GET /api/credits/provider': answered(200, fournisseur.sansCycle) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Configurer le premier cycle' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'montant',
        async reached(page) {
          await creditsShown(page);
          await page.getByRole('spinbutton', { name: 'Enveloppe récurrente (crédits)' }).fill('');
          await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
          await page.getByText('Saisissez un nombre entier de crédits dans les limites autorisées.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'crédits indisponibles',
        espaceFictif: { 'GET /api/credits/provider': answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText('Impossible de charger les crédits de cet espace.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [`POST ${api}/credits`]: held },
        async reached(page) {
          await adjusted(page);
          await page.getByRole('button', { name: 'Enregistrement…' }).waitFor();
        },
      },
      {
        etat: 'réussite',
        reponses: { [`POST ${api}/credits`]: answered(204) },
        ...withKeptToast('Modification enregistrée.', adjusted),
      },
    ],
    exclus: {
      'accès retiré': sessionLapsed,
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console service ia',
    grandEcran: true,
    path: '/service-ia',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: serviceIaShown },
      {
        etat: 'repos', variante: 'connexion ciblée',
        async reached(page) {
          await serviceIaShown(page);
          const domId = await connectionNamed(page, 'clé 2 · aucun espace').getAttribute('id');
          const connectionId = domId.replace(/^connexion-/, '');
          await page.goto(`${new URL(page.url()).origin}/service-ia?connexion=${encodeURIComponent(connectionId)}`);
          await page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByText('clé 2').waitFor();
          await page.getByRole('link', { name: 'Voir tout le registre' }).waitFor();
          await page.locator(`#${domId}[data-selected="true"]`).waitFor();
          await hydrated(page, '.service-ia-registry');
        },
      },
      {
        // A console that holds no service: its registry is empty.
        etat: 'vide',
        inventaire: 'vide',
        async reached(page) {
          await page.getByRole('heading', { name: 'Service IA', level: 1 }).waitFor();
          await page.getByText('Aucun service IA déclaré pour l’instant.').waitFor();
        },
      },
      {
        // The console refuses an endpoint that is not a public HTTPS address, under its field.
        etat: 'erreur sous un champ', variante: 'endpoint refusé',
        reponses: { 'POST /api/ai-services': answered(422, { error: 'L’endpoint d’un service IA doit être en HTTPS.', field: 'endpoint' }) },
        async reached(page) {
          await serviceDeclare(page);
          await page.getByText('L’endpoint d’un service IA doit être en HTTPS.').waitFor();
        },
      },
      {
        etat: 'attente', variante: 'déclaration',
        reponses: { 'POST /api/ai-services': held },
        async reached(page) {
          await serviceDeclare(page);
          await page.getByRole('button', { name: 'Déclaration…' }).waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'service déclaré',
        reponses: { 'POST /api/ai-services': answered(201, { id: 'f5a7b9c1d3e5f7a9b1c3d5e7', label: 'Service C', endpoint: 'https://service-c.example.test/v1' }) },
        ...withKeptToast('Service IA déclaré.', async (page) => {
          await serviceDeclare(page);
          await dialogLeft(page, page.getByRole('dialog'), page.getByRole('button', { name: 'Déclarer un service IA' }));
        }),
      },
      {
        // A connection asked for its models: those it discovered are offered, and those the operator
        // pre-registered are shown with what their service published.
        etat: 'repos', variante: 'modèles découverts',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteA1) },
        reached: modelesDecouverts,
      },
      {
        // A discovery that failed: nothing of what was discovered or pre-registered is erased, and the
        // model the last successful discovery no longer listed is flagged as disappeared.
        etat: 'erreur sous un champ', variante: 'découverte en panne',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteB1) },
        async reached(page) {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Découvrir les modèles de «\u00a0clé 1\u00a0»', exact: true }).nth(1).click();
          await page.getByText('Découverte impossible\u00a0: Le service a refusé la liste des modèles (HTTP 503).').waitFor();
          await page.getByText('flash-v4 a disparu du service le 2 décembre').waitFor();
        },
      },
      {
        // The console refuses a model this connection did not discover: nothing free is pre-registered.
        etat: 'erreur sous un champ', variante: 'modèle refusé',
        reponses: {
          'POST /api/ai-models/discovery': answered(200, decouverteA1),
          'POST /api/ai-models': answered(422, {
            error: 'Ce modèle n’a pas été découvert pour cette connexion\u00a0: choisissez un modèle que sa clé donne accès.', field: 'model',
          }),
        },
        async reached(page) {
          await modelRegister(page);
          await page.getByText('Ce modèle n’a pas été découvert pour cette connexion\u00a0: choisissez un modèle que sa clé donne accès.').waitFor();
        },
      },
      {
        // The discovery is asked, and held: nothing of what was discovered is erased meanwhile.
        etat: 'attente', variante: 'découverte',
        reponses: { 'POST /api/ai-models/discovery': held },
        async reached(page) {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Découvrir les modèles de «\u00a0clé 1\u00a0»', exact: true }).first().click();
          await page.getByRole('button', { name: 'Découverte…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'préenregistrement',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteA1), 'POST /api/ai-models': held },
        async reached(page) {
          await modelRegister(page);
          await page.getByRole('button', { name: 'Préenregistrement…' }).waitFor();
        },
      },
      {
        etat: 'réussite', variante: 'modèle préenregistré',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteA1), 'POST /api/ai-models': answered(201, fournisseur.modeleGamma) },
        async reached(page) {
          await modelRegister(page);
          await page.getByText('gamma-v1 préenregistré pour cette connexion.').waitFor();
        },
      },
      {
        // Beyond eight models discovered and not pre-registered, a field filters them: here, the deltas.
        etat: 'repos', variante: 'filtre des modèles découverts',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteNombreuse) },
        async reached(page) {
          const filter = await filtreDecouverts(page);
          await filter.fill('delta');
          await page.getByRole('button', { name: 'Préenregistrer delta-v2', exact: true }).waitFor();
          await page.getByRole('button', { name: 'Préenregistrer gamma-v1', exact: true }).waitFor({ state: 'detached' });
        },
      },
      {
        // A filter that keeps none of the models discovered says so in the table.
        etat: 'vide', variante: 'filtre sans résultat',
        reponses: { 'POST /api/ai-models/discovery': answered(200, decouverteNombreuse) },
        async reached(page) {
          const filter = await filtreDecouverts(page);
          await filter.fill('omega');
          await page.getByText('Aucun modèle découvert ne correspond à ce filtre.', { exact: true }).waitFor();
        },
      },
      {
        // A connection that pre-registers no model any more (memo-v1 deleted from A/clé 2): « Découvrir les
        // modèles » follows its empty line.
        etat: 'repos', variante: 'connexion sans modèle',
        reponses: { 'POST /api/ai-models/delete': answered(204) },
        async reached(page) {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Supprimer memo-v1', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await connectionNamed(page, 'clé 2 · aucun espace').getByText('Aucun modèle préenregistré.', { exact: true }).waitFor();
          // The model deleted, its button went with it.
          await dialogLeft(page, page.getByRole('dialog'), null);
          // Its confirmation leaves by itself: the state is the connection, not the toast.
          await page.locator('.gaia-action-toast').waitFor({ state: 'detached' });
        },
      },
      {
        // The deletion of a still-assigned model is refused: the dialog names the espaces concerned.
        etat: 'erreur sous un champ', variante: 'modèle encore affecté',
        reponses: { 'POST /api/ai-models/delete': refusSuppression(
          'Ce modèle préenregistré est encore affecté dans au moins un espace\u00a0: «\u00a0Cabinet des Alpes\u00a0» (cabinet-alpes), «\u00a0Rouge Conseil\u00a0» (rouge-conseil). Retirez d’abord ces affectations.') },
        async reached(page) {
          await modelDeleteAsked(page);
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await page.getByRole('dialog').getByText('Ce modèle préenregistré est encore affecté dans au moins un espace').waitFor();
        },
      },
      {
        // The deletion of a still-assigned connection is refused the same way.
        etat: 'erreur sous un champ', variante: 'connexion encore affectée',
        reponses: { 'POST /api/ai-services/connections/delete': refusSuppression(
          'Cette connexion d’inférence est encore affectée dans au moins un espace\u00a0: «\u00a0Cabinet des Alpes\u00a0» (cabinet-alpes), «\u00a0Rouge Conseil\u00a0» (rouge-conseil). Retirez d’abord ces affectations.') },
        async reached(page) {
          await connectionDeleteAsked(page);
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await page.getByRole('dialog').getByText('Cette connexion d’inférence est encore affectée dans au moins un espace').waitFor();
        },
      },
      {
        // The deletion asked, and held: nothing is removed meanwhile.
        etat: 'attente', variante: 'suppression',
        reponses: { 'POST /api/ai-models/delete': held },
        async reached(page) {
          await modelDeleteAsked(page);
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await page.getByRole('button', { name: 'Suppression…' }).waitFor();
        },
      },
      {
        // A model no space uses is deleted: it leaves the registry, the assignments of others never move.
        etat: 'réussite', variante: 'modèle supprimé',
        reponses: { 'POST /api/ai-models/delete': answered(204) },
        ...withKeptToast('Modèle préenregistré supprimé.', async (page) => {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Supprimer memo-v1', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await dialogLeft(page, page.getByRole('dialog'), null);
        }),
      },
      {
        // A connection no space uses is deleted, with the models pre-registered through it.
        etat: 'réussite', variante: 'connexion supprimée',
        reponses: { 'POST /api/ai-services/connections/delete': answered(204) },
        ...withKeptToast('Connexion d’inférence supprimée.', async (page) => {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Actions de la connexion «\u00a0clé 2\u00a0»', exact: true }).click();
          await page.getByRole('menuitem', { name: 'Supprimer la connexion «\u00a0clé 2\u00a0»', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
          await dialogLeft(page, page.getByRole('dialog'), null);
        }),
      },
      {
        // A connection disabled in an emergency (A/clé 2, which no espace uses): its encadré says since when new
        // calls are blocked, and its menu no longer offers to disable it. The console answers with the connection
        // the form names.
        etat: 'repos', variante: 'connexion désactivée en urgence',
        reponses: {
          'POST /api/ai-services/connections/disable': answered(200, (_, { body }) => ({
            connection: { ...fournisseur.registreServices[0].connections[1], id: body.connectionId, disabledAt: '2026-12-03T10:00:00.000Z' },
            confirmed: true, results: [],
          })),
        },
        async reached(page) {
          await serviceIaShown(page);
          const actions = page.getByRole('button', { name: 'Actions de la connexion «\u00a0clé 2\u00a0»', exact: true });
          await actions.click();
          await page.getByRole('menuitem', { name: 'Désactiver en urgence', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Confirmer la coupure d’urgence', exact: true }).click();
          await connectionNamed(page, 'clé 2 · aucun espace').getByText(/^Connexion désactivée en urgence depuis le .+\s: nouveaux appels bloqués\.$/).waitFor();
          await dialogLeft(page, page.getByRole('dialog'), null);
          // Its confirmation leaves by itself: the state is the connection, not the toast.
          await page.locator('.gaia-action-toast').waitFor({ state: 'detached' });
        },
      },
      {
        etat: 'menu ouvert', variante: 'actions de connexion',
        async reached(page) {
          await serviceIaShown(page);
          await page.getByRole('button', { name: 'Actions de la connexion «\u00a0clé 1\u00a0»', exact: true }).first().click();
          await page.getByRole('menuitem', { name: 'Désactiver en urgence', exact: true }).waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'suppression d’un modèle',
        reached: modelDeleteAsked,
      },
      {
        etat: 'dialogue ouvert', variante: 'remplacer la clé (connexion utilisée)',
        reached: keyReplaceUsedAsked,
      },
      {
        etat: 'dialogue ouvert', variante: 'remplacer la clé (connexion inutilisée)',
        reached: keyReplaceUnusedAsked,
      },
    ],
    exclus: {
      chargement: serverRendered,
      'accès retiré': sessionLapsed,
    },
  },
  {
    // The avis d'utilisateur of every espace whose provisioning is confirmed, read at each display: fictitious
    // people and messages (console.mjs).
    nom: 'console avis',
    grandEcran: true,
    path: '/avis',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: feedbackListed },
      {
        // « Actualiser les avis » reads the espaces again: the answer held, the list stays on screen.
        etat: 'chargement', variante: 'actualisation',
        reponses: { 'GET /avis?_rsc': held },
        async reached(page) {
          await feedbackListed(page);
          await page.getByRole('button', { name: 'Actualiser les avis' }).click();
          await refreshing(page, 'Actualiser les avis');
          await page.getByText('5 avis.', { exact: true }).waitFor();
        },
      },
      {
        // One espace does not answer: a grey line names it, and the avis of the others stay.
        etat: 'erreur sous un champ', variante: 'espace sans réponse',
        espaceFictif: { [`GET /api/feedback/provider @${transmis.slug}`]: answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText(`${transmis.nom} n’a pas répondu\u00a0: ses avis ne sont pas affichés.`, { exact: true }).waitFor();
          await page.getByText('2 avis.', { exact: true }).waitFor();
        },
      },
      {
        // No espace answers: all are named, and nothing says that there is no avis.
        etat: 'erreur sous un champ', variante: 'aucun espace ne répond',
        espaceFictif: { 'GET /api/feedback/provider': answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText(/^.+, .+ et .+ n’ont pas répondu\s: leurs avis ne sont pas affichés\.$/).waitFor();
          await page.getByRole('button', { name: 'Actualiser les avis' }).waitFor();
          await page.getByText('Aucun avis pour l’instant.', { exact: true }).waitFor({ state: 'detached' });
        },
      },
      {
        etat: 'vide',
        espaceFictif: { 'GET /api/feedback/provider': answered(200, fournisseur.aucunAvis) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Avis', level: 1 }).waitFor();
          await page.getByText('Aucun avis pour l’instant.', { exact: true }).waitFor();
          await page.getByRole('button', { name: 'Actualiser les avis' }).waitFor();
        },
      },
      {
        // The ⓘ of the page, pinned open by a click: its explanation floats beside the title.
        etat: 'menu ouvert', variante: 'informations',
        async reached(page) {
          await feedbackListed(page);
          await hydrated(page, '.gaia-info-button');
          await page.getByRole('button', { name: 'Informations sur Avis' }).click();
          await page.locator('.gaia-info-popover').getByRole('note').waitFor();
        },
      },
    ],
    exclus: {
      attente: 'rien ne s’y enregistre : les avis se lisent seulement.',
      réussite: 'aucune action ne s’y fait.',
      'accès retiré': sessionLapsed,
      'dialogue ouvert': noDialog,
    },
  },
  {
    // An unknown address (app/not-found.tsx), in the frame of the console, or an espace that does not exist.
    nom: 'console page introuvable',
    grandEcran: true,
    path: '/adresse-inconnue',
    session: 'fournisseur',
    statut: 404,
    etats: [
      { etat: 'repos', reached: notFoundShown },
      { etat: 'repos', variante: 'espace inexistant', path: '/workspaces/espace-inexistant/access', reached: notFoundShown },
    ],
    exclus: {
      chargement: serverRendered,
      attente: 'rien ne s’y enregistre : un lien ramène aux espaces.',
      'erreur sous un champ': 'aucun champ ne s’y remplit.',
      vide: noList,
      réussite: 'aucune action ne s’y fait.',
      'accès retiré': 'sans session, une adresse inconnue mène à l’écran de connexion, vérifié dans son état « repos ».',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    // An unforeseen error (app/error.tsx): a card in the middle, without the sidebar. The apparence an espace
    // answers without its fields makes the fiche fail as it shows it.
    nom: 'console indisponible',
    grandEcran: true,
    path: pageOf('branding'),
    session: 'fournisseur',
    // As « console apparence »: the read of the apparence holds the lock of the espace in the console process.
    serie: true,
    etats: [
      {
        etat: 'repos',
        reponses: { [`POST ${api}/branding/verify`]: answered(200, {}) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Console indisponible', level: 1 }).waitFor();
          await hydrated(page, '.gaia-panel button');
        },
      },
    ],
    exclus: {
      chargement: 'l’écran remplace la page qui a échoué : il n’attend rien.',
      attente: 'rien ne s’y enregistre : « Réessayer » recharge la page.',
      'erreur sous un champ': 'aucun champ ne s’y remplit.',
      vide: noList,
      réussite: 'aucune action ne s’y fait.',
      'accès retiré': 'l’écran ne lit aucune session : il remplace la page qui a échoué.',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
];
