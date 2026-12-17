import type { LogoMediaType } from './logo.js';

/** A logo file as an espace keeps it, or why it is refused: not SVG nor PNG by its first bytes, or over 1 Mo. */
export function readLogoFile(bytes: Uint8Array): Promise<
  { type: LogoMediaType; content: Uint8Array; sha256: string } | { error: 'format' | 'size' }
>;
