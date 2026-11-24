import { z } from 'zod';

export const passwordLength = { min: 12, max: 128 };

export const acceptanceInput = z.object({
  token: z.string().min(1).max(128),
  password: z.string().min(passwordLength.min).max(passwordLength.max),
}).strict();
