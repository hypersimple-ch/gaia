// The screens of the console fournisseur the rendered design check opens, each in every state it can take,
// as screens.mjs lists those of the espace d'entreprise, and read the same way (planOf).
//
// The console runs with a disposable state (disposable-console.mjs), signed in as the fournisseur
// (`session: 'fournisseur'`), with the inventory of console.mjs; a state that names `inventaire: 'vide'` is
// shown in a second console, which lists no espace. The console reads each espace from its server: what a
// fictitious espace answers it for the time of one state is named in `espaceFictif`, in the form of
// `reponses` (see answers.mjs); by default, it answers what console.mjs describes. As for the espace, a state
// changes nothing: the browser holds or answers every request that would change the console, and the
// command refuses the others, but for the reads the console makes with POST (consoleReaders).
import { answered, held, kept } from './answers.mjs';
import * as fournisseur from './console.mjs';

// Who a console screen can be shown to, signed in.
export const consoleSessions = ['fournisseur'];

const { espaceOuvert } = fournisseur;
const espaceDe = (suivi) => fournisseur.inventaire.find((espace) => espace.suivi === suivi);
const enAttente = espaceDe('Invitation non confirmée');
const enEchec = espaceDe('Échec du déploiement');

// The pages and interfaces of the espace whose tabs are opened.
const pageOf = (tab) => `/workspaces/${espaceOuvert.slug}/${tab}`;
const api = `/api/workspaces/${espaceOuvert.slug}`;

// The requests that read, though they are POST: the apparence, which the console reconciles as it reads it,
// and the invitation link, which it only shows.
export const consoleReaders = [`${api}/branding/verify`, `${api}/invitation/handoff`];

// The address of the fournisseur as the connexion screen is given it; any valid address shows the next step.
const adresse = 'exploitation@example.test';

// A server-rendered page once React has hydrated this element: before, a click submits the native form or
// does nothing.
const hydrated = (page, selector) => page.waitForFunction((selector) => {
  const element = document.querySelector(selector);
  return element !== null && Object.keys(element).some((key) => key.startsWith('__reactProps$'));
}, selector);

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

// The connexion screen at its second step.
async function passwordStep(page) {
  await addressStep(page);
  await page.getByLabel('Adresse e-mail').fill(adresse);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor();
}

// The row of an espace in the list.
const row = (page, espace) => page.getByRole('row').filter({ hasText: espace.nom });

// The list of espaces, each with its follow-up, once React has hydrated its actions.
async function listed(page) {
  await page.getByRole('heading', { name: 'Espaces', level: 1 }).waitFor();
  for (const espace of fournisseur.inventaire) await row(page, espace).getByText(espace.suivi, { exact: true }).waitFor();
  await page.locator('.inventory-more--ready').first().waitFor();
}

// The action menu of an espace, opened, then one of its items.
async function actionMenu(page, espace, item) {
  await listed(page);
  await row(page, espace).getByRole('button', { name: `Autres actions : ${espace.nom}` }).click();
  const menu = page.getByRole('menu');
  await menu.waitFor();
  if (item) await menu.getByRole('menuitem', { name: item, exact: true }).click();
}

// A dialog of the list, open, by its title.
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

// The dialog that renews the link, from the action menu.
async function reissueDialog(page) {
  await actionMenu(page, espaceOuvert, 'Renouveler le lien…');
  return dialog(page, 'Renouveler la première invitation ?');
}

// The dialog that corrects the address, from the action menu.
async function emailDialog(page) {
  await actionMenu(page, espaceOuvert, 'Corriger l’adresse e-mail…');
  return dialog(page, 'Corriger l’adresse e-mail');
}

// The dialog in which the fournisseur gives the deployment of an espace whose deployment failed.
async function recoveryDialog(page) {
  await listed(page);
  await row(page, enEchec).getByRole('button', { name: 'Renseigner le déploiement vérifié…' }).click();
  return dialog(page, 'Renseigner le déploiement vérifié');
}

// The new espace form, once React has hydrated it.
async function newForm(page) {
  await page.getByRole('heading', { name: 'Nouvel espace', level: 1 }).waitFor();
  await hydrated(page, '.workspace-create-form');
}

// The new espace form, filled in and submitted.
async function created(page) {
  await newForm(page);
  await page.getByLabel('Identifiant de l’espace').fill('atelier-neuchatel');
  await page.getByLabel('Nom de l’entreprise').fill('Atelier de Neuchâtel');
  await page.getByLabel('Adresse e-mail').fill('direction@atelier-neuchatel.example.test');
  await page.getByRole('button', { name: 'Créer l’espace' }).click();
}

