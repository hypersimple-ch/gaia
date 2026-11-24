import { z } from 'zod';

export const passwordLength = { min: 12, max: 128 };

function isLogoUrl(value: string): boolean {
  if (!value) return true;
  if (/[\\\x00-\x20\x7f]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

export const provisionInput = z.object({
  name: z.string().trim().min(1).max(100),
  logoUrl: z.string().max(2048).refine(isLogoUrl),
  color: z.string().regex(/^#[a-f\d]{6}$/i).toLowerCase(),
  radius: z.int().min(0).max(48),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
}).strict();

export type ProvisionInput = z.infer<typeof provisionInput>;
export type Branding = Omit<ProvisionInput, 'email'>;

export const acceptanceInput = z.object({
  token: z.string().min(1).max(128),
  password: z.string().min(passwordLength.min).max(passwordLength.max),
}).strict();
