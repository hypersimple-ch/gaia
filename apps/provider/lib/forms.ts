import { providerRuntime } from './runtime.ts';

export async function readForm(request: Request, byteLimit: 16_384 | 32_768 = 16_384) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    return new Response(null, { status: 400 });
  }
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > byteLimit) {
        void reader.cancel().catch(() => {});
        return new Response(null, { status: 400 });
      }
      chunks.push(value);
    }
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  return new URLSearchParams(Buffer.concat(chunks, size).toString('utf8'));
}

export async function protectedForm(request: Request, byteLimit?: 16_384 | 32_768) {
  const runtime = providerRuntime();
  const { access } = runtime;
  if (request.headers.get('origin') !== access.origin) return new Response(null, { status: 403 });
  const cookie = request.headers.get('cookie');
  const auth = access.sessionFor(cookie);
  if (!auth) return new Response(null, { status: 401 });
  const form = await readForm(request, byteLimit);
  if (form instanceof Response) return form;
  // An authenticated session may have expired or been revoked while the body was read.
  if (!access.validForm(cookie, auth.session, form)) return new Response(null, { status: 403 });
  return { auth, form, runtime };
}
