import { providerRuntime } from '../../../../../../../lib/runtime';

// A logo file shown on the page Apparence: one chosen and not yet sent, by its id, or the one the espace holds
// ('logo', 'light-logo'). Only the image of a signed-in session, which nothing in the file can run from.
export async function GET(request: Request, { params }: { params: Promise<{ slug: string; reference: string }> }) {
  const runtime = providerRuntime();
  if (!runtime.access.sessionFor(request.headers.get('cookie'))) return new Response(null, { status: 401 });
  const { slug, reference } = await params;
  if (!/^(?:logo|light-logo|[0-9a-f-]{36})$/.test(reference)) return new Response(null, { status: 404 });
  const file = await runtime.workspaces.logoFile(slug, reference);
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.content), {
    headers: {
      'Content-Type': file.type,
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}
