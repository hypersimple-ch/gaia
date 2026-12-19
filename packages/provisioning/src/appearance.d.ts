export const gaiaNavy: '#263e6c';
/** Whether a #RRGGBB colour counts as grey: under 16 % of HSL saturation. */
export function isGreyColour(hex: string): boolean;
export function brandShades(primary: string): (navyReference: string) => string;
/** The couleur primaire corrigée: the one colour the screens paint for a validated #RRGGBB primary color. */
export function correctedPrimary(primary: string): string;
/**
 * Why the screens paint another colour than the validated #RRGGBB primary colour, and which, in capitals (#235):
 * too pale for white, or grey. Null when they paint it as written.
 */
export function primaryCorrection(primary: string): { reason: 'pale' | 'grey'; shown: string } | null;
/** The input is a validated #RRGGBB primary color. */
export function brandContrast(primary: string): { foreground: '#000' | '#fff'; ratio: number };
/** The input is a validated #RRGGBB primary color. */
export function brandActionPalette(primary: string): {
  foreground: '#000' | '#fff';
  hover: string;
  neutralSurface: string;
  modifierText: string;
};
