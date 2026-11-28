import { z } from 'zod';

// Browsers with a strict CSP must not run Zod's generated validators or its eval probe.
if (typeof window !== 'undefined') z.config({ jitless: true });

function isLogoUrl(value) {
  if (!value) return true;
  if (/[\\\s\p{Cc}]/u.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  if (!/^https:\/\//i.test(value)) return false;
  const url = URL.parse(value);
  return url !== null && !url.username && !url.password;
}

const nameError = 'Saisissez un nom de 1 à 100 caractères, sans caractères de contrôle.';
const logoError = 'Saisissez une URL HTTPS sans identifiants ou un chemin local comme /gaia.svg, sans espace.';
const emailError = 'Saisissez une adresse e-mail valide.';

export const brandingInput = z.object({
  name: z.string().trim().min(1, nameError).max(100, nameError).refine((name) => !/\p{Cc}/u.test(name), nameError),
  logoUrl: z.string().max(2048, logoError).refine(isLogoUrl, logoError),
  color: z.string().regex(/^#[a-f\d]{6}$/i, 'Saisissez la couleur au format #RRGGBB.').toLowerCase(),
}).strict();

export const emailInput = z.string().trim().toLowerCase().max(254, emailError).pipe(z.email(emailError));

export const provisionInput = brandingInput.extend({
  email: emailInput,
}).strict();

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
