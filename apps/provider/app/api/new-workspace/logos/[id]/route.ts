import { logoImage } from '../../../../../lib/logo-image';
import { providerRuntime } from '../../../../../lib/runtime';

// A logo file chosen with « Nouvel espace » and not yet sent, by its id. Only the image of a signed-in session,
// which nothing in the file can run from.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const runtime = providerRuntime();
  if (!runtime.access.sessionFor(request.headers.get('cookie'))) return new Response(null, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 404 });
  const file = await runtime.workspaces.logoFile(null, id);
  if (!file) return new Response(null, { status: 404 });
  return logoImage(file);
}
