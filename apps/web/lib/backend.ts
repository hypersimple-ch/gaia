import type { Branding } from "@gaia/provisioning";

// feedbackEnabled: the espace collects avis d’utilisateur.
type Member = { email: string; role: "admin" | "member"; designer: boolean; feedbackEnabled: boolean };

export function backendUrl(pathname: string, search = "") {
  const origin = process.env.BACKEND_URL;
  if (!origin) throw new Error("BACKEND_URL doit être configuré.");
  const url = new URL(origin);
  url.pathname = pathname;
  url.search = search;
  url.hash = "";
  return url;
}

export async function getBranding(): Promise<Branding> {
  const response = await fetch(backendUrl("/api/branding"), { cache: "no-store" });
  if (!response.ok) throw new Error(`Lecture de la marque impossible (${response.status}).`);
  return response.json();
}

export async function googleLoginEnabled(): Promise<boolean> {
  const response = await fetch(backendUrl("/api/auth/methods"), { cache: "no-store" });
  // A backend predating this endpoint answers 404: Google login is then unavailable.
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Lecture des méthodes de connexion impossible (${response.status}).`);
  return (await response.json() as { google: boolean }).google;
}

export async function getMember(cookie: string): Promise<Member | null> {
  const response = await fetch(backendUrl("/api/me"), {
    cache: "no-store",
    headers: { cookie },
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Lecture de la session impossible (${response.status}).`);
  return response.json();
}

export type CreditAlert = { id: string; startsOn: string; endsOn: string };
type PersonalCredits = { percentUsed: number | null; exhausted: boolean; alerts: CreditAlert[] };
// What the chat shows of the credits, read by the server when the page opens, then by the page itself after an
// answer and when a conversation opens: those of the member (GET /api/credits/me) and, for an administrateur
// d’entreprise, the alerts of the enveloppe (GET /api/admin/credits/alert). Null: not read.
export type CreditStatus = { personal: PersonalCredits | null; company: { alerts: CreditAlert[] } | null };

export async function getCreditStatus(cookie: string, admin: boolean): Promise<CreditStatus> {
  async function load<T>(path: string): Promise<T | null> {
    try {
      const response = await fetch(backendUrl(path), { cache: "no-store", headers: { cookie } });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  const [personal, company] = await Promise.all([
    load<PersonalCredits>("/api/credits/me"),
    admin ? load<{ alerts: CreditAlert[] }>("/api/admin/credits/alert") : null,
  ]);
  return { personal, company };
}
