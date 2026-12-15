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
  return spaces.length === 1 ? `${spaces[0]} n’a pas répondu : ses avis ne sont pas affichés.`
    : `${names.format(spaces)} n’ont pas répondu : leurs avis ne sont pas affichés.`;
}

const timeZone = 'Europe/Zurich';
const calendarDate = new Intl.DateTimeFormat('fr-CH', { timeZone, day: 'numeric', month: 'long', year: 'numeric' });
const dayAndMonth = new Intl.DateTimeFormat('fr-CH', { timeZone, day: 'numeric', month: 'long' });
const year = new Intl.DateTimeFormat('fr-CH', { timeZone, year: 'numeric' });
const hourAndMinute = new Intl.DateTimeFormat('fr-CH', { timeZone, hour: '2-digit', minute: '2-digit' });

// The day and the time of an avis in Swiss time, as the journal of the administration writes its dates;
// the year is added when it is not the current one, since an avis has no retention period.
export function feedbackDate(value: string, now = new Date()) {
  const date = new Date(value);
  const day = calendarDate.format(date) === calendarDate.format(now) ? 'Aujourd’hui'
    : year.format(date) === year.format(now) ? dayAndMonth.format(date) : calendarDate.format(date);
  return `${day}, ${hourAndMinute.format(date)}`;
}
