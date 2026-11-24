export type Branding = {
  name: string;
  logoUrl: string;
  color: string;
  radius: number;
};

type Member = { email: string; role: string };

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

export async function getMember(cookie: string): Promise<Member | null> {
  const response = await fetch(backendUrl("/api/me"), {
    cache: "no-store",
    headers: { cookie },
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Lecture de la session impossible (${response.status}).`);
  return response.json();
}
