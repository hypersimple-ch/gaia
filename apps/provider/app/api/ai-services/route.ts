import { protectedForm } from '../../../lib/forms.ts';

// Declaring an AI service (ticket #209): its public HTTPS endpoint, immutable once declared. A request that
// names a declared service is refused: nothing changes an endpoint.
export async function POST(request: Request) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { form, runtime } = result;
  try {
    // An endpoint is immutable: a request that names a declared service declares nothing and changes nothing.
    if (form.get('id')?.trim()) throw new runtime.AiRegistryError('L’endpoint d’un service IA est immuable\u00a0: déclarez un autre service pour une autre adresse.', 'endpoint');
    const service = runtime.aiServices.declareService(form);
    return Response.json(service, { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.AiRegistryError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 422 });
  }
}
