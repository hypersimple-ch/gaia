import { createHash } from 'node:crypto';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@gaia/provisioning/password';
import { betterAuth, type Session, type User } from 'better-auth';
import type { Kysely, Transaction } from 'kysely';
import type { TenantDatabase } from './store.js';

export function authOptions(database: Kysely<TenantDatabase>, origin: string, secret: string, admission = false) {
  return {
    database: { db: database, type: 'postgres' as const, transaction: !admission },
    baseURL: origin,
    basePath: '/api/auth',
    secret,
    trustedOrigins: [origin],
    emailAndPassword: {
      enabled: true,
      disableSignUp: !admission,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    advanced: {
      // Cookies are host-only; a separate prefix also isolates local tenants on different ports.
      cookiePrefix: `gaia-${createHash('sha256').update(origin).digest('hex').slice(0, 16)}`,
      useSecureCookies: origin.startsWith('https:'),
      // Startup already migrated the schema; introspection cannot borrow another connection from this transaction.
      database: { validateSchema: !admission },
    },
    telemetry: { enabled: false },
  };
}

export async function createInvitedUser(
  transaction: Transaction<TenantDatabase>, origin: string, secret: string, email: string, password: string,
) {
  // This instance is never served over HTTP. It uses the existing transaction instead of nesting one.
  const admission = betterAuth(authOptions(transaction, origin, secret, true));
  const { user } = await admission.api.signUpEmail({ body: { name: email, email, password } });
  return user.id;
}

export async function createInvitedGoogleUser(
  transaction: Transaction<TenantDatabase>, origin: string, secret: string, email: string,
) {
  const admission = betterAuth(authOptions(transaction, origin, secret, true));
  const context = await admission.$context;
  const user = await context.internalAdapter.createUser({ name: email, email, emailVerified: true }, {
    method: 'oauth', oauth: { providerId: 'google', profile: { email } },
  });
  return user.id;
}

export type GoogleSession = { user: User; session: Session };

export async function createGoogleSession(
  transaction: Transaction<TenantDatabase>, origin: string, secret: string, id: string,
): Promise<GoogleSession> {
  const admission = betterAuth(authOptions(transaction, origin, secret, true));
  const { internalAdapter } = await admission.$context;
  const user = await internalAdapter.findUserById(id);
  if (!user) throw new Error('Google member missing');
  const session = await internalAdapter.createSession(id);
  if (!session) throw new Error('Google session could not be created');
  return { user, session };
}
