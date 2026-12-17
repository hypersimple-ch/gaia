import type { ZodType } from 'zod';
import type { LogoCorrection, LogoMediaType } from './logo.js';

export type BrandingFields = { name: string; color: string };
/** A logo file the espace holds, served at `url` on its own origin. */
export type StoredLogo = { url: string; name: string; type: LogoMediaType; size: number; sha256: string };
/** The logo of the espace, with what Gaia does with it when it is too clear (#233). */
export type BrandLogo = StoredLogo & { correction: LogoCorrection; displayColor?: string };
export type Branding = BrandingFields & { logo: BrandLogo | null; lightLogo: StoredLogo | null };
export type LogoChange = null | { keep: string } | { name: string; content: string };
export type BrandingUpdate = BrandingFields & {
  logo: null | { keep: string } | { name: string; content: string; correction: LogoCorrection; displayColor?: string };
  lightLogo: LogoChange;
};
export type ProvisionInput = BrandingFields & { email: string };
export type ProvisionedInvitation = { invitationUrl: string; expiresAt: string };

export const brandingFieldsInput: ZodType<BrandingFields>;
export const brandingInput: ZodType<Branding>;
export const brandingUpdateInput: ZodType<BrandingUpdate>;
export const logoFileName: ZodType<string>;
export const logoCorrectionInput: ZodType<LogoCorrection>;
export const emailInput: ZodType<string>;
export const provisionInput: ZodType<ProvisionInput>;

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
