import { z } from 'zod';
import { logoSizeLimit } from './logo.js';

// Browsers with a strict CSP must not run Zod's generated validators or its eval probe.
if (typeof window !== 'undefined') z.config({ jitless: true });

const nameError = 'Saisissez un nom de 1 à 100 caractères, sans caractères de contrôle.';
const emailError = 'Saisissez une adresse e-mail valide.';
const colorError = 'Saisissez la couleur au format #RRGGBB.';

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const hexColor = z.string().regex(/^#[a-f\d]{6}$/i);

// `showName`: the name shows under the logo too (#235), for a logo the employees would not recognise alone. An
// apparence sent without it shows the logo alone.
export const brandingFieldsInput = z.object({
  name: z.string().trim().min(1, nameError).max(100, nameError).refine((name) => !/\p{Cc}/u.test(name), nameError),
  color: z.string().regex(/^#[a-f\d]{6}$/i, colorError).toLowerCase(),
  showName: z.boolean().default(false),
}).strict();

// The logo of an espace (#232) and its logo for a light background (#234), as the espace holds them: the
// address it serves the file at, the name the file had, its type, its size, and the SHA-256 of its content,
// which serves as its ETag. The logo also keeps what Gaia does with it when it is too clear (#233).
const logoFileName = z.string().trim().min(1).max(255).refine((name) => !/\p{Cc}/u.test(name));
const logoCorrectionInput = z.enum(['none', 'darken', 'primary', 'plate', 'partly-white', 'own-background']);
const logoMediaTypeInput = z.enum(['image/svg+xml', 'image/png']);
const storedLogo = z.object({
  url: z.string().regex(/^\/api\/branding\/(?:logo|light-logo)\?v=[0-9a-f]{16}$/),
  name: logoFileName,
  type: logoMediaTypeInput,
  size: z.number().int().min(1).max(logoSizeLimit),
  sha256,
}).strict();
// A darkened logo has the colour it is shown in; the others have none.
const withDisplayColor = (logo) => (logo.correction === 'darken') === (logo.displayColor !== undefined);
const brandLogo = storedLogo.extend({ correction: logoCorrectionInput, displayColor: hexColor.optional() }).strict()
  .refine(withDisplayColor);

export const brandingInput = brandingFieldsInput.extend({
  logo: brandLogo.nullable(),
  lightLogo: storedLogo.nullable(),
}).strict();

// A change of logo, as the console sends it with the apparence: none, the one the espace holds (by its hash,
// so that a logo changed meanwhile is not kept unknowingly), or a new file, in base64.
const fileContent = z.base64().max(Math.ceil(logoSizeLimit / 3) * 4);
const keptLogo = z.object({ keep: sha256 }).strict();
const sentLogo = z.object({
  name: logoFileName, content: fileContent, correction: logoCorrectionInput, displayColor: hexColor.optional(),
}).strict().refine(withDisplayColor);
const sentLightLogo = z.object({ name: logoFileName, content: fileContent }).strict();

export const brandingUpdateInput = brandingFieldsInput.extend({
  logo: z.union([z.null(), keptLogo, sentLogo]),
  lightLogo: z.union([z.null(), keptLogo, sentLightLogo]),
}).strict();

export const emailInput = z.string().trim().toLowerCase().max(254, emailError).pipe(z.email(emailError));

export const provisionInput = brandingFieldsInput.extend({
  email: emailInput,
}).strict();

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from './password.js';
