import { emailInput } from '@gaia/provisioning';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@gaia/provisioning/password';
import { z } from 'zod';

export const acceptanceInput = z.object({
  token: z.string().min(1).max(128),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
}).strict();

export const invitationPreviewInput = z.object({ token: z.string() }).strict();

export const reissueInput = z.object({ email: emailInput }).strict();

const rightsFields = { role: z.enum(['admin', 'member']), designer: z.boolean() };
export const rightsPatchInput = z.object(rightsFields).strict().partial()
  .refine(({ role, designer }) => role !== undefined || designer !== undefined);
export const companyInvitationInput = z.object({ email: emailInput, ...rightsFields }).strict();
export const invitationIdInput = z.uuid();
