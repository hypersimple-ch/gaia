import { protectedForm } from '../../../../../lib/forms.ts';
import { assignmentView, parseAssignmentForm, resolveChoice } from '../../../../../src/ai-assignments.ts';

// Assigning an exact pre-registered model to a chat usage of an espace (ticket #212): the console pushes the
// connection (write-only key) and the AI route to the concerned instance over the administration channel,
// then confirms the applied state. A service and a key alone are never a valid choice.
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const result = await protectedForm(request);
  if (result instanceof Response) return result;
  const { slug } = await params;
  const { form, runtime } = result;
  try {
    const choice = parseAssignmentForm(form);
    const model = resolveChoice(runtime.aiServices, choice);
    const routeId = form.get('routeId')?.trim() || `route-${model.id}`;
    await runtime.workspaces.pushInferenceConnection(slug, runtime.aiServices.connectionPush(model.connectionId));
    const stored = await runtime.workspaces.pushInferenceRoute(slug, routeId, {
      connectionId: model.connectionId, model: model.modelId, usage: choice.usage, name: choice.name,
      inputCreditsPerMillion: choice.inputCreditsPerMillion, outputCreditsPerMillion: choice.outputCreditsPerMillion,
    });
    return Response.json(assignmentView(runtime.aiServices, stored), { status: 201 });
  } catch (error) {
    if (!(error instanceof runtime.InputError)) throw error;
    return Response.json({ error: error.message, field: error.field }, { status: 400 });
  }
}