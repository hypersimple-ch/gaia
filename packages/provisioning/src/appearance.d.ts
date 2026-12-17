export const gaiaNavy: '#263e6c';
export function brandShades(primary: string): (navyReference: string) => string;
/** The couleur primaire corrigée: the one colour the screens paint for a validated #RRGGBB primary color. */
export function correctedPrimary(primary: string): string;
/** The input is a validated #RRGGBB primary color. */
export function brandContrast(primary: string): { foreground: '#000' | '#fff'; ratio: number };
/** The input is a validated #RRGGBB primary color. */
export function brandActionPalette(primary: string): {
  foreground: '#000' | '#fff';
  hover: string;
  neutralSurface: string;
  modifierText: string;
};
