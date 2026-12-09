// The console fournisseur as the rendered design check shows it: the espaces of its inventory, and what the
// fictitious espaces d'entreprise behind them answer, in the shapes the console reads (apps/provider/src:
// workspaces.ts, model-catalogue.ts; check-design-screens.test.mjs compares them). The console reads an
// espace from its server, where the browser cannot answer in its place: these espaces are served by the
// check itself (disposable-console.mjs), on this machine. Every made-up answer of the console lives here.

import { gaiaParDefaut } from './apparences.mjs';

// The espaces the console lists, each followed to the status the list shows (`suivi`, as
// src/inventory.ts names it), one for each kind of follow-up: to do, problem, in progress, done and
// information. The first is the one whose tabs are opened.
export const inventaire = [
  { slug: 'cabinet-alpes', nom: 'Cabinet des Alpes', suivi: 'Invitation prête' },
  { slug: 'fiduciaire-leman', nom: 'Fiduciaire et Gérance du Léman SA', suivi: 'Invitation non confirmée' },
  { slug: 'menuiserie-jura', nom: 'Menuiserie du Jura', suivi: 'Échec du déploiement' },
  { slug: 'studio-rhone', nom: 'Studio Rhône', suivi: 'Déploiement en cours' },
  { slug: 'carbone-architectes', nom: 'Carbone Architectes', suivi: 'Transmission confirmée' },
  { slug: 'rouge-conseil', nom: 'Rouge Conseil', suivi: 'Renouvellement refusé' },
];

// The espace whose apparence, catalogue and credits are opened, and whose invitation is shown.
export const [espaceOuvert] = inventaire;

// The address of the first administrateur of each espace.
export const premierAdministrateur = (espace) => `direction@${espace.slug}.example.test`;

// The apparence of an espace (GET /api/branding): Gaia's, with the espace's name, its colour written as the
// espace stores it, in lower case.
export const branding = (espace) => ({ name: espace.nom, logoUrl: '', color: gaiaParDefaut.couleurPrimaire.toLowerCase() });

// The credits of an espace (GET /api/credits/provider): a cycle under way, with a supplement, and the next.
export const credits = {
  cycle: { id: '6c1d8e2a-3f4b-4a7c-9e05-2b8d7f1a4c63', startsOn: '2026-12-01', endsOn: '2027-01-01', envelope: 12_000 },
  recurring: 10_000,
  supplement: 2_000,
  next: { startsOn: '2027-01-01', endsOn: '2027-02-01', envelope: 10_000 },
};

// The credits of an espace whose envelope Gaia has not set yet.
export const sansCycle = { cycle: null };

const route = (id, model, provider, inputCredits, outputCredits) => ({
  id, gateway: 'openrouter', provider, model, inputCredits, outputCredits, contextBytes: 262_144, fingerprint: `${id}-2026-11`,
});
const redaction = route('deepseek-flash', 'deepseek/deepseek-v4.1-flash-20260910', 'deepinfra/fp8', 1, 2);
const analyse = route('qwen-analyse', 'qwen/qwen3.5-max-20261015', 'together', 2, 4);
const longue = route('mistral-long', 'mistralai/mistral-large-2611', 'mistral', 3, 6);

// The catalogue of an espace (GET /api/models/catalogue): three qualified routes, two models on them, one
// fallback and the condensation route, approved once.
export const catalogue = {
  revision: '9a3e5c71-2d4f-4b86-8c1e-7f0a6b2d9e45',
  defaultName: 'Gaia Rédaction',
  models: [
    { id: 'b2f7d4e9-1a3c-4e58-9d6b-0c8f2a7e3d14', name: 'Gaia Rédaction', description: 'Rédaction, traduction et synthèse rapide.',
      routeId: redaction.id, fingerprint: redaction.fingerprint },
    { id: 'e4a1c8f3-6b2d-4f97-8a5e-3d9c0b7f1e26', name: 'Gaia Analyse', description: 'Analyse de documents longs et comparaisons détaillées.',
      routeId: analyse.id, fingerprint: analyse.fingerprint },
  ],
  routes: [redaction, analyse, longue],
  fallbackNames: ['Gaia Analyse'],
  condensationRoute: route('condensation', 'deepseek/deepseek-v4.1-flash-20260910', 'deepinfra/fp8', 1, 1),
  condensationFingerprint: 'condensation-2026-11',
  approvedBy: 'exploitation@example.test',
  approvedAt: '2026-11-28T09:30:00.000Z',
};

// The catalogue of an espace for which no route is qualified, as in an environment without models.
export const catalogueVide = { revision: '00000000-0000-4000-8000-000000000000', defaultName: '', models: [], routes: [] };

// The Google login of an espace (GET /api/auth/google/setting): enabled, changed three times already; and
// the same, disabled.
export const connexionGoogle = { google: true, revision: 3 };
export const connexionGoogleDesactivee = { google: false, revision: 3 };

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