// The apparence of the espace, read.
async function brandingShown(page) {
  await page.getByRole('heading', { name: 'Réglages de l’espace' }).waitFor();
  await page.getByRole('heading', { name: 'Aperçu de l’apparence enregistrée' }).waitFor();
}

// The catalogue of the espace, its models shown.
async function catalogueShown(page) {
  await page.getByRole('heading', { name: 'Modèles accessibles aux collaborateurs' }).waitFor();
  await page.getByRole('group', { name: 'Modèle 2' }).waitFor();
  await hydrated(page, '.provider-catalogue-form');
}

// The catalogue approved, its approval ticked and sent.
async function approved(page) {
  await catalogueShown(page);
  await page.getByRole('checkbox', { name: /^J’approuve explicitement/ }).press('Space');
  await page.getByRole('button', { name: 'Approuver le catalogue' }).click();
}

// The credits of the espace, their cycle shown.
async function creditsShown(page) {
  await page.getByRole('heading', { name: 'Enveloppe actuelle et renouvellement' }).waitFor();
  await page.getByRole('heading', { name: 'Ajuster l’enveloppe' }).waitFor();
  await hydrated(page, '.provider-credit-form');
}

// The adjustment of the envelope, with its reason, sent.
async function adjusted(page) {
  await creditsShown(page);
  await page.getByLabel('Motif de l’ajustement (obligatoire)').fill('Vérification du design');
  await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
}

// The Google login of the espace, read, enabled.
async function googleShown(page) {
  await page.getByText('Connexion Google : Activée').waitFor();
  await hydrated(page, '.provider-form-actions button');
}

// The dialog that confirms disabling the Google login.
async function disableDialog(page) {
  await googleShown(page);
  await page.getByRole('button', { name: 'Désactiver la connexion Google' }).click();
  return dialog(page, 'Désactiver la connexion Google ?');
}

// The Google login disabled, confirmed in its dialog.
async function disabled(page) {
  const shown = await disableDialog(page);
  await shown.getByRole('button', { name: 'Désactiver', exact: true }).click();
  return shown;
}

const noDialog = 'aucune boîte de dialogue ne s’y ouvre.';
const noMenu = 'aucun menu ne s’y ouvre.';
const noList = 'aucune liste ne s’y affiche.';
const serverRendered = 'l’écran arrive complet du serveur : le navigateur n’attend aucune réponse pour l’afficher.';
const sessionLapsed = 'une session expirée ramène à l’écran de connexion, vérifiée dans son état « repos ».';

