import localFont from 'next/font/local';

// Keep the first readable fallback for this document if the optional window expires.
// The shared CSS already adjusts fallback sizes to match each face.
const geist = localFont({
  src: '../public/geist-variable.woff2',
  weight: '100 900',
  display: 'optional',
  adjustFontFallback: false,
  variable: '--gaia-font-geist',
});
// The code of the chat's answers (DESIGN.md, typography.code).
const geistMono = localFont({
  src: '../public/geist-mono-variable.woff2',
  weight: '100 900',
  display: 'optional',
  adjustFontFallback: false,
  variable: '--gaia-font-geist-mono',
});
const outfit = localFont({
  src: '../public/outfit-variable.woff2',
  weight: '100 900',
  display: 'optional',
  adjustFontFallback: false,
  variable: '--gaia-font-outfit',
});

export const gaiaFontClasses = `${geist.variable} ${geistMono.variable} ${outfit.variable}`;
