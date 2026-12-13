// The connexion screen as the rendered design check shows it: the answers the browser gives in place of the
// espace d'entreprise's sign-in, with the status and in the shape of its real answers (better-auth's);
// apps/backend/test/admission.test.mjs compares them. Every made-up answer of the connexion lives here.
import { answered } from './answers.mjs';

// A password that is not the account's (POST /api/auth/sign-in/email). Answered in the browser: a real
// attempt would count against the espace's limit of sign-in attempts, from one state to the next.
export const wrongPassword = answered(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' });
