// The console fournisseur as the rendered design check shows it: the espaces of its inventory, and what the
// fictitious espaces d'entreprise behind them answer, in the shapes the console reads (apps/provider/src:
// workspaces.ts, ai-services.ts, ai-assignments.ts; check-design-screens.test.mjs compares them). The console reads an
// espace from its server, where the browser cannot answer in its place: these espaces are served by the
// check itself (disposable-console.mjs), on this machine. Every made-up answer of the console lives here.

import { gaiaParDefaut } from './apparences.mjs';

// The espaces the console lists, each followed to the status the list shows (`suivi`, as
// src/inventory.ts names it), one for each kind of follow-up: to do, problem, in progress, done and
// information. The first is the one whose fiche is opened.
export const inventaire = [
  { slug: 'cabinet-alpes', nom: 'Cabinet des Alpes', suivi: 'Invitation prête' },
  { slug: 'fiduciaire-leman', nom: 'Fiduciaire et Gérance du Léman SA', suivi: 'Invitation non confirmée' },
  { slug: 'menuiserie-jura', nom: 'Menuiserie du Jura', suivi: 'Échec du déploiement' },
  { slug: 'studio-rhone', nom: 'Studio Rhône', suivi: 'Déploiement en cours' },
  { slug: 'carbone-architectes', nom: 'Carbone Architectes', suivi: 'Invitation transmise' },
  { slug: 'rouge-conseil', nom: 'Rouge Conseil', suivi: 'Renouvellement refusé' },
];

// The espace whose fiche — apparence, accès, capacités, routes IA, crédits IA — is opened.
export const [espaceOuvert] = inventaire;

// The address of the first administrateur of each espace.
export const premierAdministrateur = (espace) => `direction@${espace.slug}.example.test`;

// The apparence of an espace (GET /api/branding): Gaia's, with the espace's name, its colour written as the
// espace stores it, in lower case, and no logo.
export const branding = (espace) => ({ name: espace.nom, color: gaiaParDefaut.couleurPrimaire.toLowerCase(), showName: false, logo: null, lightLogo: null });

// The credits of an espace (GET /api/credits/provider): a cycle under way, with a supplement, and the next.
export const credits = {
  cycle: { id: '6c1d8e2a-3f4b-4a7c-9e05-2b8d7f1a4c63', startsOn: '2026-12-01', endsOn: '2027-01-01', envelope: 12_000 },
  recurring: 10_000,
  supplement: 2_000,
  next: { startsOn: '2027-01-01', endsOn: '2027-02-01', envelope: 10_000 },
};

// The credits of an espace whose envelope Gaia has not set yet.
export const sansCycle = { cycle: null };

// The Google login of an espace (GET /api/auth/google/setting): enabled, changed three times already; and
// the same, disabled.
export const connexionGoogle = { google: true, revision: 3 };
export const connexionGoogleDesactivee = { google: false, revision: 3 };

// « Recueillir les avis » of an espace (GET /api/feedback/setting, ticket #238): on, as in the espace of the
// pilot; and off, as in every espace until the fournisseur turns it on.
export const recueilAvis = { enabled: true };
export const recueilAvisEteint = { enabled: false };

// Google tools capabilities of an espace (GET /api/google-tools/capabilities, ticket #40).
export const outilsGoogle = {
  capabilities: { drive_read: true, docs: false, gmail: true, sheets: false },
  revision: 2,
};
export const outilsGoogleEteints = {
  capabilities: { drive_read: false, docs: false, gmail: false, sheets: false },
  revision: 0,
};

