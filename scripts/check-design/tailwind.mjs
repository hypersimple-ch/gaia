// Reads hand-written Tailwind arbitrary values (`bg-[#263E6C]`, `rounded-[13px]`…) from class names, so
// that tokens cannot be bypassed through a class.

const arbitrary = /(?<![\w-])(rounded(?:-[a-z]+)?|bg|text|shadow|border(?:-[a-z]+)?)-\[([^\]\s'"`]+)\]/g;

// Each arbitrary value of a text holding class names, with its class, the utility that carries it, the type hint
// Tailwind allows (`text-[length:…]`) and the offset of the value. Underscores stand for spaces.
// A value that calls Tailwind's theme() cannot be resolved here and is left out.
export function* arbitraryValues(text) {
  for (const match of text.matchAll(arbitrary)) {
    const [className, utility, raw] = match;
    if (/\btheme\(/.test(raw)) continue;
    const hint = /^([a-z-]+):(?!:)/.exec(raw);
    const start = match.index + utility.length + 2 + (hint ? hint[0].length : 0);
    yield {
      className,
      utility: utility.replace(/-.*/, ''),
      typeHint: hint?.[1],
      // An image URL is a path, not a colour: its contents are blanked out, keeping offsets.
      value: raw.slice(hint ? hint[0].length : 0).replaceAll('_', ' ').replace(/(?<=\burl\()[^)]*/gi, (url) => ' '.repeat(url.length)),
      offset: start,
    };
  }
}
