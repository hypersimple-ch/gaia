import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isProviderEmail, normalizeProviderEmail } from './login-email.ts';

const sessionLifetime = 8 * 60 * 60;
// The cookie outlives its session: for 30 days, the console tells a browser whose session ended from one that
// never had any, and its connexion screen says so (#366). A session is refused past its 8 hours all the same.
const cookieLifetime = 30 * 24 * 60 * 60;
const loginWindow = 5 * 60_000;
type Session = Readonly<{ csrf: string; until: number }>;
type Auth = { id: string; session: Session; email: string };
type LoginResult = { status: 204; cookie: string } | { status: 401 } | { status: 429; retryAfter: number };

export type ProviderAccess = {
  origin: string;
  secure: boolean;
  sessionFor(cookie: string | null | undefined): Auth | undefined;
  // Whether the browser still sends the cookie of a session the console no longer knows: it expired, or the
  // console restarted. Never without a cookie, on a first visit or after a déconnexion, which erases it.
  sessionEnded(cookie: string | null | undefined): boolean;
  signIn(credentials: URLSearchParams): LoginResult;
  validForm(cookie: string | null | undefined, expected: Session, form: URLSearchParams): boolean;
  signOut(id: string): string;
};

function digest(value: string) {
  return createHash('sha256').update(value, 'utf8').digest();
}

function allowsLocalHttp(url: URL) {
  if (url.protocol !== 'http:') return false;
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;

  const suffix = process.env.GAIA_TENANT_ORIGIN_SUFFIX ?? '';
  return /^wt-[0-9a-f]{12}\.localhost$/.test(suffix) &&
    url.hostname === `console.${suffix}` &&
    process.env.GAIA_PROVIDER_HOST === '127.0.0.1' &&
    Number(url.port) > 0 && url.port === process.env.PORT;
}

export function openProviderAccess(): ProviderAccess {
  const origin = process.env.GAIA_PROVIDER_ORIGIN ?? '';
  const publicUrl = URL.parse(origin);
  if (!publicUrl || publicUrl.origin !== origin ||
      (publicUrl.protocol !== 'https:' && !allowsLocalHttp(publicUrl))) {
    throw new Error('GAIA_PROVIDER_ORIGIN doit être l’origine HTTPS exacte de la console (HTTP autorisé uniquement en boucle locale).');
  }
  const configuredEmail = normalizeProviderEmail(process.env.GAIA_PROVIDER_EMAIL ?? '');
  const configuredPassword = process.env.GAIA_PROVIDER_PASSWORD ?? '';
  if (!isProviderEmail(configuredEmail) ||
      configuredPassword.length < 24 || configuredPassword.length > 512) {
    throw new Error('Configurez GAIA_PROVIDER_EMAIL et un GAIA_PROVIDER_PASSWORD de 24 à 512 caractères aléatoires.');
  }
  const emailDigest = digest(configuredEmail);
  const passwordDigest = digest(configuredPassword);
  const secure = publicUrl.protocol === 'https:';
  const cookieName = secure ? '__Host-gaia_provider' : 'gaia_provider';
  const sessions = new Map<string, Session>();
  const loginFailures: number[] = [];

  const sessionCookie = (id: string, seconds: number) =>
    `${cookieName}=${id}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;

  // The session a cookie names, when the console wrote it.
  function sessionId(cookie: string | null | undefined) {
    const value = cookie?.split(';').find((part) => part.trimStart().startsWith(`${cookieName}=`));
    const id = value?.trim().slice(cookieName.length + 1) ?? '';
    return /^[0-9a-f]{64}$/.test(id) ? id : undefined;
  }

  function sessionFor(cookie: string | null | undefined) {
    const id = sessionId(cookie);
    if (!id) return;
    const session = sessions.get(id);
    if (!session) return;
    if (session.until <= Date.now()) {
      sessions.delete(id);
      return;
    }
    return { id, session, email: configuredEmail };
  }

  function sessionEnded(cookie: string | null | undefined) {
    return sessionId(cookie) !== undefined && !sessionFor(cookie);
  }

  function signIn(credentials: URLSearchParams) {
    const now = Date.now();
    while (loginFailures.length && loginFailures[0] <= now - loginWindow) loginFailures.shift();
    if (loginFailures.length >= 12) {
      return { status: 429, retryAfter: Math.ceil((loginFailures[0] + loginWindow - now) / 1000) } as const;
    }
    const validEmail = timingSafeEqual(emailDigest, digest(normalizeProviderEmail(credentials.get('email') ?? '')));
    const validPassword = timingSafeEqual(passwordDigest, digest(credentials.get('password') ?? ''));
    if (!validEmail || !validPassword) {
      loginFailures.push(now);
      return { status: 401 } as const;
    }
    loginFailures.length = 0;
    for (const [id, session] of sessions) if (session.until <= now) sessions.delete(id);
    if (sessions.size >= 32) {
      const oldest = sessions.keys().next().value;
      if (oldest) sessions.delete(oldest);
    }
    const id = randomBytes(32).toString('hex');
    sessions.set(id, { csrf: randomBytes(32).toString('hex'), until: now + sessionLifetime * 1000 });
    return { status: 204, cookie: sessionCookie(id, cookieLifetime) } as const;
  }

  function validForm(cookie: string | null | undefined, expected: Session, form: URLSearchParams) {
    return sessionFor(cookie)?.session === expected &&
      timingSafeEqual(digest(form.get('csrf') ?? ''), digest(expected.csrf));
  }

  function signOut(id: string) {
    sessions.delete(id);
    return sessionCookie('', 0);
  }

  return { origin, secure, sessionFor, sessionEnded, signIn, validForm, signOut };
}