// The avis d'utilisateur each espace answers (GET /api/feedback/provider), newest first: fictitious people
// and messages, each page of the closed list, a message of several lines and a long address. An espace of the
// inventory that is not named here answers that it has none.
const avis = (id, createdAt, email, page, message) => ({ id, createdAt, email, page, message });
const avisParEspace = {
  'cabinet-alpes': [
    avis('5f0c2b1e-8a47-4d39-b6f2-0c9e7d1a3b54', '2026-12-12T13:32:00.000Z', 'marie.rochat@cabinet-alpes.example', 'chat',
      'Le bouton « Copier » ne répond pas sur mon téléphone.\nJe dois sélectionner le texte à la main, puis le coller dans mon courrier.'),
    avis('7a1d4e6c-2b35-4f80-9c1e-6d8f0a2b4c71', '2026-12-09T07:12:00.000Z', 'p.nguyen@cabinet-alpes.example', 'administration-journal',
      'Le journal est clair. Une idée : pouvoir le filtrer par personne.'),
  ],
  'carbone-architectes': [
    avis('9c3e5f7a-4d16-4b92-8e0f-1a2b3c4d5e68', '2026-12-12T08:05:00.000Z', 'l.favre@carbone-architectes.example', 'administration-credits',
      'Je ne comprends pas la différence entre l’enveloppe et le budget individuel.\n\nEst-ce que les crédits non utilisés reviennent à l’entreprise à la fin du mois ?'),
    avis('3f5b7d9e-1c24-4e68-b0d2-4a6c8e0f2b37', '2026-12-11T10:15:00.000Z', 'claire.dubois@carbone-architectes.example', 'reglages',
      'Connexion Google facile à trouver dans les réglages.'),
    avis('2e4a6c8e-0b13-4d57-a9c1-3f5b7d9e1a26', '2026-12-10T16:48:00.000Z', 'jean-baptiste.de-montmollin@carbone-architectes.example', 'administration-utilisateurs',
      'Très pratique pour inviter mes collègues, merci.'),
  ],
};
export const aucunAvis = { feedback: [] };
export const avisDe = (slug) => ({ feedback: avisParEspace[slug] ?? [] });

// The common registry of AI services the console holds (« Modèles », ticket #209): two fictitious services,
// each with its named inference connections. No key appears here: a key is never read back.
export const registreServices = [
  { id: 'a1f0c2d4e6b8a0c2e4f6a8b0', label: 'Service A', endpoint: 'https://service-a.example.test/v1',
    connections: [
      { id: 'b1c3d5e7f9a1b3c5d7e9f1a3', serviceId: 'a1f0c2d4e6b8a0c2e4f6a8b0', label: 'clé 1', createdAt: '2026-12-01T08:00:00.000Z' },
      { id: 'c2d4e6f8a0b2c4d6e8f0a2b4', serviceId: 'a1f0c2d4e6b8a0c2e4f6a8b0', label: 'clé 2', createdAt: '2026-12-01T08:05:00.000Z' },
    ] },
  { id: 'd3e5f7a9b1c3d5e7f9a1b3c5', label: 'Service B', endpoint: 'https://service-b.example.test/v1',
    connections: [
      { id: 'e4f6a8b0c2d4e6f8a0b2c4d6', serviceId: 'd3e5f7a9b1c3d5e7f9a1b3c5', label: 'clé 1', createdAt: '2026-12-02T09:00:00.000Z' },
    ] },
];

// What a model of the registry is, as the console reads it (apps/provider/src/ai-services.ts), with what
// its service published of it. No Gaia credit scale is held here: the common registry carries published
// prices only, and says « non communiqué » when a service publishes none.
const modele = (connectionId, serviceId, id, modelId, extra = {}) => ({
  id, connectionId, serviceId, modelId,
  ownedBy: 'synthetique', capabilities: [], contextWindow: null, maxOutputTokens: null, prices: [],
  priceLabel: 'non communiqué', available: true, missingSince: null, createdAt: '2026-12-03T10:00:00.000Z',
  ...extra,
});

// What each connection of the registry knows of its models (ticket #210), as the recette names them:
// alpha-v2 and beta-v3 through A/clé 1, memo-v1 through A/clé 2, flash-v4 through B/clé 1. The console of
// the rendered check declares the services and their connections, but asks no discovery: its endpoints are
// fictitious. These are the answers the browser gives in its place, for the states of the « Modèles »
// screen. B/clé 1 shows a connection whose last discovery failed: what it discovered before is still shown,
// and its pre-registered flash-v4, which the last successful discovery no longer listed, is flagged.
const [aCle1, aCle2, bCle1] = registreServices.flatMap(({ connections }) => connections);
const alpha = { id: 'alpha-v2', ownedBy: 'synthetique', capabilities: ['chat', 'tools'], contextWindow: 262_144, maxOutputTokens: 8_192,
  prices: [
    { direction: 'input', amount: '1.50', currency: 'CHF', unit: 'per_million_tokens' },
    { direction: 'output', amount: '6', currency: 'CHF', unit: 'per_million_tokens' },
  ] };
