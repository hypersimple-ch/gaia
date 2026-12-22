// The private chat as the rendered design check shows it: the answers the browser gives in place of the
// espace d'entreprise, in the shapes its backend returns (apps/backend/src/chat.ts, inference.ts and
// credits.ts; check-design-screens.test.mjs compares them). The check judges how the chat looks, it never
// exercises inference. Every made-up answer of the chat lives here.

const day = 24 * 3600 * 1000;

// The conversation the chat opens, and its other variant.
export const conversationId = '3f0c2a6e-8d1b-4c57-9a2e-61b0d4f7c935';
const variantId = '8b4e1d93-27c6-4f0a-b5d8-0e9a6c3f12d4';
const title = 'Synthèse du rapport annuel';

// The history, one conversation from today, one from two days ago and one from 40 days ago, as the espace
// lists them (GET /api/chat/threads), most recent first. The oldest has a long title.
export const threads = (now = Date.now()) => [
  { id: conversationId, title, updatedAt: new Date(now).toISOString() },
  { id: '5d27a8c1-0f4e-4b93-8e6a-3c9b1f2d7a05', title: 'Traduction d’un courrier client', updatedAt: new Date(now - 2 * day).toISOString() },
  {
    id: 'c81f6e2b-4a39-4d0e-9b7c-2e5a8d1f6c43',
    title: 'Préparation de l’assemblée générale de la Fiduciaire et Gérance du Léman SA',
    updatedAt: new Date(now - 40 * day).toISOString(),
  },
];

// What is searched in the history, and the conversation that contains it, with the excerpt the espace
// cuts around the match (GET /api/chat/threads?q=budget).
export const searchQuery = 'budget';
export const searchResults = (now = Date.now()) => [{
  id: conversationId, title, updatedAt: new Date(now).toISOString(),
  snippet: '… le budget de formation augmente de 12 % et celui de l’informatique reste stable…',
}];

// The catalogue the espace offers (GET /api/chat/models): two models, one by default.
export const catalogue = {
  models: [
    { id: 'modele-redaction', name: 'Gaia Rédaction', description: 'Rédaction, traduction et synthèse rapide.', default: true, relativeCost: '500 / 1\u2019500', costUnit: 'million' },
    { id: 'modele-analyse', name: 'Gaia Analyse', description: 'Analyse de documents longs et comparaisons détaillées.', default: false, relativeCost: '200 / 600', costUnit: 'million' },
  ],
};

// The model that gave an answer, as a conversation shows it under the answer.
const answerModel = {
  id: 'modele-redaction', name: 'Gaia Rédaction', gateway: 'stored', provider: 'stored',
  model: 'deepseek/deepseek-v4.1-flash-20260910', inputCredits: 0, outputCredits: 0,
  inputCreditsPerMillion: 500, outputCreditsPerMillion: 1500,
};

const question = { id: 'f2a9c4e1-6b3d-4e8a-9c0f-1d7b5e3a8c26', role: 'user', text: 'Résume ce rapport annuel en cinq points pour le conseil d’administration.' };

// The conversation, finished: a question, its answer and the model that gave it, and two variants, the
// first shown (GET /api/chat/threads/:id/events, event « snapshot »).
export const conversation = {
  id: conversationId, title, status: 'complete', preferredModel: 'modele-redaction', variantId: conversationId,
  variants: [{ id: conversationId, title }, { id: variantId, title }],
  messages: [question, {
    id: '0c6e3b8f-a1d4-4f27-8e59-b2c7d0a4f913', role: 'assistant', model: answerModel,
    text: [
      'Voici les cinq points essentiels du rapport annuel :',
      '',
      '## Synthèse exécutive',
      '',
      '- **Chiffre d’affaires** : progression de 4 % grâce à *trois nouveaux mandats*.',
      '- **Formation** : hausse de 12 % du budget consacré aux compétences internes.',
      '- **Équipe** : arrivée de deux collaborateurs au second semestre.',
      '- **Informatique** : achèvement de la migration prévu au printemps.',
      '',
      '| Indicateur | Variation | Suivi |',
      '| --- | --- | --- |',
      '| Chiffre d’affaires | +4 % | Objectif annuel dépassé |',
      '| Budget formation | +12 % | Plan validé en comité |',
      '| Budget informatique | Stable | Migration via `cloud-2026` |',
      '',
      '> Les comptes 2026 montrent une progression de 4 % du chiffre d’affaires, portée par trois nouveaux mandats.',
      '',
      'Les annexes financières sont publiées sur [le portail du conseil](https://intranet.exemple.ch/rapport-annuel) avec la référence `RA-2026`.',
      '',
      '```text',
      'Mandats signés : 3 nouveaux comptes entreprise',
      'Budget formation : +12 % | Informatique : stable',
      'Prochaine étape : clôture de la migration au printemps',
      '```',
    ].join('\n'),
  }],
  unattachedContexts: [],
};

