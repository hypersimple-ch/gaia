import { z } from 'zod';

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
const radiusError = 'Saisissez un rayon entier de 0 à 48 pixels.';

export const brandingInput = z.object({
  name: z.string().trim().min(1, nameError).max(100, nameError).refine((name) => !/\p{Cc}/u.test(name), nameError),
  logoUrl: z.string().max(2048, logoError).refine(isLogoUrl, logoError),
  color: z.string().regex(/^#[a-f\d]{6}$/i, 'Saisissez la couleur au format #RRGGBB.').toLowerCase(),
  radius: z.int(radiusError).min(0, radiusError).max(48, radiusError),
}).strict();

export const emailInput = z.string().trim().toLowerCase().max(254, emailError).pipe(z.email(emailError));

export const provisionInput = brandingInput.extend({
  email: emailInput,
}).strict();

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