const beta = { id: 'beta-v3', ownedBy: 'synthetique', capabilities: ['chat'], contextWindow: 131_072, maxOutputTokens: null, prices: [] };
const gamma = { id: 'gamma-v1', ownedBy: 'synthetique', capabilities: [], contextWindow: null, maxOutputTokens: null, prices: [] };
const memo = { id: 'memo-v1', ownedBy: 'synthetique', capabilities: [], contextWindow: null, maxOutputTokens: null, prices: [] };
const flash = { id: 'flash-v4', ownedBy: 'synthetique', capabilities: ['chat'], contextWindow: 32_768, maxOutputTokens: 4_096, prices: [] };
const flashSuivant = { id: 'flash-v5', ownedBy: 'synthetique', capabilities: ['chat'], contextWindow: 65_536, maxOutputTokens: 8_192, prices: [] };
const label = (prices) => (prices.length
  ? prices.map(({ direction, amount, currency }) => `${amount} ${currency} par million de tokens (${direction === 'input' ? 'entrée' : 'sortie'})`).join(' · ')
  : 'non communiqué');
const decouverte = (connectionId, refreshedAt, models, failure = null) => ({
  connectionId, refreshedAt, failedAt: failure ? '2026-12-03T11:00:00.000Z' : null, failure,
  models: models.map(({ prices, ...rest }) => ({ ...rest, prices, priceLabel: label(prices) })),
});
export const registreModeles = [
  { connectionId: aCle1.id, serviceId: aCle1.serviceId,
    discovery: decouverte(aCle1.id, '2026-12-03T10:00:00.000Z', [alpha, beta, gamma]),
    models: [
      modele(aCle1.id, aCle1.serviceId, 'f1a2b3c4d5e6f7a8b9c0d1e2', 'alpha-v2', { ...alpha, priceLabel: label(alpha.prices) }),
      modele(aCle1.id, aCle1.serviceId, 'a2b3c4d5e6f7a8b9c0d1e2f3', 'beta-v3', { ...beta, priceLabel: label(beta.prices) }),
    ] },
  { connectionId: aCle2.id, serviceId: aCle2.serviceId,
    discovery: decouverte(aCle2.id, '2026-12-03T10:05:00.000Z', [memo]),
    models: [modele(aCle2.id, aCle2.serviceId, 'b3c4d5e6f7a8b9c0d1e2f3a4', 'memo-v1', { ...memo, priceLabel: label(memo.prices) })] },
  { connectionId: bCle1.id, serviceId: bCle1.serviceId,
    discovery: decouverte(bCle1.id, '2026-12-02T09:30:00.000Z', [flashSuivant], 'Le service a refusé la liste des modèles (HTTP 503).'),
    models: [modele(bCle1.id, bCle1.serviceId, 'c4d5e6f7a8b9c0d1e2f3a4b5', 'flash-v4',
      { ...flash, priceLabel: label(flash.prices), available: false, missingSince: '2026-12-02T09:30:00.000Z' })] },
];

// The model A/clé 1 discovered and did not pre-register yet, as the console answers its pre-registration.
export const modeleGamma = modele(aCle1.id, aCle1.serviceId, 'e6f7a8b9c0d1e2f3a4b5c6d7', 'gamma-v1', { ...gamma, priceLabel: label(gamma.prices) });

// What the console answers when a connection is asked for its models: what its discovery knows, and the
// models it pre-registered, as they now stand.
export const reponseDecouverte = (connectionId) => {
  const { discovery, models } = registreModeles.find((entry) => entry.connectionId === connectionId);
  return { discovery, models };
};

