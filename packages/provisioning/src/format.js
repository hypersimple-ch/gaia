// How Gaia writes a date, a time, a number and a percentage, in the console fournisseur and in the application
// (DESIGN.md, « Dates, heures et nombres », #352; the percentage, « 42 % », is decided in #373). The text comes from here: the names of the months,
// « 1er », the separator of thousands. `Intl` only reads the day and the time in Zurich. For one number, Node
// writes « 12'000 » and Chromium « 12 000 », and neither writes « 1er » (seen on 21.12.2026): a text they
// wrote would differ between the server and the browser, and React would refuse the page it hydrates (#418).
//
// A value that is not a date, or not a number, is written as it was given, rather than breaking the page that
// shows it.

// A number, its thousands separated by a no-break space (« 12 000 », U+00A0: a number is never cut between
// two lines), its decimals after a comma, up to the six of a microcredit.
export function writtenNumber(value) {
  if (value === null || !Number.isFinite(Number(value))) return String(value);
  const [whole, fraction] = Math.abs(value).toFixed(6).split('.');
  const decimals = fraction.replace(/0+$/, '');
  const sign = value < 0 && (Number(whole) || decimals) ? '-' : '';
  return `${sign}${whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0')}${decimals ? `,${decimals}` : ''}`;
}

// A percentage: « 42 % ». A no-break space (U+00A0) keeps the sign on the line of its number.
export function writtenPercent(value) {
  return `${writtenNumber(value)}\u00a0%`;
}

const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// The day and the time of a moment in Zurich, as numbers: everyone reads the same time, wherever they are.
// Undefined for what is not a date.
const zurich = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Zurich', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
});
function inZurich(value) {
  const date = new Date(value);
  if (value === '' || Number.isNaN(date.getTime())) return undefined;
  const parts = Object.fromEntries(zurich.formatToParts(date).map((part) => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute };
}

const twoDigits = (value) => String(value).padStart(2, '0');
// A day with its month: the first of the month reads « 1er »; the year is added when it is not the current one.
const writtenDay = ({ day, month, year }, today) =>
  `${day === 1 ? '1er' : day} ${months[month - 1]}${year === today?.year ? '' : ` ${year}`}`;
const writtenTime = ({ hour, minute }) => `${twoDigits(hour)}:${twoDigits(minute)}`;
const sameDay = (one, other) => one.day === other?.day && one.month === other.month && one.year === other.year;

// A date and its time in a sentence: « 21 décembre à 14:05 ». Always the date, even the same day.
export function dateInSentence(value, now = new Date()) {
  const moment = inZurich(value);
  return moment ? `${writtenDay(moment, inZurich(now))} à ${writtenTime(moment)}` : String(value);
}

// A date and its time in a list or a table: « 21 décembre, 14:05 », « Aujourd’hui, 14:05 » the same day.
export function dateInList(value, now = new Date()) {
  const moment = inZurich(value);
  return moment ? `${dayInList(value, now)}, ${writtenTime(moment)}` : String(value);
}

// A day alone in a sentence: « 21 décembre ». Never « Aujourd’hui »: « depuis le Aujourd’hui » is not a sentence.
export function dayInSentence(value, now = new Date()) {
  const moment = inZurich(value);
  return moment ? writtenDay(moment, inZurich(now)) : String(value);
}

// A day alone in a list or a table: « 21 décembre », « Aujourd’hui » the same day.
export function dayInList(value, now = new Date()) {
  const moment = inZurich(value);
  if (!moment) return String(value);
  const today = inZurich(now);
  return sameDay(moment, today) ? 'Aujourd\u2019hui' : writtenDay(moment, today);
}

// A time: « 14:05 ».
export function timeOfDay(value) {
  const moment = inZurich(value);
  return moment ? writtenTime(moment) : String(value);
}

// A day of a credit cycle, as the espace gives it (« 2026-12-01 »): « 1er décembre 2026 ». A calendar date,
// always with its year: it has no time, so no time zone moves it.
export function cycleDay(isoDay) {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(isoDay) ?? [];
  return months[month - 1] && day >= 1 && day <= 31 ? writtenDay({ day: Number(day), month: Number(month), year: Number(year) }) : String(isoDay);
}
