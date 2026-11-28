import { readForm } from '../../../lib/forms';
import { providerRuntime } from '../../../lib/runtime';

export async function POST(request: Request) {
  const { access } = providerRuntime();
  if (request.headers.get('origin') !== access.origin) return new Response(null, { status: 403 });
  if (access.sessionFor(request.headers.get('cookie'))) return new Response(null, { status: 204 });

  const form = await readForm(request);
  if (form instanceof Response) return form;
  const result = access.signIn(form);
  switch (result.status) {
    case 204: return new Response(null, { status: 204, headers: { 'Set-Cookie': result.cookie } });
    case 429: return new Response(null, { status: 429, headers: { 'Retry-After': String(result.retryAfter) } });
    case 401: return new Response(null, { status: 401 });
  }
}
