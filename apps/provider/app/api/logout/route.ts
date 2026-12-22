import { protectedForm } from '../../../lib/forms';
import { signInPath } from '../../../src/sign-in-path';

export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  return new Response(null, {
    status: 303,
    headers: {
      // The plain connexion screen: the cookie is erased, no session expired.
      Location: signInPath,
      'Set-Cookie': result.runtime.access.signOut(result.auth.id),
    },
  });
}
