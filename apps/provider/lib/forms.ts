import { BoundedReadError, readBoundedBytes } from '../src/tenant-client.ts';
import { providerRuntime } from './runtime.ts';

export async function readForm(request: Request, byteLimit: 16_384 | 32_768 = 16_384) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    return new Response(null, { status: 400 });
  }
  try {
    const bytes = await readBoundedBytes(request.body, byteLimit, { allowEmpty: true });
    return new URLSearchParams(bytes.toString('utf8'));
  } catch {
    return new Response(null, { status: 400 });
  }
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

// A file sent from a page of the console (#232): the body is the file itself, read up to `byteLimit` bytes; the
// token of the session comes in `x-gaia-csrf` and the name of the file, encoded, in `x-gaia-file-name`. A body
// over the limit answers 413 without being read further.
export async function protectedUpload(request: Request, byteLimit: number) {
  const runtime = providerRuntime();
  const { access } = runtime;
  if (request.headers.get('origin') !== access.origin) return new Response(null, { status: 403 });
  const cookie = request.headers.get('cookie');
  const auth = access.sessionFor(cookie);
  if (!auth) return new Response(null, { status: 401 });
  if (!access.validForm(cookie, auth.session, new URLSearchParams({ csrf: request.headers.get('x-gaia-csrf') ?? '' }))) {
    return new Response(null, { status: 403 });
  }
  let name: string;
  try {
    name = decodeURIComponent(request.headers.get('x-gaia-file-name') ?? '');
  } catch {
    return new Response(null, { status: 400 });
  }
  let content: Buffer;
  try {
    content = await readBoundedBytes(request.body, byteLimit, { allowEmpty: true });
  } catch (error) {
    if (error instanceof BoundedReadError && error.code === 'too_large') {
      return new Response(null, { status: 413 });
    }
    return new Response(null, { status: 400 });
  }
  // The session may have expired or been revoked while the body was read.
  if (access.sessionFor(cookie)?.session !== auth.session) return new Response(null, { status: 403 });
  return { auth, name, content, runtime };
}
