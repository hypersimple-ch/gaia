export type LogoMediaType = 'image/svg+xml' | 'image/png';
/**
 * What Gaia does with a logo too clear for the light backgrounds of the application (#233, #353): nothing, the
 * same colour darkened, the couleur primaire, a white plate; or nothing again, for a logo with a white part and
 * no background ('partly-white': the console warns) and for a logo too clear kept on a background of its own
 * ('own-background'). Under any reading but 'none', the logo for a light background replaces the logo.
 */
export type LogoCorrection = 'none' | 'darken' | 'primary' | 'plate' | 'partly-white' | 'own-background';
export type LogoReading = { correction: Exclude<LogoCorrection, 'darken'> } | { correction: 'darken'; displayColor: string };

export declare const logoSizeLimit: number;
export declare const logoFormatMessage: string;
export declare const logoSizeMessage: string;
export function logoMediaType(bytes: Uint8Array): LogoMediaType | null;
export function logoReading(image: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }): LogoReading;
export function logoColor(reading: { correction: LogoCorrection; displayColor?: string | null }, primary: string): string | null;
