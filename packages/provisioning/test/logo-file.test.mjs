import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readLogoFile } from '../src/logo-file.js';

const bytes = (text) => new TextEncoder().encode(text);
const text = (content) => new TextDecoder().decode(content);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

test('a PNG is kept as it is, with its type and the SHA-256 of its bytes', async () => {
  const file = await readLogoFile(png);
  assert.equal(file.type, 'image/png');
  assert.deepEqual([...file.content], [...png]);
  assert.equal(file.sha256, createHash('sha256').update(png).digest('hex'));
});

test('a file that is neither SVG nor PNG by its first bytes is refused, whatever its name or its claimed type', async () => {
  assert.deepEqual(await readLogoFile(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), { error: 'format' });
  assert.deepEqual(await readLogoFile(bytes('<html><body>logo</body></html>')), { error: 'format' });
  assert.deepEqual(await readLogoFile(new Uint8Array()), { error: 'format' });
});

test('a file of more than 1 Mo is refused, 1 Mo is accepted', async () => {
  const limit = 1024 * 1024;
  const padded = (size) => {
    const file = new Uint8Array(size);
    file.set(png);
    return file;
  };
  assert.equal((await readLogoFile(padded(limit))).type, 'image/png');
  assert.deepEqual(await readLogoFile(padded(limit + 1)), { error: 'size' });
});

test('an SVG comes out cleaned: no script, no event, no link outside the drawing', async () => {
  const file = await readLogoFile(bytes(`<?xml version="1.0" encoding="UTF-8"?>
<!-- Exporté par un logiciel de dessin -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 120 40" width="120" height="40" onload="alert(1)">
  <style>.marque { fill: #F2C94C; }</style>
  <script>alert(1)</script>
  <defs><linearGradient id="degrade" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#263E6C"/></linearGradient>
    <symbol id="forme"><circle cx="20" cy="20" r="18"/></symbol></defs>
  <a href="javascript:alert(1)"><rect class="marque" width="40" height="40" onclick="alert(1)"/></a>
  <use xlink:href="#forme" fill="url(#degrade)"/>
  <use href="https://exemple.invalid/logo.svg#forme"/>
  <image href="https://exemple.invalid/photo.png" width="10" height="10"/>
  <image href="data:image/png;base64,iVBORw0KGgo=" width="10" height="10"/>
  <path d="M0 0h10" style="fill: url(https://exemple.invalid/motif.svg)"/>
  <foreignObject><div xmlns="http://www.w3.org/1999/xhtml">texte</div></foreignObject>
  <animate attributeName="href" to="javascript:alert(1)"/>
  <set attributeName="onclick" to="alert(1)"/>
  <text x="50" y="30">Été &amp; Cie</text>
</svg>`));
  assert.equal(file.type, 'image/svg+xml');
  const svg = text(file.content);
  for (const removed of ['script', 'alert', 'onload', 'onclick', 'javascript:', 'exemple.invalid', 'foreignObject', '<animate', '<set']) {
    assert.ok(!svg.includes(removed), `« ${removed} » retiré : ${svg}`);
  }
  for (const kept of ['viewBox="0 0 120 40"', '.marque { fill: #F2C94C; }', '<linearGradient id="degrade" gradientUnits="userSpaceOnUse">',
    'href="#forme"', 'fill="url(#degrade)"', 'data:image/png;base64,iVBORw0KGgo=', 'Été &amp; Cie', '<symbol id="forme">']) {
    assert.ok(svg.includes(kept), `« ${kept} » gardé : ${svg}`);
  }
  assert.equal(file.sha256, createHash('sha256').update(file.content).digest('hex'));
});

test('cleaning an SVG twice gives the same file, so that the espace finds the hash the console sent', async () => {
  const once = await readLogoFile(bytes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g fill="#fff"><path d="M0 0h10v10z"/></g></svg>'));
  const twice = await readLogoFile(once.content);
  assert.equal(twice.sha256, once.sha256);
});

// An SVG as Illustrator saves it as SVG 1.1: a comment, then the public DOCTYPE of SVG 1.1.
const illustrator = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 16.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="#1F2A44" d="M0 0h10v10z"/></svg>`;

test('an SVG with the public DOCTYPE of SVG 1.1, as Illustrator saves it, is accepted without its DOCTYPE', async () => {
  const file = await readLogoFile(bytes(illustrator));
  assert.equal(file.type, 'image/svg+xml');
  assert.doesNotMatch(text(file.content), /DOCTYPE|svg11\.dtd/);
  assert.match(text(file.content), /<path fill="#1F2A44" d="M0 0h10v10z"\/>/);
});

test('an SVG that is not well-formed, or whose DOCTYPE declares anything, is refused', async () => {
  assert.deepEqual(await readLogoFile(bytes('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>')), { error: 'format' });
  assert.deepEqual(await readLogoFile(bytes(illustrator.replace('svg11.dtd">', 'svg11.dtd" [<!ENTITY ns_svg "http://www.w3.org/2000/svg">]>'))),
    { error: 'format' });
  assert.deepEqual(await readLogoFile(bytes(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa">]>
<svg xmlns="http://www.w3.org/2000/svg"><text>&a;</text></svg>`)), { error: 'format' });
  // An <svg> element outside the SVG namespace is not an SVG drawing.
  assert.deepEqual(await readLogoFile(bytes('<svg><rect width="1" height="1"/></svg>')), { error: 'format' });
});
