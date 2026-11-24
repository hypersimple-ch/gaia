import type { ZodType } from 'zod';

export type Branding = { name: string; logoUrl: string; color: string; radius: number };
export type ProvisionInput = Branding & { email: string };
export type ProvisionedInvitation = { invitationUrl: string; expiresAt: string };

export const provisionInput: ZodType<ProvisionInput>;
