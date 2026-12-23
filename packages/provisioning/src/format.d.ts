/** A moment: a date, its ISO text or its milliseconds. */
type Moment = Date | string | number;

/** A date and its time in a sentence, in Zurich: « 21 décembre à 14:05 » (never « Aujourd’hui »). */
export function dateInSentence(value: Moment, now?: Moment): string;
/** A date and its time in a list or a table, in Zurich: « 21 décembre, 14:05 », « Aujourd’hui, 14:05 ». */
export function dateInList(value: Moment, now?: Moment): string;
/** A day alone in a sentence: « 21 décembre », with its year when it is not the current one. */
export function dayInSentence(value: Moment, now?: Moment): string;
/** A day alone in a list or a table: « 21 décembre », « Aujourd’hui » the same day. */
export function dayInList(value: Moment, now?: Moment): string;
/** A time in Zurich: « 14:05 ». */
export function timeOfDay(value: Moment): string;
/** A day of a credit cycle (« 2026-12-01 »), a calendar date always written with its year: « 1er décembre 2026 ». */
export function cycleDay(isoDay: string): string;
/** A number, thousands separated by a no-break space (U+00A0), decimals after a comma: « 12 000 », « 1 234,5 ». */
export function writtenNumber(value: number): string;
/** A percentage, its sign after a no-break space (U+00A0): « 42 % ». */
export function writtenPercent(value: number): string;
