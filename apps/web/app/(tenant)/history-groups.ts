export type HistoryThread = { id: string; title?: string; updatedAt?: string; snippet?: string };

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: 'numeric', month: 'long' });

function localDay(date: Date) {
  const parts = dayFormat.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'));
}

export function historyDate(updatedAt: string | undefined, now = new Date()) {
  if (!updatedAt) return undefined;
  const date = new Date(updatedAt);
  if (!Number.isFinite(date.valueOf())) return undefined;
  return localDay(date) === localDay(now) ? 'Aujourd’hui' : dateFormat.format(date);
}

export function groupHistory<T extends HistoryThread>(threads: readonly T[], now = new Date()) {
  const today = localDay(now);
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86_400_000;
  const groups = [
    { label: 'Aujourd’hui', threads: [] as T[] },
    { label: 'Cette semaine', threads: [] as T[] },
    { label: 'Plus ancien', threads: [] as T[] },
    { label: 'Conversations', threads: [] as T[] },
  ];
  for (const thread of [...threads].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))) {
    const date = thread.updatedAt ? new Date(thread.updatedAt) : undefined;
    const day = date && Number.isFinite(date.valueOf()) ? localDay(date) : undefined;
    groups[day === undefined ? 3 : day === today ? 0 : day >= monday && day <= today ? 1 : 2].threads.push(thread);
  }
  return groups.filter(group => group.threads.length);
}
