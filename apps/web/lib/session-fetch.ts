// The application's requests to its interfaces, from the browser. An interface that answers 401 no longer
// knows the session: it expired, was ended elsewhere, or the access was withdrawn. Nothing can then work in the
// page, not even a « Réessayer »: it goes to the connexion screen, which says why, and the request it made never
// settles, so that no error shows in the meantime.
export const sessionExpiredPath = "/connexion?session=expiree";

export async function sessionFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status !== 401) return response;
  window.location.replace(sessionExpiredPath);
  return new Promise<never>(() => {});
}
