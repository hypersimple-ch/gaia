export function postAuth(path: string, body: Record<string, string> = {}, signal?: AbortSignal) {
  return fetch(path, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
