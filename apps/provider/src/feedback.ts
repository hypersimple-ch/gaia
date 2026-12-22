// What the page « Avis » of the console says about the avis d’utilisateur it shows (ticket #240).

const pages: Partial<Record<string, string>> = {
  chat: 'Chat',
  reglages: 'Réglages',
  'administration-utilisateurs': 'Administration › Utilisateurs',
  'administration-credits': 'Administration › Crédits',
  'administration-journal': 'Administration › Journal',
};

// The page an avis was sent from; a page this console does not know yet, as the espace names it.
export function feedbackPageLabel(page: string) {
  return pages[page] ?? page;
}

const names = new Intl.ListFormat('fr', { type: 'conjunction' });

// The espaces that did not answer: their servers, not their people. An espace without avis answers.
export function silentSpacesSentence(spaces: readonly string[]) {
  if (!spaces.length) return undefined;
  return spaces.length === 1 ? `${spaces[0]} n’a pas répondu\u00a0: ses avis ne sont pas affichés.`
    : `${names.format(spaces)} n’ont pas répondu\u00a0: leurs avis ne sont pas affichés.`;
}
