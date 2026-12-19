import type { LogoFile } from '../src/workspaces.ts';

// A logo file as the console shows it to a signed-in session: an image of its own origin, never cached, which
// nothing in the file can run from.
export function logoImage(file: Pick<LogoFile, 'type' | 'content'>) {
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