// The common registry of AI services (« Modèles »), its services and their connections shown. A console
// asks no discovery of its own: its endpoints are fictitious, and the states below give it the answers of
// the services, as the browser does for the fictitious espaces.
async function modelesShown(page) {
  await page.getByRole('heading', { name: 'Modèles', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Service A', level: 2 }).waitFor();
  await page.getByRole('heading', { name: 'Service B', level: 2 }).waitFor();
  await page.getByText('clé 2', { exact: true }).waitFor();
  await page.getByText('Aucun modèle découvert pour cette connexion.').first().waitFor();
  await hydrated(page, '.modeles-registry');
}

// The connection A/clé 1 asked for the models its key gives access to: alpha-v2 and beta-v3 are
// pre-registered, gamma-v1 is discovered and offered, and a price the service does not publish is said so.
async function modelesDecouverts(page) {
  await modelesShown(page);
  await page.getByRole('button', { name: 'Découvrir les modèles de « clé 1 »', exact: true }).first().click();
  await page.getByRole('button', { name: 'Préenregistrer gamma-v1' }).waitFor();
  await page.getByText('Prix publié : non communiqué').first().waitFor();
}

// The model A/clé 1 discovered and did not pre-register yet: its pre-registration asked.
async function modelRegister(page) {
  await modelesDecouverts(page);
  await page.getByRole('button', { name: 'Préenregistrer gamma-v1' }).click();
}

const decouverteA1 = fournisseur.reponseDecouverte(fournisseur.registreModeles[0].connectionId);
const decouverteB1 = fournisseur.reponseDecouverte(fournisseur.registreModeles[2].connectionId);

// A service declared in the registry: its form filled in and sent.
async function serviceDeclare(page) {
  await modelesShown(page);
  await page.getByLabel('Nom du service').fill('Service C');
  await page.getByLabel('Endpoint HTTPS public').fill('https://service-c.example.test/v1');
  await page.getByRole('button', { name: 'Déclarer le service' }).click();
}

// The deletion of the pre-registered model alpha-v2 asked: its confirmation dialog open.
async function modelDeleteAsked(page) {
  await modelesShown(page);
  await page.getByRole('button', { name: 'Supprimer alpha-v2', exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Supprimer ce modèle préenregistré ?' }).waitFor();
}

// The deletion of the connection A/clé 1 asked: its confirmation dialog open.
async function connectionDeleteAsked(page) {
  await modelesShown(page);
  await page.getByRole('button', { name: 'Supprimer la connexion « clé 1 »', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Supprimer cette connexion d’inférence ?' }).waitFor();
}

// The refusal of a deletion still assigned: the espaces concerned are named in the dialog.
const refusSuppression = (error) => answered(409, {
  error,
  spaces: [{ slug: 'cabinet-alpes', name: 'Cabinet des Alpes' }, { slug: 'rouge-conseil', name: 'Rouge Conseil' }],
});

// The assignments of the espace, its current assignments shown and the selector hydrated.
async function assignmentsShown(page) {
  await page.getByRole('heading', { name: 'Affecter un modèle préenregistré à un usage' }).waitFor();
  await page.locator('.assignments-current').getByText('Good', { exact: true }).waitFor();
  await hydrated(page, '.provider-assignments-form');
}

// The conversational settings of the chat assignments (ticket #213): descriptions, default and reserves.
async function chatSettingsShown(page) {
  await assignmentsShown(page);
  await page.getByRole('heading', { name: 'Réglages du chat de l’espace' }).waitFor();
  await page.getByLabel('Description de Good').waitFor();
}

// The new assignment filled in: an exact pre-registered model chosen, a local name and two tariffs, sent.
async function assignmentPushed(page) {
  await assignmentsShown(page);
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
    ],
    exclus: {
      chargement: serverRendered,
      vide: noList,
      réussite: 'la connexion ouvre la liste des espaces, vérifiée dans son état « repos ».',
      'accès retiré': 'personne n’y est encore connecté : il n’y a pas d’accès à retirer.',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console espaces',
    path: '/',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: listed },
      {
        etat: 'repos', variante: 'à traiter',
        path: '/?vue=a-traiter',
        async reached(page) {
          await page.getByRole('link', { name: /^À traiter/ }).and(page.locator('[aria-current="page"]')).waitFor();
          await row(page, espaceOuvert).waitFor();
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
        etat: 'erreur sous un champ', variante: 'adresse e-mail',
        async reached(page) {
          const shown = await emailDialog(page);
          await shown.getByRole('button', { name: 'Corriger et créer un nouveau lien' }).click();
          await shown.getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'déploiement vérifié',
        async reached(page) {
          const shown = await recoveryDialog(page);
          await shown.getByRole('button', { name: 'Reprendre sur l’instance vérifiée' }).click();
          await shown.getByText('Saisissez une origine HTTPS valide.').waitFor();
          await shown.getByText('Saisissez le secret de provisionnement.').waitFor();
        },
      },
      {
        // The list after the console refused a recovery, as it comes back from it.
        etat: 'erreur sous un champ', variante: 'reprise refusée',
        path: `/?reprise=recover#espace-${enEchec.slug}`,
        async reached(page) {
          await listed(page);
          await page.getByText('Vérifiez l’origine HTTPS et le secret de provisionnement, puis réessayez.').waitFor();
        },
      },
      {
        etat: 'attente', variante: 'reprise de l’invitation',
        // A native form: its request kept, the page stays as it shows itself once submitted.
        reponses: { [`POST /api/workspaces/${enAttente.slug}/recovery`]: kept },
        async reached(page) {
          await listed(page);
          await row(page, enAttente).getByRole('button', { name: 'Reprendre l’invitation' }).click();
          await row(page, enAttente).getByRole('button', { name: 'Reprise en cours…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'renouvellement du lien',
        reponses: { [`POST ${api}/invitation/reissue`]: held },
        async reached(page) {
          const shown = await reissueDialog(page);
          await shown.getByRole('button', { name: 'Renouveler le lien' }).click();
          await shown.getByRole('button', { name: 'Opération en cours…' }).waitFor();
        },
      },
      {
        etat: 'attente', variante: 'déploiement vérifié',
        reponses: { [`POST /api/workspaces/${enEchec.slug}/recovery`]: kept },
        async reached(page) {
          const shown = await recoveryDialog(page);
          await shown.getByLabel('Origine HTTPS confirmée').fill(`https://${enEchec.slug}.localhost`);
          await shown.getByLabel('Secret de provisionnement').fill('secret-de-provisionnement-fictif');
          await shown.getByRole('button', { name: 'Reprendre sur l’instance vérifiée' }).click();
          await shown.getByRole('button', { name: 'Reprise en cours…' }).waitFor();
        },
      },
      {
        // The link copied: the browser lets the page write to its clipboard.
        etat: 'réussite', variante: 'lien copié',
        async reached(page) {
          const shown = await invitationShown(page);
          await shown.getByRole('button', { name: 'Copier le lien' }).click();
          await shown.getByText('Lien copié.', { exact: true }).waitFor();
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
      { etat: 'dialogue ouvert', variante: 'renouveler le lien', reached: reissueDialog },
      { etat: 'dialogue ouvert', variante: 'corriger l’adresse e-mail', reached: emailDialog },
      { etat: 'dialogue ouvert', variante: 'déploiement vérifié', reached: recoveryDialog },
      {
        etat: 'dialogue ouvert', variante: 'secret de provisionnement',
        async reached(page) {
          await actionMenu(page, enAttente, 'Corriger le secret de provisionnement…');
          await dialog(page, 'Corriger le secret de provisionnement');
        },
      },
      {
        etat: 'menu ouvert', variante: 'autres actions',
        async reached(page) {
          await actionMenu(page, espaceOuvert);
          await page.getByRole('menuitem', { name: 'Catalogue IA' }).waitFor();
        },
      },
    ],
    exclus: {},
  },
  {
    nom: 'console nouvel espace',
    path: '/workspaces/new',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: newForm },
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
    path: pageOf('branding'),
    session: 'fournisseur',
    etats: [
      {
        etat: 'chargement',
        reponses: { [`POST ${api}/branding/verify`]: held },
        async reached(page) {
          await page.getByRole('button', { name: 'Chargement de l’apparence…' }).waitFor();
        },
      },
      { etat: 'repos', reached: brandingShown },
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          await brandingShown(page);
          await page.getByLabel('Nom affiché').fill('');
          await page.getByLabel('Couleur des actions').fill('bleu');
          await page.getByRole('button', { name: 'Enregistrer l’apparence' }).click();
          await page.getByText('Saisissez le nom affiché.').waitFor();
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
        // The apparence read again, as the espace confirms it.
        etat: 'réussite',
        ...withKeptToast('Apparence confirmée', async (page) => {
          await brandingShown(page);
          await page.getByRole('button', { name: 'Vérifier l’apparence' }).click();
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
    nom: 'console catalogue',
    path: pageOf('catalogue'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: catalogueShown },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { [`GET ${pageOf('catalogue')}?_rsc`]: held },
        async reached(page) {
          await catalogueShown(page);
          await page.getByRole('button', { name: 'Actualiser le catalogue' }).click();
          await refreshing(page, 'Actualiser le catalogue');
        },
      },
      {
        etat: 'vide',
        espaceFictif: { 'GET /api/models/catalogue': answered(200, fournisseur.catalogueVide) },
        async reached(page) {
          await page.getByText('Aucune route qualifiée pour cet environnement. Le catalogue actif est vide.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'nom en double',
        async reached(page) {
          await catalogueShown(page);
          await page.getByRole('group', { name: 'Modèle 2' }).getByLabel('Nom affiché').fill(fournisseur.catalogue.defaultName);
          await page.getByText('Ce nom est déjà utilisé par un autre modèle.').first().waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'catalogue indisponible',
        espaceFictif: { 'GET /api/models/catalogue': answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText('Catalogue indisponible.').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { [`POST ${api}/catalogue`]: held },
        async reached(page) {
          await approved(page);
          await page.getByRole('button', { name: 'Approbation…' }).waitFor();
        },
      },
      {
        etat: 'réussite',
        reponses: { [`POST ${api}/catalogue`]: answered(204) },
        ...withKeptToast('Catalogue approuvé.', approved),
      },
      {
        etat: 'menu ouvert', variante: 'route',
        async reached(page) {
          await catalogueShown(page);
          await page.getByRole('group', { name: 'Modèle 1' }).getByRole('button', { name: /Route approuvable/ }).click();
          await page.getByRole('listbox').getByRole('option').first().waitFor();
        },
      },
    ],
    exclus: {
      'accès retiré': sessionLapsed,
      'dialogue ouvert': noDialog,
    },
  },
  {
    nom: 'console crédits',
    path: pageOf('credits'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: creditsShown },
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
        etat: 'erreur sous un champ', variante: 'motif',
        async reached(page) {
          await creditsShown(page);
          await page.getByRole('button', { name: 'Appliquer l’ajustement' }).click();
          await page.getByText('Indiquez un motif.').waitFor();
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
    nom: 'console connexion Google',
    path: pageOf('google-login'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: googleShown },
      {
        etat: 'repos', variante: 'désactivée',
        espaceFictif: { 'GET /api/auth/google/setting': answered(200, fournisseur.connexionGoogleDesactivee) },
        async reached(page) {
          await page.getByText('Connexion Google : Désactivée').waitFor();
          await hydrated(page, '.provider-form-actions button');
        },
      },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { [`GET ${pageOf('google-login')}?_rsc`]: held },
        async reached(page) {
          await googleShown(page);
          await page.getByRole('button', { name: 'Actualiser la connexion Google' }).click();
          await refreshing(page, 'Actualiser la connexion Google');
        },
      },
      {
        // The espace does not answer: the console cannot tell the state of its Google login.
        etat: 'erreur sous un champ', variante: 'état indisponible',
        espaceFictif: { 'GET /api/auth/google/setting': answered(503, { error: 'unavailable' }) },
        async reached(page) {
          await page.getByText('Connexion Google : État indisponible').waitFor();
          await page.getByRole('button', { name: 'Réessayer' }).waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'modification non confirmée',
        reponses: { [`POST ${api}/google-login`]: answered(503, {}) },
        async reached(page) {
          await disabled(page);
          await page.locator('.gaia-action-toast').filter({ hasText: 'Impossible de confirmer la modification.' }).waitFor();
        },
      },
      { etat: 'dialogue ouvert', variante: 'désactiver', reached: disableDialog },
      {
        etat: 'attente',
        reponses: { [`POST ${api}/google-login`]: held },
        async reached(page) {
          const shown = await disabled(page);
          await shown.getByRole('button', { name: 'Désactivation…' }).waitFor();
        },
      },
      {
        // The espace confirms the change: the next revision, disabled.
        etat: 'réussite',
        reponses: { [`POST ${api}/google-login`]: answered(200, { google: false, revision: fournisseur.connexionGoogle.revision + 1 }) },
        async reached(page) {
          await disabled(page);
          await page.getByText('Connexion Google : Désactivée').waitFor();
          await page.getByRole('dialog').waitFor({ state: 'detached' });
        },
      },
    ],
    exclus: {
      vide: noList,
      'accès retiré': sessionLapsed,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console modèles',
    path: '/modeles',
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: modelesShown },
      {
        // A console that holds no service: its registry is empty.
        etat: 'vide',
        inventaire: 'vide',
        async reached(page) {
          await page.getByRole('heading', { name: 'Modèles', level: 1 }).waitFor();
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
        ...withKeptToast('Service IA déclaré.', serviceDeclare),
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
          await modelesShown(page);
          await page.getByRole('button', { name: 'Découvrir les modèles de « clé 1 »', exact: true }).nth(1).click();
          await page.getByText('Découverte impossible : Le service a refusé la liste des modèles (HTTP 503).').waitFor();
          await page.getByText('Disparu du service depuis le').waitFor();
        },
      },
      {
        // The console refuses a model this connection did not discover: nothing free is pre-registered.
        etat: 'erreur sous un champ', variante: 'modèle refusé',
        reponses: {
          'POST /api/ai-models/discovery': answered(200, decouverteA1),
          'POST /api/ai-models': answered(422, {
            error: 'Ce modèle n’a pas été découvert pour cette connexion : choisissez un modèle que sa clé donne accès.', field: 'model',
          }),
        },
        async reached(page) {
          await modelRegister(page);
          await page.getByText('Ce modèle n’a pas été découvert pour cette connexion : choisissez un modèle que sa clé donne accès.').waitFor();
        },
      },
      {
        // The discovery is asked, and held: nothing of what was discovered is erased meanwhile.
        etat: 'attente', variante: 'découverte',
        reponses: { 'POST /api/ai-models/discovery': held },
        async reached(page) {
          await modelesShown(page);
          await page.getByRole('button', { name: 'Découvrir les modèles de « clé 1 »', exact: true }).first().click();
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
        // The espaces concerned are shown for each connection and each pre-registered model; a model or a
        // connection no assignment uses says so.
        etat: 'repos', variante: 'espaces concernés',
        async reached(page) {
          await modelesShown(page);
          await page.getByText('Espaces concernés :').first().waitFor();
          await page.getByText('Aucun espace concerné : aucune affectation ne l’utilise.').first().waitFor();
        },
      },
      {
        // The deletion of a still-assigned model is refused: the dialog names the espaces concerned.
        etat: 'erreur sous un champ', variante: 'modèle encore affecté',
        reponses: { 'POST /api/ai-models/delete': refusSuppression(
          'Ce modèle préenregistré est encore affecté dans au moins un espace : « Cabinet des Alpes » (cabinet-alpes), « Rouge Conseil » (rouge-conseil). Retirez d’abord ces affectations.') },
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
          'Cette connexion d’inférence est encore affectée dans au moins un espace : « Cabinet des Alpes » (cabinet-alpes), « Rouge Conseil » (rouge-conseil). Retirez d’abord ces affectations.') },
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
          await modelesShown(page);
          await page.getByRole('button', { name: 'Supprimer memo-v1', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
        }),
      },
      {
        // A connection no space uses is deleted, with the models pre-registered through it.
        etat: 'réussite', variante: 'connexion supprimée',
        reponses: { 'POST /api/ai-services/connections/delete': answered(204) },
        ...withKeptToast('Connexion d’inférence supprimée.', async (page) => {
          await modelesShown(page);
          await page.getByRole('button', { name: 'Supprimer la connexion « clé 2 »', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
        }),
      },
      {
        etat: 'dialogue ouvert', variante: 'suppression d’un modèle',
        reached: modelDeleteAsked,
      },
    ],
    exclus: {
      chargement: serverRendered,
      'accès retiré': sessionLapsed,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'console affectations',
    path: pageOf('assignments'),
    session: 'fournisseur',
    etats: [
      { etat: 'repos', reached: assignmentsShown },
      {
        etat: 'chargement', variante: 'actualisation',
        reponses: { [`GET ${pageOf('assignments')}?_rsc`]: held },
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('button', { name: 'Actualiser les affectations' }).click();
          await refreshing(page, 'Actualiser les affectations');
        },
      },
      {
        // An espace with no assignment yet.
        etat: 'vide',
        espaceFictif: {
          'GET /api/inference/routes': answered(200, { routes: fournisseur.affectationsVides }),
          'GET /api/inference/chat-catalogue': answered(200, fournisseur.reglagesChatVides),
        },
        async reached(page) {
          await page.getByText('Aucune affectation de chat pour cet espace.').waitFor();
          await page.getByText('Aucune affectation de condensation du contexte pour cet espace.').waitFor();
          await page.getByText('Aucune affectation de mémoire persistante pour cet espace.').waitFor();
        },
      },
      {
        etat: 'erreur sous un champ', variante: 'nom en double',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' }).getByLabel('Nom de modèle affiché').fill('Good');
          await page.getByText('Ce nom est déjà utilisé par une autre affectation.').waitFor();
        },
      },
      {
        // A singleton usage already has its one active assignment: the new one replaces it cleanly.
        etat: 'repos', variante: 'condensation déjà affectée',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('radio', { name: 'Condensation du contexte' }).press('Space');
          await page.getByText('Une seule affectation active pour cet usage : la nouvelle affectation remplacera « Condensation ».').waitFor();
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
        ...withKeptToast('Affectation poussée vers l’espace.', assignmentPushed),
      },
      {
        etat: 'menu ouvert', variante: 'modèle préenregistré',
        async reached(page) {
          await assignmentsShown(page);
          await page.getByRole('form', { name: 'Affecter un modèle préenregistré à un usage' }).getByRole('button', { name: /Modèle préenregistré/ }).click();
          await page.getByRole('listbox').getByRole('option').first().waitFor();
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
          await chatSettingsShown(page);
          await page.getByRole('button', { name: 'Modifier l’affectation Good' }).click();
          await page.getByRole('heading', { name: 'Modifier l’affectation de chat' }).waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'prévisualiser un changement d’affectation',
        async reached(page) {
          await chatSettingsShown(page);
          await page.getByRole('button', { name: 'Modifier l’affectation Good' }).click();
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
];
