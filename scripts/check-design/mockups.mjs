// The delivered mockups of the application (docs/design/), measured in a browser for the page of
// verification of DESIGN.md (#247): every element that shows a short text, with the values the rendered
// design check compares, so that a line of the page can say what the mockup gave the same element.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// The last round of mockups of the application.
export const mockupFolder = 'docs/design/gaia-2026-11-25/interface/tour-10-2026-11-25';

// Runs in a mockup. Every element that shows a text of at most 80 characters, with its kind, its text and
// its computed values; its size only when it is drawn. Colours are written #RRGGBB, or transparent.
function measure() {
  const hex = (colour) => {
    const [r, g, b, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number);
    if (r === undefined) return colour;
    if (a === 0) return 'transparent';
    const written = `#${[r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    return a < 1 ? `${written} à ${Math.round(a * 100)} %` : written;
  };
  const found = [];
  for (const element of document.body.querySelectorAll('*')) {
    if (['script', 'style', 'template'].includes(element.localName) || element.closest('svg')) continue;
    const text = (element.getAttribute('aria-label') ?? element.innerText ?? '').trim().replace(/\s+/g, ' ');
    if (!text || text.length > 80) continue;
    const style = getComputedStyle(element);
    const { width, height } = element.getBoundingClientRect();
    const drawn = width > 0 && height > 0;
    const px = (value) => `${Math.round(value * 10) / 10}px`;
    found.push({
      tag: element.localName, text,
      width: drawn ? px(width) : null, height: drawn ? px(height) : null,
      values: {
        background: hex(style.backgroundColor), color: hex(style.color), radius: style.borderTopLeftRadius,
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing, minHeight: style.minHeight,
        padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' '),
        height: drawn ? px(height) : null, width: drawn ? px(width) : null,
      },
    });
  }
  return found;
}

// The elements of every mockup of `folder` (under `root`), each with the mockup it is in, measured at
// 1366 px wide in `browser`. Nothing is fetched from the network: a mockup that asks is shown without it.
export async function measureMockups(browser, root, folder = mockupFolder) {
  const files = readdirSync(join(root, folder)).filter((name) => name.endsWith('.html')).sort();
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  try {
    await context.route('**/*', (route) => (route.request().url().startsWith('file:') ? route.continue() : route.abort('blockedbyclient')));
    const elements = [];
    for (const file of files) {
      const page = await context.newPage();
      await page.goto(pathToFileURL(join(root, folder, file)).href, { waitUntil: 'load' });
      elements.push(...(await page.evaluate(measure)).map((element) => ({ file, ...element })));
      await page.close();
    }
    return elements;
  } finally {
    await context.close();
  }
}
