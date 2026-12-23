// Where the console sends who has no session (#366). The connexion screen says nothing more on a first visit or
// after a déconnexion. It says that the session expired when a page was asked with the cookie of a session the
// console no longer knows, or when an action was refused with 401: the address is written here, once.
export const signInPath = '/connexion';
const expired = 'expiree';
export const sessionExpiredPath = `${signInPath}?session=${expired}`;

// Whether the address of the connexion screen says that the session expired.
export const saysSessionExpired = (session: string | string[] | undefined) => session === expired;
