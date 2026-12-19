// Reading a logo file on a server (#232): the console when it receives the file, the espace when the console
// sends it. A file is accepted by its first bytes only, SVG or PNG, 1 Mo at most. A PNG is kept as it is; an SVG
// is cleaned: what could run a script or fetch something outside the drawing is taken out. The logo is then only
// ever shown as an image or a CSS mask, served with a sandbox: cleaning is a second wall.
import { createHash } from 'node:crypto';
import { logoMediaType, logoSizeLimit } from './logo.js';

const svgNamespace = 'http://www.w3.org/2000/svg';
// A reference inside the drawing (#id), or an image embedded in it.
const localReference = /^\s*#/;
const embeddedImage = /^\s*data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]*$/i;
// A url(…) that does not point inside the drawing.
const outsideUrl = /url\(\s*(?!['"]?\s*#)/i;

let cleaner;

// jsdom is loaded once, on the first SVG: most requests never need it.
async function svgCleaner() {
  cleaner ??= (async () => {
    const [{ JSDOM }, { default: createDOMPurify }] = await Promise.all([import('jsdom'), import('dompurify')]);
    const { window } = new JSDOM('');
    const purify = createDOMPurify(window);
    purify.addHook('uponSanitizeAttribute', (node, data) => {
      const name = data.attrName.toLowerCase();
      if (name === 'href' || name === 'xlink:href') {
        data.keepAttr = localReference.test(data.attrValue) || (node.nodeName.toLowerCase() === 'image' && embeddedImage.test(data.attrValue));
        data.forceKeepAttr = data.keepAttr || undefined;
      } else if (outsideUrl.test(data.attrValue)) {
        data.keepAttr = false;
      }
    });
    purify.addHook('uponSanitizeElement', (node, data) => {
      if (data.tagName === 'style' && (/@import/i.test(node.textContent ?? '') || outsideUrl.test(node.textContent ?? ''))) {
        node.parentNode?.removeChild(node);
      }
    });
    const serializer = new window.XMLSerializer();
    return (text) => {
      // Well-formed XML first, whose root is an SVG element; then the allowed SVG elements and attributes only,
      // with <use> for references inside the drawing. Its DOCTYPE, if any, is the public one of SVG, which declares
      // nothing (logoMediaType): it is left out with everything around the root.
      let document;
      try {
        document = new JSDOM(text, { contentType: 'image/svg+xml' }).window.document;
      } catch {
        return null;
      }
      const root = document.documentElement;
      if (root?.localName !== 'svg' || root.namespaceURI !== svgNamespace) return null;
      const body = purify.sanitize(root.outerHTML, {
        USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['use'], RETURN_DOM: true,
      });
      const svg = body.firstElementChild;
      if (svg?.localName !== 'svg' || svg.namespaceURI !== svgNamespace) return null;
      return serializer.serializeToString(svg);
    };
  })();
  return cleaner;
}

/**
 * A logo file as an espace keeps it: its type, its content (an SVG cleaned) and the SHA-256 of that content,
 * which serves as its ETag; or why it is refused.
 */
export async function readLogoFile(bytes) {
  if (bytes.length > logoSizeLimit) return { error: 'size' };
  const type = logoMediaType(bytes);
  if (!type) return { error: 'format' };
  let content = bytes;
  if (type === 'image/svg+xml') {
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { error: 'format' };
    }
    const cleaned = (await svgCleaner())(text);
    if (cleaned === null) return { error: 'format' };
    content = new TextEncoder().encode(cleaned);
    if (content.length > logoSizeLimit) return { error: 'size' };
  }
  return { type, content, sha256: createHash('sha256').update(content).digest('hex') };
}
