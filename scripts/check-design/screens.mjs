// The screens of the application the rendered design check opens, outside the private chat, each in every
// state it can take. Adding a screen or a state is adding an entry here.
//
// Each screen names its address, whether it needs the administrateur d'entreprise's session, the states it
// is shown in and, for each of the nine states it does not take, why. Each state says how a user brings the
// screen there (`reached`, which also waits for what shows the state) and which requests the browser answers
// in place of the espace (`reponses`, see answers.mjs). A state never changes the espace d'entreprise: the
// command refuses any other request that would. So every state starts from the same espace, prepared once,
// and the order of this list does not matter.
//
// The prepared espace (`espace`): the administrateur d'entreprise admin@example.test, signed in; Google
// sign-in enabled; a credit cycle in which the administrateur has a budget; a pending invitation for
// ada@example.test, the one the invitation screen opens (`espace.invitation`); and the answers of the
// administration interfaces for that espace (`espace.donnees`: users, credits, journal).
import { answered, held } from './answers.mjs';

// Every state a screen can take.
export const states = ['repos', 'chargement', 'attente', 'erreur sous un champ', 'vide', 'réussite', 'accès retiré',
  'dialogue ouvert', 'menu ouvert'];

// How a state is named, with its variant if it has one: « erreur sous un champ, adresse ».
export const stateLabel = ({ etat, variante }) => (variante ? `${etat}, ${variante}` : etat);

// A list of screens that cannot be followed: the check stops in every mode rather than leave a gap.
export class ScreenListError extends Error {}

// The renders of a list of screens, one per state and variant, each with its screen's name, its address
// (the state's own, if it has one) and its session. A screen must account for each of the nine states once: shown in it, or left out with a reason.
export function planOf(list) {
  const fail = (message) => { throw new ScreenListError(`liste des écrans : ${message}`); };
  const names = new Set();
  return list.flatMap(({ nom, path, session = false, etats, exclus }) => {
    if (typeof nom !== 'string' || !nom) fail('un écran n’a pas de nom.');
    if (names.has(nom)) fail(`l’écran « ${nom} » figure deux fois.`);
    names.add(nom);
    if (typeof path !== 'string' && typeof path !== 'function') fail(`l’écran « ${nom} » n’a pas d’adresse.`);
    const shown = new Set();
    const renders = etats.map(({ etat, variante, path: own, reached, reponses = {} }) => {
      const label = `« ${stateLabel({ etat, variante })} »`;
      if (!states.includes(etat)) fail(`l’écran « ${nom} » a un état inconnu ${label}.`);
      if (shown.has(label)) fail(`l’écran « ${nom} » a deux fois l’état ${label}.`);
      if (typeof reached !== 'function') fail(`l’écran « ${nom} » ne dit pas comment atteindre l’état ${label}.`);
      shown.add(label);
      return { ecran: nom, path: own ?? path, session, etat, variante, reached, reponses };
    });
    const covered = new Set(etats.map(({ etat }) => etat));
    for (const [etat, raison] of Object.entries(exclus)) {
      if (!states.includes(etat)) fail(`l’écran « ${nom} » laisse de côté un état inconnu « ${etat} ».`);
      if (covered.has(etat)) fail(`l’écran « ${nom} » est montré dans l’état « ${etat} » et le laisse de côté.`);
      if (typeof raison !== 'string' || !raison.trim()) fail(`l’écran « ${nom} » laisse de côté l’état « ${etat} » sans dire pourquoi.`);
    }
    const missing = states.filter((etat) => !covered.has(etat) && !(etat in exclus));
    if (missing.length) fail(`l’écran « ${nom} » ne dit rien des états ${missing.map((etat) => `« ${etat} »`).join(', ')}.`);
    return renders;
  });
}

// The lines that say, per screen, the states shown and those left out with why.
export function coverageOf(list) {
  return list.flatMap(({ nom, etats, exclus }) => [
    `${nom} : ${etats.map((etat) => stateLabel(etat)).join(' ; ')}.`,
    ...Object.entries(exclus).map(([etat, raison]) => `  sans « ${etat} » : ${raison}`),
  ]);
}