// The common registry as the console shows it: each service, its connections, and for each connection what
// its discovery knows and the models it pre-registered.
export const registre = registreServices.map((service) => ({
  ...service,
  connections: service.connections.map((connection) => {
    const { discovery, models } = registreModeles.find(({ connectionId }) => connectionId === connection.id);
    return { ...connection, discovery, models };
  }),
}));

// The pre-registered models the console holds for the « Affectations » screen: the registry as the page
// reads it (services, connections and their pre-registered models), without discovery. These are the models
// the selector offers; a service and a key alone are never a choice.
export const registreAffectations = registreServices.map((service) => ({
  ...service,
  connections: service.connections.map((connection) => ({
    ...connection,
    models: registreModeles.find(({ connectionId }) => connectionId === connection.id).models,
  })),
}));

// The assignments of the opened espace (GET /api/inference/routes), as the instance stores them: two chat
// assignments, one condensation du contexte and one mémoire persistante (ticket #214), each an exact
// pre-registered model with its local name and two independent tariffs in credits per million. Condensation
// and memory keep at most one active assignment each and never appear in the chat selector.
export const affectations = [
  { id: 'route-good', connectionId: aCle1.id, model: 'beta-v3', usage: 'chat', name: 'Good', inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500, createdAt: '2026-12-04T08:00:00.000Z', updatedAt: '2026-12-04T08:00:00.000Z' },
  { id: 'route-fast', connectionId: bCle1.id, model: 'flash-v4', usage: 'chat', name: 'Fast', inputCreditsPerMillion: 100, outputCreditsPerMillion: 200, createdAt: '2026-12-04T08:05:00.000Z', updatedAt: '2026-12-04T08:05:00.000Z' },
  { id: 'route-condensation', connectionId: aCle1.id, model: 'alpha-v2', usage: 'condensation', name: 'Condensation', inputCreditsPerMillion: 200, outputCreditsPerMillion: 600, createdAt: '2026-12-09T08:00:00.000Z', updatedAt: '2026-12-09T08:00:00.000Z' },
  { id: 'route-memo', connectionId: aCle1.id, model: 'beta-v3', usage: 'memory', name: 'Mémoire', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900, createdAt: '2026-12-09T08:05:00.000Z', updatedAt: '2026-12-09T08:05:00.000Z' },
];
export const affectationsVides = [];

// The conversational settings of the chat assignments of the opened espace (GET /api/inference/chat-catalogue,
// ticket #213): a description per assignment, the default chat model and the order of the reserves, by route id.
export const reglagesChat = {
  descriptions: { 'route-good': 'Rédaction soignée', 'route-fast': 'Réponses rapides' },
  defaultRouteId: 'route-good', fallbackOrder: ['route-fast'],
};
export const reglagesChatVides = { descriptions: {}, fallbackOrder: [] };

// The assignments each fictitious espace holds (ticket #215), as its instance answers them: the opened
// espace holds the two above; Rouge Conseil holds one assignment of its own on A/clé 1, so a connection and
// a model can concern several espaces, and an espace can hold none. The spaces the registry shows concerned
// are derived from these, never invented.
export const affectationsParEspace = {
  [espaceOuvert.slug]: affectations,
  'rouge-conseil': [
    { id: 'route-rouge', connectionId: aCle1.id, model: 'alpha-v2', usage: 'chat', name: 'Rouge', inputCreditsPerMillion: 300, outputCreditsPerMillion: 900, createdAt: '2026-12-05T09:00:00.000Z', updatedAt: '2026-12-05T09:00:00.000Z' },
  ],
};
export const affectationsDe = (slug) => affectationsParEspace[slug] ?? affectationsVides;

// The espaces concerned by each connection and each pre-registered model, as the console reads its mirror:
// the spaces whose assignments name them, in the order of the inventory.
const concernes = (predicate) => inventaire
  .filter((espace) => affectationsDe(espace.slug).some(predicate))
  .map(({ slug, nom }) => ({ slug, name: nom }));
export const espacesConnexion = (connectionId) => concernes((route) => route.connectionId === connectionId);
export const espacesModele = (connectionId, model) => concernes((route) => route.connectionId === connectionId && route.model === model);

