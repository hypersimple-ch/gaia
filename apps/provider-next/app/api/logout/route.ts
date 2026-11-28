import { protectedForm } from '../../../lib/forms';
import { providerRuntime } from '../../../lib/runtime';

export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  return new Response(null, {
    status: 303,
    headers: {
      Location: '/connexion',
      'Set-Cookie': providerRuntime().access.signOut(result.auth.id),
    },
  });
}
