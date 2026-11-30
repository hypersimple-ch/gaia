import { protectedForm } from '../../../lib/forms';

export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  return new Response(null, {
    status: 303,
    headers: {
      Location: '/connexion',
      'Set-Cookie': result.runtime.access.signOut(result.auth.id),
    },
  });
}
