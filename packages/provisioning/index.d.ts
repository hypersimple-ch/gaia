import type { ZodType } from 'zod';

export type Branding = { name: string; logoUrl: string; color: string; radius: number };
export type ProvisionInput = Branding & { email: string };
export type ProvisionedInvitation = { invitationUrl: string; expiresAt: string };

export const brandingInput: ZodType<Branding>;
export const emailInput: ZodType<string>;
export const provisionInput: ZodType<ProvisionInput>;

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