// What shows the connexion screen at its first step.
async function addressStep(page) {
  await page.getByRole('heading', { name: 'Connexion', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Continuer' }).waitFor();
  await page.getByRole('button', { name: 'Se connecter avec Google' }).waitFor();
}

// The connexion screen at its second step, for the administrateur d'entreprise.
async function passwordStep(page) {
  await addressStep(page);
  await page.getByLabel('Adresse e-mail').fill('admin@example.test');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor();
}

// The invitation screen, once the link is verified.
async function invitationForm(page) {
  await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
  await page.getByRole('button', { name: 'Créer mon accès' }).waitFor();
  await page.getByRole('button', { name: 'Activer mon accès avec Google' }).waitFor();
}

// An administration tab once its content is shown, by the heading only it shows.
const tab = (heading) => async (page) => {
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
};
const usersTab = tab('Membres');
const creditsTab = tab('Budgets individuels');
const journalTab = tab('Journal des changements');

// A loading state: the skeleton and the message that names what loads.
const loading = (message) => async (page) => {
  await page.getByRole('status').filter({ hasText: message }).waitFor({ state: 'attached' });
  await page.locator('.tenant-admin-skeleton').waitFor();
};

// The account menu of the sidebar, opened; on a phone, the sidebar is opened first.
const accountMenu = (shown) => async (page) => {
  await shown(page);
  const navigation = page.getByRole('button', { name: 'Navigation' });
  if (await navigation.isVisible()) await navigation.click();
  await page.locator('.workspace-account > summary').click();
  await page.getByRole('button', { name: 'Se déconnecter' }).waitFor();
};

// The message an administration tab shows once the administrateur d'entreprise has lost access to it.
async function accessRemoved(page) {
  await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
  await page.getByText('Vous n’avez plus accès à l’administration.').waitFor();
}
// The answer of an administration interface to someone who is no longer administrateur d'entreprise.
const forbidden = answered(403, { error: 'forbidden' });

// The invitation dialog, open, with the address typed in.
async function invitationDialog(page, address) {
  await usersTab(page);
  await page.getByRole('button', { name: 'Inviter une personne' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Inviter une personne' }).waitFor();
  if (address === undefined) return dialog;
  await dialog.getByLabel('Adresse e-mail').fill(address);
  await dialog.getByRole('button', { name: 'Créer l’invitation' }).click();
  return dialog;
}

// The dialog a row action of the users tab opens, for the member or the invitation of this address.
async function rowDialog(page, address, action, heading) {
  await usersTab(page);
  await page.getByRole('row').filter({ hasText: address }).getByRole('button', { name: action, exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: heading, exact: true }).waitFor();
}

// The budgets of a cycle, the current one or the next, each in its own section of the credits tab: its
// buttons, the interface that saves it and the message once saved.
const cycles = {
  courant: {
    section: 'Budgets individuels', edit: 'Modifier les budgets', save: 'Enregistrer les budgets',
    request: 'PUT /api/admin/credits/allocations', saved: 'Budgets enregistrés',
  },
  prochain: {
    section: 'Prochain cycle', edit: 'Modifier les budgets du prochain cycle', save: 'Enregistrer les budgets du prochain cycle',
    request: 'PUT /api/admin/credits/next-allocations', saved: 'Budgets du prochain cycle enregistrés.',
  },
};

// The budgets of a cycle in edition, the administrateur's budget typed in. Returns the cycle's section.
async function budgetEdition(page, cycle, budget) {
  await creditsTab(page);
  // The section first: the table it holds is a region of the same name.
  const section = page.getByRole('region', { name: cycle.section, exact: true }).first();
  await section.getByRole('button', { name: cycle.edit, exact: true }).click();
  await section.getByLabel(/^Budget en crédits/).first().fill(budget);
  return section;
}

// The budgets of a cycle, changed and saved with their reason. Returns the cycle's section.
async function budgetSaved(page, cycle) {
  const section = await budgetEdition(page, cycle, '300');
  await section.getByLabel('Motif de la modification (obligatoire)').fill('Vérification du design');
  await section.getByRole('button', { name: cycle.save, exact: true }).click();
  return section;
}

const noDialog = 'aucune boîte de dialogue ne s’y ouvre.';
const noMenu = 'aucun menu ne s’y ouvre.';

export const screens = [
  {
    nom: 'connexion',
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
        reponses: { 'POST /api/auth/sign-in/email': held },
        async reached(page) {
          await passwordStep(page);
          await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
          await page.getByRole('button', { name: 'Connexion…' }).waitFor();
        },
      },
      {
        etat: 'réussite',
        path: '/connexion?invitation=acceptee',
        async reached(page) {
          await addressStep(page);
          await page.getByText('Votre accès a été activé. Vous pouvez vous connecter.').waitFor();
        },
      },
    ],
    exclus: {
      chargement: 'l’écran arrive complet du serveur : le navigateur n’attend aucune réponse pour l’afficher.',
      vide: 'aucune liste ne s’y affiche.',
      'accès retiré': 'personne n’y est encore connecté : il n’y a pas d’accès à retirer.',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'invitation',
    path: (espace) => espace.invitation.path,
    etats: [
      {
        etat: 'chargement',
        reponses: { 'POST /api/invitations/preview': held },
        async reached(page) {
          await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
          await page.getByText('Vérification du lien d’invitation…').waitFor();
        },
      },
      { etat: 'repos', reached: invitationForm },
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          await invitationForm(page);
          await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill('court');
          await page.getByRole('button', { name: 'Créer mon accès' }).click();
          await page.getByText(/^Minimum : \d+ caractères\.$/).waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/invitations/accept': held },
        async reached(page) {
          await invitationForm(page);
          await page.getByLabel('Choisissez un mot de passe', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByLabel('Répétez-le', { exact: true }).fill('mot-de-passe-fictif');
          await page.getByRole('button', { name: 'Créer mon accès' }).click();
          await page.getByRole('button', { name: 'Activation…' }).waitFor();
        },
      },
      {
        // A link whose invitation was cancelled, as the espace answers it.
        etat: 'accès retiré',
        path: '/invitation#token=invitation-annulee',
        async reached(page) {
          await page.getByRole('heading', { name: 'Bienvenue' }).waitFor();
          await page.getByText('Ce lien d’invitation est incomplet ou n’est plus valable.', { exact: false }).waitFor();
        },
      },
    ],
    exclus: {
      vide: 'aucune liste ne s’y affiche.',
      réussite: 'l’accès activé ouvre l’écran de connexion, vérifié dans son état « réussite ».',
      'dialogue ouvert': noDialog,
      'menu ouvert': noMenu,
    },
  },
  {
    nom: 'administration utilisateurs',
    path: '/administration',
    session: true,
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/users': held },
        reached: loading('Chargement des membres et des invitations…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await usersTab(page);
          await page.getByText('ada@example.test').first().waitFor();
        },
      },
      {
        etat: 'vide',
        reponses: { 'GET /api/admin/users': answered(200, (espace) => ({ ...espace.donnees.users, invitations: [] })) },
        async reached(page) {
          await usersTab(page);
          await page.getByText('Aucune invitation n’attend de réponse.').waitFor();
        },
      },
      {
        etat: 'dialogue ouvert', variante: 'inviter une personne',
        async reached(page) { await invitationDialog(page); },
      },
      // The administrateur is the last one: the dialog shows the administrateur right checked and disabled.
      ...[
        ['droits du membre', 'admin@example.test', 'Modifier les droits', 'Modifier les droits'],
        ['droits de l’invitation', 'ada@example.test', 'Modifier les droits', 'Modifier les droits de l’invitation'],
        ['renvoyer l’invitation', 'ada@example.test', 'Renvoyer', 'Renvoyer l’invitation ?'],
        ['annuler l’invitation', 'ada@example.test', 'Annuler l’invitation', 'Annuler l’invitation ?'],
      ].map(([variante, address, action, heading]) => ({
        etat: 'dialogue ouvert', variante,
        async reached(page) { await rowDialog(page, address, action, heading); },
      })),
      {
        etat: 'erreur sous un champ',
        async reached(page) {
          const dialog = await invitationDialog(page, 'adresse-invalide');
          await dialog.getByRole('alert').getByText('Saisissez une adresse e-mail valide.').waitFor();
        },
      },
      {
        etat: 'attente',
        reponses: { 'POST /api/admin/invitations': held },
        async reached(page) {
          const dialog = await invitationDialog(page, 'nouvelle.personne@example.test');
          await dialog.getByRole('button', { name: 'En cours…' }).waitFor();
        },
      },
      {
        // The invitation link the espace would give: that of the pending invitation.
        etat: 'réussite',
        reponses: {
          'POST /api/admin/invitations': answered(201, ({ invitation }) => ({ invitationUrl: invitation.url, expiresAt: invitation.expiresAt })),
        },
        async reached(page) {
          const dialog = await invitationDialog(page, 'nouvelle.personne@example.test');
          await dialog.getByRole('heading', { name: 'Invitation créée.' }).waitFor();
          await dialog.getByRole('button', { name: 'Copier le lien' }).waitFor();
        },
      },
      {
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/users': forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(usersTab) },
    ],
    exclus: {},
  },
  {
    nom: 'administration crédits',
    path: '/administration?onglet=credits',
    session: true,
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/credits': held },
        reached: loading('Chargement des crédits…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await creditsTab(page);
          await page.getByRole('button', { name: 'Modifier les budgets', exact: true }).waitFor();
        },
      },
      {
        // No credit cycle under way, as in an espace whose envelope Gaia has not set yet.
        etat: 'vide',
        reponses: { 'GET /api/admin/credits': answered(200, ({ donnees }) => ({ cycle: null, alerts: donnees.credits.alerts })) },
        async reached(page) {
          await page.getByRole('heading', { name: 'Enveloppe de crédits IA' }).waitFor();
          await page.getByText(/^Aucun cycle de crédits n’est en cours\./).waitFor();
        },
      },
      ...Object.entries(cycles).flatMap(([variante, cycle]) => [
          {
            etat: 'erreur sous un champ', variante: `cycle ${variante}`,
            async reached(page) {
              const section = await budgetEdition(page, cycle, '-1');
              await section.getByText(/^Saisissez un nombre entier entre/).waitFor();
            },
          },
          {
            etat: 'attente', variante: `cycle ${variante}`,
            reponses: { [cycle.request]: held },
            async reached(page) {
              const section = await budgetSaved(page, cycle);
              await section.getByRole('button', { name: 'Enregistrement…' }).waitFor();
            },
          },
          {
            // The budgets the espace gives back, as after a save.
            etat: 'réussite', variante: `cycle ${variante}`,
            reponses: { [cycle.request]: answered(200, ({ donnees }) => donnees.credits) },
            async reached(page) {
              await budgetSaved(page, cycle);
              await page.getByText(cycle.saved, { exact: true }).waitFor();
            },
          },
      ]),
      {
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/credits': forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(creditsTab) },
    ],
    exclus: {
      'dialogue ouvert': 'aucune boîte de dialogue ne s’y ouvre : les budgets se modifient dans la page.',
    },
  },
  {
    nom: 'administration journal',
    path: '/administration?onglet=journal',
    session: true,
    etats: [
      {
        etat: 'chargement',
        reponses: { 'GET /api/admin/journal': held },
        reached: loading('Chargement du journal…'),
      },
      {
        etat: 'repos',
        async reached(page) {
          await journalTab(page);
          await page.getByText('Invitation acceptée').first().waitFor();
        },
      },
      {
        // An espace whose changes are all older than 90 days.
        etat: 'vide',
        reponses: { 'GET /api/admin/journal': answered(200, ({ donnees }) => ({ ...donnees.journal, events: [] })) },
        async reached(page) {
          await journalTab(page);
          await page.getByText('Aucun changement administratif n’a encore été enregistré.').waitFor();
        },
      },
      {
        etat: 'accès retiré',
        reponses: { 'GET /api/admin/journal': forbidden },
        reached: accessRemoved,
      },
      { etat: 'menu ouvert', reached: accountMenu(journalTab) },
    ],
    exclus: {
      attente: 'rien ne s’y enregistre : le journal se lit seulement.',
      'erreur sous un champ': 'aucun champ ne s’y remplit.',
      réussite: 'aucune action ne s’y fait.',
      'dialogue ouvert': noDialog,
    },
  },
];
