// Small helpers shared by the readers of the design check.

// Blanks out a match, keeping its line breaks, so that offsets and lines stay true.
export const blank = (match) => match.replace(/[^\n]/g, ' ');

// The line, from 1, of an offset in a text.
export const lineAt = (text, index) => text.slice(0, index).split('\n').length;
