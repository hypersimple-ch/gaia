import { emailInput } from '@gaia/provisioning';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@gaia/provisioning/password';
import { z } from 'zod';

export const acceptanceInput = z.object({
  token: z.string().min(1).max(128),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
}).strict();

export const invitationPreviewInput = z.object({ token: z.string() }).strict();

export const reissueInput = z.object({ email: emailInput }).strict();

export const googleLoginSettingInput = z.object({
  google: z.boolean(),
  revision: z.number().int().min(0).max(2_147_483_647),
}).strict();

const rightsFields = { role: z.enum(['admin', 'member']), designer: z.boolean() };
export const rightsPatchInput = z.object(rightsFields).strict().partial()
  .refine(({ role, designer }) => role !== undefined || designer !== undefined);
export const companyInvitationInput = z.object({ email: emailInput, ...rightsFields }).strict();
export const invitationIdInput = z.uuid();

const creditsAmount = z.number().int().min(0).max(2_147_483_647);

export const creditCycleInput = z.object({
  startsOn: z.iso.date().refine((date) => !date.startsWith('0000-')),
  endsOn: z.iso.date().refine((date) => !date.startsWith('0000-')),
  envelope: creditsAmount,
}).strict();

export const creditAdjustmentInput = z.object({
  cycleId: z.uuid(),
  expectedEnvelope: creditsAmount,
  expectedNextEnvelope: creditsAmount,
  kind: z.enum(['recurring', 'supplement']),
  amount: creditsAmount,
  actor: z.string().trim().toLowerCase().max(254).regex(/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u),
}).strict().refine(({ kind, amount }) => kind !== 'supplement' || amount > 0);

const optionalCreditLimit = creditsAmount.nullable();

export const creditLimitsInput = z.object({
  cycleId: z.uuid(),
  limits: z.array(z.object({
    memberId: z.string().min(1).max(128),
    previousLimit: optionalCreditLimit,
    limit: optionalCreditLimit,
  }).strict()).min(1),
}).strict().refine(({ limits }) =>
  new Set(limits.map(({ memberId }) => memberId)).size === limits.length);

export const creditAlertInput = z.object({ scope: z.enum(['company', 'individual']) }).strict();
export const creditAlertIdInput = z.uuid();