// The applied state the instance answers when the console pushes a connection (no key comes back): it echoes
// the id, label and immutable endpoint it was given.
export const reponseConnexionPoussee = (connectionId, body) => ({
  id: connectionId, label: body.label, endpoint: body.endpoint, createdAt: '2026-12-09T08:00:00.000Z', updatedAt: '2026-12-09T08:00:00.000Z',
});
export const reponseRoutePoussee = (route) => ({ ...route, createdAt: '2026-12-09T08:00:00.000Z', updatedAt: '2026-12-09T08:00:00.000Z' });

// The logo files chosen on the page Apparence (#232–#234), drawn without text, so that no font changes their
// look: each as the console keeps it once received (`id`, the name it gives it), with what the console then
// says of it (#233). The browser answers in place of the console: no file is kept.
const logoFile = (id, name, svg) => ({ id, name, svg, type: 'image/svg+xml', size: Buffer.byteLength(svg) });
const drawing = (...shapes) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="96" viewBox="0 0 240 96">${shapes.join('')}</svg>`;
export const logos = {
  // Dark: readable as it is.
  lisible: logoFile('0b6f2d3a-8c41-4e57-9a1d-5e2f7c3b9a10', 'atelier-nuit.svg',
    drawing('<circle cx="48" cy="48" r="32" fill="#1F2A44"/>', '<rect x="96" y="34" width="128" height="28" rx="14" fill="#1F2A44"/>')),
  // One colour, a little too clear: shown darker, in #E5A42C.
  uneCouleur: logoFile('1c7a3e4b-9d52-4f68-8b2e-6f3a8d4c0b21', 'soleil.svg',
    drawing('<circle cx="48" cy="48" r="32" fill="#FBBC51"/>', '<rect x="96" y="34" width="128" height="28" rx="14" fill="#FBBC51"/>')),
  // White, without a hue: shown at the colour of the actions.
  blanc: logoFile('4fad6b7e-c085-429b-9e5b-9c6db07f3e54', 'blanc.svg',
    drawing('<circle cx="48" cy="48" r="32" fill="#FFFFFF"/>', '<rect x="96" y="34" width="128" height="28" rx="14" fill="#FFFFFF"/>')),
  // Several colours, all too clear: shown on the white plate.
  plusieursCouleurs: logoFile('2d8b4f5c-ae63-4079-9c3f-7a4b9e5d1c32', 'pastel.svg',
    drawing('<circle cx="48" cy="48" r="32" fill="#9CCDF1"/>', '<rect x="96" y="34" width="128" height="28" rx="14" fill="#FBBC51"/>')),
  // A symbol that reads beside a white word, without a background: shown as it is, and the console warns (#353).
  enPartieBlanc: logoFile('5a0e7c8f-d196-43ac-8f6c-ad7ec1804f65', 'alpe-texte-blanc.svg',
    drawing('<path d="M48 14 82 80H14Z" fill="#F59A6B"/>', '<rect x="104" y="30" width="120" height="14" rx="7" fill="#FFFFFF"/>',
      '<rect x="104" y="54" width="80" height="12" rx="6" fill="#FFFFFF"/>')),
  // The same drawing, in darker colours: the logo for a light background.
  fondClair: logoFile('3e9c5a6d-bf74-418a-8d4a-8b5caf6e2d43', 'pastel-fond-clair.svg',
    drawing('<circle cx="48" cy="48" r="32" fill="#1F5F8B"/>', '<rect x="96" y="34" width="128" height="28" rx="14" fill="#8A5A00"/>')),
};

// What the console answers once a logo file is received (POST …/branding/logos), from its name, and the file
// itself, for its thumbnail (GET …/branding/logos/<id>).
const logoNamed = (name) => Object.values(logos).find((logo) => logo.name === name);
export const logoRecu = (headers) => {
  const { id, name, type, size } = logoNamed(decodeURIComponent(headers['x-gaia-file-name'] ?? ''));
  return { id, name, type, size };
};
export const fichierLogo = (id) => Object.values(logos).find((logo) => logo.id === id)?.svg ?? '';
