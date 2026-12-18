import type { ZodType } from 'zod';
import type { LogoCorrection, LogoMediaType } from './logo.js';

/** `showName`: the name shows under the logo too (#235). */
export type BrandingFields = { name: string; color: string; showName: boolean };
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

// What a schema reads: `showName` may be left out, and reads as false.
type WithOptionalShowName<T> = Omit<T, 'showName'> & { showName?: boolean };
export const brandingFieldsInput: ZodType<BrandingFields, WithOptionalShowName<BrandingFields>>;
export const brandingInput: ZodType<Branding, WithOptionalShowName<Branding>>;
export const brandingUpdateInput: ZodType<BrandingUpdate, WithOptionalShowName<BrandingUpdate>>;
export const emailInput: ZodType<string>;
export const provisionInput: ZodType<ProvisionInput, WithOptionalShowName<ProvisionInput>>;

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
