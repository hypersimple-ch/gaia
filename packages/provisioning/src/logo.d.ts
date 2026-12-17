export type LogoMediaType = 'image/svg+xml' | 'image/png';
/** What Gaia does with a logo too clear for the light backgrounds of the application (#233). */
export type LogoCorrection = 'none' | 'darken' | 'primary' | 'plate';
export type LogoReading = { correction: 'none' | 'primary' | 'plate' } | { correction: 'darken'; displayColor: string };

export declare const logoSizeLimit: number;
export declare const logoFormatMessage: string;
export declare const logoSizeMessage: string;
export function logoMediaType(bytes: Uint8Array): LogoMediaType | null;
export function logoReading(image: { data: Uint8ClampedArray | Uint8Array }): LogoReading;
export function logoColor(reading: { correction: LogoCorrection; displayColor?: string | null }, primary: string): string | null;