// The start of Gaia's answer, as long as it writes it.
const answerStart = { id: '0c6e3b8f-a1d4-4f27-8e59-b2c7d0a4f913', role: 'assistant', text: 'Voici les cinq points essentiels du rapport annuel :' };

// The same conversation while Gaia writes its answer: the start of the answer, the stream still open.
export const runningConversation = {
  id: conversationId, title, status: 'running', preferredModel: 'modele-redaction', variantId: conversationId,
  variants: [{ id: conversationId, title }],
  messages: [question, answerStart],
  unattachedContexts: [],
};

// The same conversation before the first word of the answer: Gaia thinks, the stream still open.
export const thinkingConversation = { ...runningConversation, messages: [question] };

// The same conversation while Gaia writes its answer from a condensed context: the start of the conversation,
// summarised before the answer (event « context_stage »), shown above it.
const condensedContext = {
  id: '7e1b5c93-4d2a-4f86-a0c8-9b3e6d1f2a57', model: answerModel,
  summary: 'La conversation porte sur le rapport annuel : chiffre d’affaires, formation, équipe et informatique.',
};
export const condensedRunningConversation = { ...runningConversation, context: condensedContext, unattachedContexts: [condensedContext] };
// The same, before the first word of the answer: Gaia thinks, the summary above.
export const condensedThinkingConversation = { ...condensedRunningConversation, messages: [question] };

// The same conversation once « Arrêter » stopped Gaia: the start of the answer, kept with the model that gave
// it, as the espace keeps an answer it stopped.
export const stoppedConversation = {
  ...runningConversation, status: 'stopped',
  messages: [question, { ...answerStart, model: answerModel }],
};

// A member whose credits are exhausted (GET /api/credits/me).
export const exhaustedCredits = { percentUsed: 100, exhausted: true, alerts: [] };

// The 80 % credit alerts the administrateur d'entreprise has not read yet: that of their own budget, and
// that of the company's envelope. They are not made-up answers: the server renders the page with them, so they are
// written in the espace's database while it is prepared (no interface creates one without credits really
// spent), with the statement here. Their ids are fixed, so that a state that marks one as read can name
// its address.
export const creditAlerts = { individual: '6a1d9e4c-3b72-4f08-a5c9-e2f7b0d38c61', company: 'b94f2c07-1e5d-4a83-9f6b-7d0c3e8a2b15' };
export const creditAlertsStatement = `insert into gaia_credit_alert (id, cycle_id, scope, subject) values
  (:'individual', :'cycle', 'individual', :'subject'), (:'company', :'cycle', 'company', '');`;

// An espace whose history is empty (GET /api/chat/threads), a search that finds nothing, and a catalogue
// without any model (GET /api/chat/models).
export const noThreads = [];
export const noModel = { models: [] };

// The errors of the chat's interfaces: no chat or no model to answer (HTTP 503), a conversation busy elsewhere
// (HTTP 409). A session that is no longer a member's (HTTP 401) leads to the connexion screen.
export const unavailable = { error: 'unavailable' };
export const busy = { error: 'busy' };
