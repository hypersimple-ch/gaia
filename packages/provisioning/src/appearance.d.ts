export const gaiaNavy: '#263e6c';
export function brandShades(primary: string): (navyReference: string) => string;
/** The input is a validated #RRGGBB primary color. */
export function brandContrast(primary: string): { foreground: '#000' | '#fff'; ratio: number };
/** The input is a validated #RRGGBB primary color. */
export function brandActionPalette(primary: string): {
  foreground: '#000' | '#fff';
  hover: string;
  border: string;
  neutralSurface: string;
  modifierText: string;
};
