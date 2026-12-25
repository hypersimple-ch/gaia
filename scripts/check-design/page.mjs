// The rendered design check, over the pages of one run. On each page, it compares the computed style of every
// element matched by a component's selectors with every property its DESIGN.md entry declares, and reports
// the interactive elements no entry describes, and measures what the rules of contrast and distinction need
// (contrast.mjs); it reports the fields marked invalid that no error sentence explains, the pictograms
// before a text that are off its first line or shrunk, the texts a box clips and, at a phone's width, a
// document that scrolls horizontally; and it measures the logo of the apparence (logo.mjs). Under forced
// colours, it only measures the borders of buttons and fields, and the colours of the pictograms. Over the
// whole run, it reports the entries and the selector exceptions that matched nothing. Elements a selector
// exception matches are exempt from every rule.
import { writeFileSync } from 'node:fs';
import { paintedPrimary, shadesOf, shownApparence, shownLogo, textOnPrimary } from './apparences.mjs';
import { colourLiterals, hexToRgb, renderedColour, rgbToHex, sameRgb } from './colours.mjs';
import { focusFindings, forcedColoursFindings, legibilityFindings, surfaceBehind, toldByText, withFills } from './contrast.mjs';
import { componentProperties, DesignError, focusRules, ofLogo, screenRules } from './design.mjs';
import { logoFindings } from './logo.mjs';
import { movementsOf, reducedMotionFindings } from './motion.mjs';

// The computed properties the comparison reads.
const properties = ['background-color', 'color', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-right-radius', 'border-bottom-left-radius', 'font-family', 'font-size', 'font-weight', 'line-height',
  'letter-spacing', 'min-height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'corner-top-left-shape', 'corner-top-right-shape', 'corner-bottom-right-shape', 'corner-bottom-left-shape',
  ...['top', 'right', 'bottom', 'left'].flatMap((side) => ['color', 'width', 'style'].map((part) => `border-${side}-${part}`))];

// The accessible roles of the elements a user acts on. An element with one of them must be described by a
// component entry, or exempted.
const interactiveRoles = ['button', 'link', 'textbox', 'checkbox', 'tab', 'menuitem', 'combobox', 'switch'];

// Runs in the page. For each component, the elements its selectors match, each once, with their box and
// computed style, and the boxes behind them as nodes (`surfaces`, see contrast.mjs), each element naming its
// own; for each selector exception, whether it matches; the interactive elements that no selector matches;
// when `surveyPaint` is set, the colours every element paints, as computed; and what the
// rules of contrast and distinction measure, `primaries` being the selectors of the primary actions; the
// fields marked invalid without an error sentence; the pictograms placed before a text; when `narrow` is
// set, the overflow of the document; when `wide` is set, what is stretched (encadrés, `encadres` being their
// selectors, and searches); the clipped texts, but for the name of the company (`entreprise`) when it
// ends in « … » because it needs to, or sits beside the logo (`logo`, an address); with `decodeLogo`, the
// images that show the logo, each decoded. When `forcedColours` is set, only the exceptions, the borders of buttons and fields, and the
// pictograms that are not in the colour of the text beside them. A hidden element is not on screen: it is
// left out. An exempted element is only counted. With `focusOnly`, only the focus indicators are measured, and
// the exceptions of a rule of the focus (`focusExceptions`) are matched: measuring them moves the focus, and a
// page may change when it does. With `hovered`, the index of a control of `interactive`, only what the pointer
// over it may change is measured (`scope`): the box that draws it, what it contains and its ancestors, for the
// component entries, the paint and the contrast of its texts and of its boundary; once the page shows the
// pointer just moved (`settle`). A control the pointer is not measured over (hidden, disabled, exempted, out of
// reach) is `skipped`.
async function collect({ components, exceptions, focusExceptions = [], interactive, properties, surveyPaint, focusOnly, primaries, narrow, wide = false, encadres = [], hovered = null, settle = false, forcedColours, logo, logoName, decodeLogo, entreprise }) {
  // The page under the pointer just moved, as it shows: React marks a hovered control at its next render, and a
  // transition is played to its end.
  if (settle) {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
    for (const animation of document.getAnimations()) if (animation instanceof CSSTransition) animation.finish();
  }
  const shown = (element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0
      && element.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true });
  };
  const matching = (selector) => {
    try { return [...document.querySelectorAll(selector)]; }
    catch { return null; }
  };
  // An element by its tag, its id and its first two classes; `describe` adds its label or its text.
  const nameOf = (element) => `${element.localName}${element.id ? `#${element.id}` : ''}${[...element.classList].slice(0, 2).map((name) => `.${name}`).join('')}`;
  const describe = (element) => {
    const text = (element.getAttribute('aria-label') ?? element.innerText ?? '').trim().replace(/\s+/g, ' ');
    const name = nameOf(element);
    return text ? `${name} « ${text.length > 40 ? `${text.slice(0, 40)}…` : text} »` : name;
  };
  // Where an element is drawn, in pixels of the page, from the top left corner of the document: where a
  // screenshot of the whole page shows it.
  const boxOf = (element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const round = (value) => Math.round(value * 10) / 10;
    return { x: round(left + window.scrollX), y: round(top + window.scrollY), width: round(width), height: round(height) };
  };

  // A border or an outline paints when it has a style and a width.
  const painting = (style, width) => !['none', 'hidden'].includes(style) && Number.parseFloat(width) > 0;
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  // Text of the element itself, not only of its children.
  const hasOwnText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  // The states that mark an element as selected, checked, pressed or current.
  const selectedState = '[aria-selected="true"], [aria-checked="true"], [aria-checked="mixed"], [aria-pressed="true"], '
    + '[aria-current]:not([aria-current="false"]), :checked:not(option), [data-selected]';
  // Each interactive element with its role, the first it is found under.
  const roles = new Map();
  for (const { element, role } of interactive) if (!roles.has(element)) roles.set(element, role);
  const controlElements = new Set(roles.keys());
  // The roles of the controls a text they show names: a button or a link that shows a text is found by it.
  // A field, a drop-down list, a checkbox or a switch is found by its box, whatever text goes with it.
  const rolesNamedByText = new Set(['button', 'link']);
  // The marks that draw a control's boundary, a selection indicator, a focus indicator, and all marks: these,
  // the text and the drawing of a pictogram in the colour of the text.
  const boundaryKinds = new Set(['fond', 'contour', 'contour extérieur', 'anneau']);
  const selectionKinds = new Set([...boundaryKinds, 'icône']);
  const focusKinds = new Set([...selectionKinds, 'soulignement']);
  const allKinds = new Set([...focusKinds, 'texte', 'pictogramme']);
  // What disables a control.
  const disabling = ['disabled', 'aria-disabled', 'data-disabled'];
  // A key that finds the same mark in another measure of the same page.
  const keys = new Map();
  const keyOfMark = ({ element, pseudo, kind, side }) => {
    if (!keys.has(element)) keys.set(element, keys.size);
    return `${keys.get(element)}${pseudo}|${kind}|${side}`;
  };

  const exempt = new Set();
  const exceptionsFound = exceptions.map(({ selector }) => {
    const candidates = matching(selector);
    if (!candidates) return { unreadable: true };
    const elements = candidates.filter(shown);
    for (const element of elements) exempt.add(element);
    return { matched: elements.length > 0 };
  });

  // Under forced colours, only the borders of buttons and fields, and the colours of the pictograms, are measured.
  if (forcedColours) return { exceptions: exceptionsFound, forced: { ...forcedBorders(), pictograms: forcedPictograms() } };

  // The elements each exception of a rule of the focus exempts from that rule, by rule.
  const exemptFrom = new Map();
  const focusExceptionsFound = focusExceptions.map(({ selector, rule }) => {
    const candidates = matching(selector);
    if (!candidates) return { unreadable: true };
    const elements = candidates.filter(shown);
    if (!exemptFrom.has(rule)) exemptFrom.set(rule, new Set());
    for (const element of elements) exemptFrom.get(rule).add(element);
    return { matched: elements.length > 0 };
  });
  if (focusOnly) return { exceptions: exceptionsFound, focusExceptions: focusExceptionsFound, focus: await focusIndicators() };

  const scope = hovered === null ? null : hoverScope(interactive[hovered].element);
  if (scope === undefined) return { exceptions: exceptionsFound, skipped: true };
  // The elements a selector matches: in the page, or in the scope of a hovered control. Null when it cannot be read.
  const matchingHere = (selector) => {
    if (!scope) return matching(selector);
    try { return [...scope].filter((element) => element.matches(selector)); } catch { return null; }
  };

  const described = new Set();
  const surfaces = recorder();
  const componentsFound = components.map(({ selectors }) => {
    const seen = new Set();
    let matched = false;
    const bySelector = selectors.map((selector) => {
      const candidates = matchingHere(selector);
      if (!candidates) return { selector, unreadable: true };
      const elements = [];
      for (const element of candidates) {
        if (seen.has(element) || !shown(element)) continue;
        seen.add(element);
        described.add(element);
        matched = true;
        if (exempt.has(element)) continue;
        const { width, height } = element.getBoundingClientRect();
        const computed = getComputedStyle(element);
        const style = Object.fromEntries(properties.map((property) => [property, computed.getPropertyValue(property)]));
        elements.push({
          label: describe(element), box: boxOf(element), width, height, style, node: surfaces.node(element), button: roles.get(element) === 'button',
          hovered: element.matches(':hover'),
        });
      }
      return { selector, elements };
    });
    return { matched, selectors: bySelector };
  });

  // A visually hidden control is drawn by its label (a case, an interrupteur): the entry that describes the
  // label, or a box inside it, describes the control.
  const drawnAsDescribed = (element) => {
    if (!tuckedAway(element)) return false;
    const label = subjectOf(element);
    return Boolean(label) && (described.has(label) || [...label.querySelectorAll('*')].some((box) => described.has(box)));
  };
  // An element with several roles is reported once, under the first.
  const reported = new Set();
  const unknown = scope ? [] : interactive.filter(({ element }) => !reported.has(element) && reported.add(element)
    && !described.has(element) && !drawnAsDescribed(element) && !exempt.has(element) && shown(element))
    .map(({ element, role }) => ({ role, label: describe(element), box: boxOf(element) }));
  // The colours an element or one of its pseudo-elements paints, each with what it colours. A colour that
  // paints nothing is left out: a text colour without text of its own, which only passes to the children, a
  // border or an outline without width, a decoration without a line.
  const painted = [];
  if (surveyPaint) {
    const ownText = (element) => element.matches('input, textarea, select') || hasOwnText(element);
    const coloursOf = (computed, { text, shape }) => {
      const found = [];
      const add = (property, value) => { if (value && value !== 'none') found.push({ property, value }); };
      add('fond', computed.backgroundColor);
      if (computed.backgroundImage.includes('gradient')) add('fond', computed.backgroundImage);
      if (text) add('texte', computed.color);
      for (const side of sides) {
        if (painting(computed[`border${side}Style`], computed[`border${side}Width`])) add('contour', computed[`border${side}Color`]);
      }
      if (painting(computed.outlineStyle, computed.outlineWidth)) add('contour extérieur', computed.outlineColor);
      if (text && computed.textDecorationLine !== 'none') add('soulignement', computed.textDecorationColor);
      add('ombre', computed.boxShadow);
      if (text) add('ombre', computed.textShadow);
      if (shape) {
        add('remplissage', computed.fill);
        if (Number.parseFloat(computed.strokeWidth) > 0) add('trait', computed.stroke);
      }
      return found;
    };
    for (const element of scope ?? document.querySelectorAll('body *')) {
      if (exempt.has(element) || !shown(element) || element.matches('style, script')) continue;
      const shape = element instanceof SVGGeometryElement || element instanceof SVGTextContentElement;
      const found = coloursOf(getComputedStyle(element), { text: ownText(element), shape });
      for (const pseudo of ['::before', '::after']) {
        const computed = getComputedStyle(element, pseudo);
        if (['none', 'normal'].includes(computed.content) || computed.display === 'none') continue;
        const text = !['""', "''"].includes(computed.content);
        for (const { property, value } of coloursOf(computed, { text, shape: false })) found.push({ property: `${property} (${pseudo})`, value });
      }
      if (found.length) painted.push({ label: describe(element), paint: found });
    }
  }
  return {
    components: componentsFound, surfaces: surfaces.nodes, exceptions: exceptionsFound, unknown, painted,
    legibility: await survey(), errors: scope ? [] : invalidWithoutSentence(),
    overflow: narrow && !scope ? overflowing() : null, clipped: scope ? [] : clippedTexts(), logos: decodeLogo && !scope ? await logos() : [],
    pictograms: scope ? [] : pictogramsBesideTexts(), stretched: wide && !scope ? stretchedContent() : { encadres: [], searches: [] },
  };

  // What the pointer over a control may change: the box that draws it, what it contains and its ancestors, but
  // the body and the root; undefined when the control is not measured (see measuredControl), or out of reach.
  function hoverScope(element) {
    const subject = measuredControl(element);
    if (!subject || unseen(subject)) return undefined;
    return new Set([element, ...subject.querySelectorAll('*'), ...ancestry(subject)]
      .filter((node) => node !== document.body && node !== document.documentElement));
  }

  // At the width of a large screen, what is stretched (DESIGN.md: in the console and the administration, « rien n’y
  // est étiré »): each encadré set in the page that is wider than what it holds, and each search wider than 28 rem,
  // the width DESIGN.md gives the search of « Espaces ». An encadré is an element of `encadres`. It is set in the
  // page when each box around it, up to the main column (`main`, or the body), fills the one around it: inside a
  // box with a width of its own (a form of 38 rem, a column), it takes the width of that box. One that floats
  // above the page, in a dialog or in a box placed fixed or absolute, is not in the page. What it holds is its
  // texts and the elements it draws (pictograms, controls); a text that wraps fills its lines, while texts set
  // one above the other (a title over its sentence) each hold one. A hidden or exempted element is left out.
  function stretchedContent() {
    const round = (value) => Math.round(value);
    const contentWidth = (box) => {
      const style = getComputedStyle(box);
      return box.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    };
    const floats = (box) => box.matches('dialog, [role="dialog"], [role="alertdialog"], [popover]')
      || ['fixed', 'absolute'].includes(getComputedStyle(box).position);
    const inPage = (element) => {
      const column = element.closest('main, [role="main"]') ?? document.body;
      for (let box = element; box !== column; box = box.parentElement) {
        if (!box || floats(box)) return false;
        if (box !== element && box.getBoundingClientRect().width < contentWidth(box.parentElement) - 1) return false;
      }
      return true;
    };
    // The width of what an element holds, from the left of the first thing it draws to the right of the last;
    // none (null) when one of its texts wraps, as it fills its lines.
    const heldWidth = (element) => {
      let [left, right] = [Infinity, -Infinity];
      const add = (rect) => {
        if (rect.width <= 1) return;
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
      };
      const range = document.createRange();
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        if (!text.textContent.trim() || !shown(text.parentElement)) continue;
        range.selectNodeContents(text);
        const lines = [...range.getClientRects()].filter((rect) => rect.width > 1);
        // A line of the text starts below the bottom of its first.
        if (lines.some((rect) => rect.top >= lines[0].bottom - 1)) return null;
        lines.forEach(add);
      }
      for (const drawn of element.querySelectorAll('svg, img, canvas, video, input, select, textarea, button, a')) {
        if (shown(drawn)) add(drawn.getBoundingClientRect());
      }
      return right > left ? right - left : 0;
    };
    const encadresFound = [];
    const seen = new Set();
    for (const selector of encadres) {
      for (const element of matching(selector) ?? []) {
        if (seen.has(element) || !shown(element) || exempt.has(element) || !inPage(element)) continue;
        seen.add(element);
        const style = getComputedStyle(element);
        const frame = ['Left', 'Right'].reduce((sum, side) => sum + Number.parseFloat(style[`padding${side}`]) + Number.parseFloat(style[`border${side}Width`]), 0);
        const { width } = element.getBoundingClientRect();
        const held = heldWidth(element);
        const needed = held + frame;
        if (held !== null && width - needed > 1) encadresFound.push({ label: describe(element), box: boxOf(element), width: round(width), needed: round(needed) });
      }
    }
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const searches = [...document.querySelectorAll('input[type="search"], [role="searchbox"]')]
      .filter((search) => shown(search) && !exempt.has(search) && search.getBoundingClientRect().width > 28 * rem + 0.5)
      .map((search) => ({ label: describe(search), box: boxOf(search), width: round(search.getBoundingClientRect().width), rem: search.getBoundingClientRect().width / rem }));
    return { encadres: encadresFound, searches, viewport: window.innerWidth };
  }

  // Each pictogram (an svg) placed before a text, outside a control, and each ⓘ button of @gaia/ui that
  // follows a heading (`subject` says which): how far its middle lies below the middle of the first line of
  // that text (`offset`, in pixels, negative above), its box as it is drawn (`drawn`) and, when a flex box
  // can shrink it, as it is when nothing shrinks it (`whole`). A pictogram inside a button, a link or another control goes with its
  // label, which its entry describes: it is left out, and so is a hidden or exempted one, and one whose text
  // does not start beside it, as under it.
  function pictogramsBesideTexts() {
    const found = [];
    const middle = ({ top, height }) => top + height / 2;
    const measured = (subject, element, line) => {
      const box = element.getBoundingClientRect();
      found.push({
        subject, label: describe(element), box: boxOf(element), text: line.text, offset: middle(box) - middle(line.box),
        drawn: { width: box.width, height: box.height }, whole: unshrunk(element),
      });
    };
    for (const pictogram of document.querySelectorAll('svg')) {
      const holder = pictogram.parentElement;
      if (!holder || holder.closest('svg') || !shown(pictogram) || insideExempt(pictogram) || tuckedAway(pictogram)
        || ancestry(holder).some((node) => controlElements.has(node))) continue;
      const line = firstLineAfter(pictogram);
      if (line && line.box.left >= pictogram.getBoundingClientRect().right - 0.5) measured('pictogramme', pictogram, line);
    }
    for (const button of document.querySelectorAll('.gaia-info-button')) {
      const heading = button.previousElementSibling;
      if (!heading?.matches('h1, h2, h3, h4, h5, h6') || !shown(button) || insideExempt(button)) continue;
      const line = firstLineOf(heading);
      if (line) measured('bouton ⓘ', button, line);
    }
    return found;
  }

  // The first line of the text that follows an element in its parent: of the first sibling after it that shows
  // a text. Null when none does.
  function firstLineAfter(element) {
    for (let node = element.nextSibling; node; node = node.nextSibling) {
      const line = firstLineOf(node);
      if (line) return line;
    }
    return null;
  }

  // The first line of the text a node shows, a text node or an element with what it contains: the box of its
  // first letter, which is as high as its font and lies in the middle of its line, and the start of the text.
  // A hidden or visually hidden text is not shown. Null when the node shows no text.
  function firstLineOf(node) {
    if (node instanceof SVGElement) return null;
    const texts = [];
    if (node.nodeType === Node.TEXT_NODE) texts.push(node);
    else if (node instanceof Element) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) texts.push(walker.currentNode);
    }
    const range = document.createRange();
    for (const text of texts) {
      const start = text.textContent.search(/\S/);
      const parent = text.parentElement;
      if (start < 0 || !parent || parent.closest('svg, style, script') || !shown(parent) || tuckedAway(parent)) continue;
      range.setStart(text, start);
      range.setEnd(text, start + 1);
      const [box] = range.getClientRects();
      if (!box) continue;
      const shownText = text.textContent.trim().replace(/\s+/g, ' ');
      return { box, text: shownText.length > 40 ? `${shownText.slice(0, 40)}…` : shownText };
    }
    return null;
  }

  // The box of a flex item when nothing shrinks it, or null when nothing can: its own style keeps it whole
  // (flex-shrink: 0) for the time of a measure, then is put back as it was.
  function unshrunk(element) {
    const parent = element.parentElement;
    if (!parent || !/\bflex\b/.test(getComputedStyle(parent).display) || getComputedStyle(element).flexShrink === '0') return null;
    const saved = element.getAttribute('style');
    element.style.setProperty('flex-shrink', '0', 'important');
    const { width, height } = element.getBoundingClientRect();
    if (saved === null) element.removeAttribute('style');
    else element.setAttribute('style', saved);
    return { width, height };
  }

  // The element that shows a logo through a mask (#234), beside its image, which keeps the room of the logo,
  // hidden: shown, and masked by the image's address. Null for a logo shown as it is.
  function maskOf(image) {
    const address = image.currentSrc || image.src;
    return [...(image.parentElement?.children ?? [])].find((element) => element !== image && shown(element)
      && getComputedStyle(element).maskImage.includes(`url("${address}")`)) ?? null;
  }

  // Each image of the logo's address, once it has loaded or failed, unless it is exempted. A logo that loads
  // and is shown comes with the colours of its pixels that are not transparent, as rgba(), and the boxes
  // behind it as nodes (see contrast.mjs); `unreadable` when the browser refuses to read them. A logo shown
  // through a mask is measured where its image keeps its room, at the colour of the mask.
  async function logos() {
    if (!logo) return [];
    const found = [];
    for (const image of document.querySelectorAll('img')) {
      if (image.src !== logo || insideExempt(image)) continue;
      const loaded = await image.decode().then(() => true, () => false);
      // Named by its file: the address of a logo the espace holds changes with each espace.
      const label = `${describe(image)} ${logoName ?? logo}`;
      if (!loaded) {
        // A logo that is not rendered takes no room.
        if (image.checkVisibility()) found.push({ label, failed: roomOf(image) });
        continue;
      }
      const mask = shown(image) ? null : maskOf(image);
      if (!shown(image) && !mask) continue;
      const record = recorder();
      found.push({ label, ...geometryOf(image), nodes: record.nodes, node: record.node(image),
        ...await pixelsOf(image, mask && getComputedStyle(mask).backgroundColor) });
    }
    return found;
  }

  // Where an image is drawn: its natural size, its border box, its content box, how its picture fits in it
  // (object-fit, object-position) and its place, the padding box of the box that holds it.
  function geometryOf(image) {
    const computed = getComputedStyle(image);
    const length = (value) => Number.parseFloat(value) || 0;
    const box = image.getBoundingClientRect();
    const inset = (rect, style, kinds) => {
      const [top, right, bottom, left] = sides
        .map((side) => kinds.reduce((sum, kind) => sum + length(style[kind.replace('*', side)]), 0));
      return { left: rect.left + left, top: rect.top + top, width: rect.width - left - right, height: rect.height - top - bottom };
    };
    const parent = image.parentElement;
    return {
      natural: { width: image.naturalWidth, height: image.naturalHeight },
      box: { left: box.left, top: box.top, width: box.width, height: box.height },
      content: inset(box, computed, ['border*Width', 'padding*']),
      fit: computed.objectFit,
      position: computed.objectPosition,
      place: parent ? inset(parent.getBoundingClientRect(), getComputedStyle(parent), ['border*Width']) : null,
    };
  }

  // The room an element takes in the page: its box, its margins and, as an item of a flex or grid box, the
  // gap it leaves beside the other items.
  function roomOf(element) {
    const { width, height } = element.getBoundingClientRect();
    const computed = getComputedStyle(element);
    const margin = sides.some((side) => Number.parseFloat(computed[`margin${side}`]) !== 0);
    const parent = element.parentElement;
    const layout = parent && getComputedStyle(parent);
    const item = layout && /\b(flex|grid)\b/.test(layout.display) && !['absolute', 'fixed'].includes(computed.position)
      && [...parent.childNodes].some((node) => node !== element
        && (node.nodeType === Node.TEXT_NODE ? node.textContent.trim() : node instanceof Element && node.getClientRects().length > 0));
    const gap = item ? Math.max(...[layout.columnGap, layout.rowGap].map((value) => Number.parseFloat(value) || 0)) : 0;
    return { width, height, margin, gap };
  }

  // The colours of the pixels of an image that are not transparent, each once, drawn at its natural size
  // (at most 512 px on its longer side). The image is loaded again, asking its server for the right to read it.
  // Through a mask of the colour `tint` (rgb() or rgba(), as computed), each pixel shows that colour, as opaque
  // as the pixel.
  async function pixelsOf(image, tint = null) {
    const tinted = tint && /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(tint);
    if (tint && !tinted) return { unreadable: `couleur du masque illisible : ${tint}` };
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight, 1));
    const [width, height] = [image.naturalWidth, image.naturalHeight].map((side) => Math.max(1, Math.round(side * scale)));
    const copy = new Image();
    copy.crossOrigin = 'anonymous';
    copy.src = image.currentSrc || image.src;
    try {
      await copy.decode();
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width, height });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(copy, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      const colours = new Set();
      for (let index = 0; index < data.length; index += 4) {
        if (data[index + 3] === 0) continue;
        const alpha = (data[index + 3] / 255) * (tinted ? Number(tinted[4] ?? 1) : 1);
        const [red, green, blue] = tinted ? tinted.slice(1, 4) : data.slice(index, index + 3);
        colours.add(`rgba(${red}, ${green}, ${blue}, ${alpha})`);
      }
      return { colours: [...colours] };
    } catch (error) {
      return { unreadable: String(error?.message ?? error) };
    }
  }

  // The elements whose own text is clipped: a line of it lies beyond the box that clips it, across by more
  // than half a pixel, down by more than a quarter of its height. A line is as high as its font's ascent and
  // descent, which leave room above and below the letters: a tight line height, or a line Chromium sets a
  // pixel off the middle of its box, eats into that room without cutting a letter. A hidden, visually hidden
  // or exempted text, and the value of a field, are left out, and so is the name of the company when it ends in
  // « … » because it needs to (see neededEllipsis). The edge of the screen clips no text of what is out of reach
  // under an open modal box: a drawer pushes the page aside, past that edge, for as long as it is open. Without
  // such a box, a text that is inert or hidden from assistive technologies is seen all the same, and is cut as
  // it looks.
  function clippedTexts() {
    const found = [];
    const boxes = openModalBoxes();
    const logoShown = Boolean(logo) && [...document.querySelectorAll('img')]
      .some((image) => image.src === logo && image.complete && image.naturalWidth > 0 && (shown(image) || maskOf(image)));
    const range = document.createRange();
    for (const element of document.querySelectorAll('body, body *')) {
      if (element instanceof SVGElement || element.matches('style, script, input, textarea, select, option') || !shown(element)
        || insideExempt(element) || tuckedAway(element)) continue;
      const texts = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (!texts.length) continue;
      const lines = texts.flatMap((text) => {
        range.selectNodeContents(text);
        return [...range.getClientRects()];
      });
      const box = clipOf(element, 'x');
      const across = box?.screen && unseen(element) && boxes.some((modal) => !modal.contains(element)) ? null : box;
      const down = clipOf(element, 'y');
      const cutDown = (line) => down && Math.max(0, down.top - line.top) + Math.max(0, line.bottom - down.bottom) > line.height / 4 + 0.05;
      const cut = lines.some((line) => (across && (line.left < across.left - 0.5 || line.right > across.right + 0.5)) || cutDown(line));
      if (cut && !neededEllipsis(element, lines.filter((line) => !cutDown(line)), logoShown)) found.push({ label: describe(element) });
    }
    return found;
  }

  // The name of the company, in the brand of a screen, ends in « … » because it needs to when it fills all the
  // lines it is given: two on a computer; one on a phone, where it only shows without a logo. It counts the
  // lines shown, not how much of each is filled: the name wraps at words, so each line is as full as the next
  // word allows.
  function neededEllipsis(element, shownLines, logoShown) {
    if (!entreprise || element.textContent.trim() !== entreprise || !element.closest('.gaia-brand')) return false;
    if (narrow && logoShown) return false;
    const tops = shownLines.map((line) => line.top).sort((a, b) => a - b)
      .filter((top, index, sorted) => index === 0 || top - sorted[index - 1] > 1);
    return tops.length === (narrow ? 1 : 2);
  }

  // The padding box that clips an element's content along an axis: that of the nearest box, itself
  // included, whose overflow on that axis is not visible, when it clips rather than scrolls. The root and
  // the body clip across at the edges of the screen; down, the page scrolls, or is held still for a while
  // by an open dialog. Null when the content can be scrolled to.
  function clipOf(element, axis) {
    for (let node = element; node; node = node.parentElement) {
      const overflow = getComputedStyle(node)[axis === 'x' ? 'overflowX' : 'overflowY'];
      if (overflow === 'visible') continue;
      if (!['hidden', 'clip'].includes(overflow)) return null;
      if (node === document.documentElement || node === document.body) {
        return axis === 'x' ? { left: -window.scrollX, right: document.documentElement.clientWidth - window.scrollX, screen: true } : null;
      }
      const { left, top } = node.getBoundingClientRect();
      const [x, y] = [left + node.clientLeft, top + node.clientTop];
      return { left: x, right: x + node.clientWidth, top: y, bottom: y + node.clientHeight };
    }
    return null;
  }

  // How far the document scrolls horizontally, with the outermost elements that stick out past its right
  // edge, each with whether it is exempted. What lies in a region that clips or scrolls on its own, or in a
  // fixed box, does not make the document scroll. A root or a body that clips across, as an open dialog may
  // hold the page still, does not scroll: what it cuts off is a clipped text.
  function overflowing() {
    const root = document.scrollingElement ?? document.documentElement;
    const held = [document.documentElement, document.body].some((box) => ['hidden', 'clip'].includes(getComputedStyle(box).overflowX));
    if (held) return { scroll: 0, culprits: [] };
    const edge = root.clientWidth;
    const culprits = [];
    const visit = (parent) => {
      for (const element of parent.children) {
        if (element.matches('style, script') || !element.checkVisibility({ visibilityProperty: true })) continue;
        const { width, right } = element.getBoundingClientRect();
        if (width > 0 && right + window.scrollX > edge + 0.5) {
          culprits.push({ label: describe(element), exempt: insideExempt(element) });
          continue;
        }
        const computed = getComputedStyle(element);
        if (computed.overflowX === 'visible' && computed.position !== 'fixed') visit(element);
      }
    };
    visit(document.body);
    return { scroll: root.scrollWidth - root.clientWidth, culprits };
  }

  // Each button and field once, by the borders and outlines that draw it, its own and those of what it
  // contains, as forced colours leave them; a field also by those of the boxes just around it, no taller
  // than half again the field, as a field with an action beside it is drawn. A hidden, disabled or exempted
  // control is left out, and so is a field one can only read.
  function forcedBorders() {
    const record = recorder();
    const controls = [];
    const seen = new Set();
    const borderKinds = new Set(['contour', 'contour extérieur']);
    const framing = (field) => {
      const { height } = field.getBoundingClientRect();
      const boxes = [];
      for (let node = field.parentElement; node && node !== document.body && node.getBoundingClientRect().height <= height * 1.5; node = node.parentElement) {
        boxes.push(node);
      }
      return boxes;
    };
    for (const { element, role } of interactive) {
      if (!['button', 'textbox', 'combobox', 'checkbox', 'switch'].includes(role) || seen.has(element)) continue;
      seen.add(element);
      const subject = subjectOf(element);
      if (!subject || !shown(subject) || insideExempt(element) || exempt.has(subject) || inactive(element) || readOnlyOutOfReach(element)) continue;
      const boxes = [...familyOf(subject), ...(['textbox', 'combobox'].includes(role) ? framing(subject) : [])];
      controls.push({ label: describe(subject), marks: marksAround(boxes, borderKinds).map(record.mark) });
    }
    return { nodes: record.nodes, controls };
  }

  // Each pictogram (an svg) that forced colours leave in a colour of its own: its text colour, in which its
  // shapes are drawn (currentColor), or the fill or the stroke of one of its shapes, is neither the colour of
  // the text beside it, that of the element that holds it, nor the selection colour of the system
  // (Highlight), which says that a choice is the one selected. Chromium keeps the colour a style sheet gives
  // an svg (forced-color-adjust: preserve-parent-color, its default, only replaces an inherited colour). A
  // pictogram that keeps its colours on purpose (forced-color-adjust: none, its own or the one it lies under),
  // a hidden one and an exempted one are left out.
  function forcedPictograms() {
    const probe = document.createElement('span');
    probe.style.cssText = 'display: none !important; color: Highlight !important';
    document.documentElement.append(probe);
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    const kept = (node) => getComputedStyle(node).forcedColorAdjust === 'none';
    const found = [];
    for (const pictogram of document.querySelectorAll('svg')) {
      const holder = pictogram.parentElement;
      if (!holder || holder.closest('svg') || !shown(pictogram) || insideExempt(pictogram) || kept(pictogram) || kept(holder)) continue;
      const text = getComputedStyle(holder).color;
      const colours = new Set([getComputedStyle(pictogram).color]);
      for (const shape of pictogram.querySelectorAll('*')) {
        if (!(shape instanceof SVGGeometryElement || shape instanceof SVGTextContentElement) || !shown(shape) || kept(shape)) continue;
        const { fill, stroke, strokeWidth } = getComputedStyle(shape);
        if (fill !== 'none') colours.add(fill);
        if (stroke !== 'none' && Number.parseFloat(strokeWidth) > 0) colours.add(stroke);
      }
      const own = [...colours].filter((colour) => colour !== text && colour !== highlight);
      if (own.length) found.push({ label: describe(pictogram), box: boxOf(pictogram), colours: own, text });
    }
    return found;
  }

  // Each field marked invalid that no error sentence explains: its aria-errormessage points to none, or to none
  // that shows a text. A sentence linked by aria-describedby only is read as a description, not as the error of
  // the field. A field disabled, hidden or exempted is left out.
  function invalidWithoutSentence() {
    const found = [];
    for (const field of document.querySelectorAll('[aria-invalid]:not([aria-invalid="false"])')) {
      const subject = subjectOf(field);
      if (!subject || !shown(subject) || insideExempt(field) || exempt.has(subject) || inactive(field)) continue;
      const ids = (field.getAttribute('aria-errormessage') ?? '').split(/\s+/).filter(Boolean);
      const sentences = ids.map((id) => document.getElementById(id))
        .filter((sentence) => sentence && shown(sentence) && !tuckedAway(sentence) && sentence.innerText.trim());
      if (!sentences.length) found.push({ label: nameOfField(field) });
    }
    return found;
  }

  // A field as describe names it, with its accessible name: its aria-label, the texts it is labelled by, or
  // its label.
  function nameOfField(field) {
    if (field.hasAttribute('aria-label')) return describe(field);
    const labelledBy = (field.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean)
      .map((id) => document.getElementById(id)?.innerText.trim()).filter(Boolean).join(' ');
    const name = (labelledBy || field.labels?.[0]?.innerText || '').trim().replace(/\s+/g, ' ');
    return name ? `${describe(field)} « ${name} »` : describe(field);
  }

  // What the rules of contrast and distinction measure (see contrast.mjs): the boxes as nodes and the marks
  // they paint, as computed. The focus indicators are measured on their own (focusIndicators).
  async function survey() {
    const record = recorder();
    const texts = [];
    for (const element of scope ?? document.querySelectorAll('body *')) {
      if (element instanceof SVGElement || element.matches('style, script') || !shown(element) || insideExempt(element)
        || inactive(element) || unseen(element) || tuckedAway(element)) continue;
      const colour = textColour(element);
      if (colour) texts.push({ label: describe(element), ...record.mark({ element, pseudo: '', kind: 'texte', colour, over: true, inside: true }) });
    }

    // A mark with the couleur primaire in force where it is drawn, and its hover: the properties the theme of the
    // espace passes down to what a screen shows (packages/ui/src/theme.ts), empty where no theme does.
    const withPrimary = (mark) => {
      const computed = getComputedStyle(mark.element);
      const primaires = ['--gaia-accent', '--gaia-primary-hover'].map((name) => computed.getPropertyValue(name).trim()).filter(Boolean);
      return { ...record.mark(mark), primaires };
    };

    // Each control once, by what draws it, unless it is selected: its selection indicator then speaks for it.
    // Only a control whose boundary is the only cue that it is one: not a control that a text it shows names,
    // nor a field one can only read.
    const controls = [];
    for (const element of scope ? [interactive[hovered].element] : controlElements) {
      const subject = measuredControl(element);
      if (!subject || element.matches(selectedState) || subject.matches(selectedState)) continue;
      if (namedByText(element, subject)) continue;
      controls.push({ label: describe(subject), marks: marksAround(familyOf(subject), boundaryKinds).map(withPrimary) });
    }

    // Each selected element once, by what draws it, unless it lies in another one: with what it contains
    // and the pseudo-elements of its parent, which may draw a sliding indicator under it.
    const selections = [];
    const subjects = new Set();
    for (const element of scope ? [] : document.querySelectorAll(selectedState)) {
      const subject = subjectOf(element);
      if (!subject || subjects.has(subject)) continue;
      subjects.add(subject);
      if (!shown(subject) || insideExempt(element) || inactive(element) || unseen(subject)
        || subject.parentElement?.closest(selectedState)) continue;
      const marks = [...marksAround(familyOf(subject), selectionKinds),
        ...(subject.parentElement ? marksAround([subject.parentElement], selectionKinds, ['::before', '::after']) : [])];
      selections.push({ label: describe(subject), marks: marks.map(withPrimary) });
    }

    // The primary actions, by their fill.
    const primaryFills = [];
    for (const element of scope ? [] : new Set(primaries.flatMap((selector) => matching(selector) ?? []))) {
      if (!shown(element) || exempt.has(element) || inactive(element) || unseen(element)) continue;
      primaryFills.push({ label: describe(element), node: record.node(element) });
    }

    // Each disabled control once, as it is and as it would be enabled: what disables it is taken away for
    // the time of a measure, then put back as it was. A pending action is left out.
    const disabled = [];
    if (!scope) await withoutTransitions(() => {
      for (const element of controlElements) {
        const subject = subjectOf(element);
        // A pending action shows that it waits by its label, not as a disabled control.
        if (!inactive(element) || element.matches('[data-pending]') || !subject || !shown(subject) || exempt.has(element) || exempt.has(subject)) continue;
        const holders = [subject, ...ancestry(element)].filter((node) => disabling.some((name) => node.hasAttribute(name)));
        const saved = holders.map((node) => [node, [...node.attributes].map(({ name, value }) => [name, value])]);
        const asDisabled = keyedMarks(subject);
        for (const node of holders) for (const name of disabling) node.removeAttribute(name);
        const asEnabled = keyedMarks(subject);
        for (const [node, attributes] of saved) putBack(node, attributes);
        disabled.push({ label: describe(subject), disabled: asDisabled, enabled: asEnabled });
      }
    });
    return { nodes: record.nodes, texts, controls, selections, primaryFills, disabled };
  }

  // Each control that takes focus once, with the marks that change when it has keyboard focus, as they are
  // then: its own, those of what it contains, and those of its ancestors, which may draw the indicator for
  // it; whether one of them is the ring the browser draws (outline-style: auto); the boxes that cut off part of
  // a ring that changes (see cutsOf); and the rules of the focus its exceptions exempt it from. A field one can
  // only read is not a control. The focus is then put back where it was.
  async function focusIndicators() {
    const candidates = [...controlElements].filter(measuredControl);
    const marksNear = (subject) => marksAround([...familyOf(subject), ...ancestry(subject).slice(1)], focusKinds);
    // A state set on focus, by a framework, is set before the next task.
    const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });
    // A framework that shows the focus only after a key press (React Aria keeps the last pointer or key press,
    // and a focus given by a script does not change it) is told that the keyboard is in use, as a Tab would.
    // The key is sent to the document alone: no control on the page receives it.
    const pressTab = () => {
      for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { key: 'Tab', code: 'Tab', bubbles: true }));
    };
    const before = document.activeElement;
    return withoutTransitions(async () => {
      // A control is seen at rest while the focus is out of it: a page may take the focus back as soon as it
      // loses it, as a modal dialog does. Then another control is given the focus for the time of it.
      const atRest = new Map();
      // A control the page takes away once the focus leaves it (a title renamed in place, saved or put back
      // when one leaves its field) is not measured: the page shows it no more.
      const recordRest = () => {
        for (const element of candidates) {
          if (!element.isConnected) continue;
          const subject = subjectOf(element);
          if (atRest.has(element) || !subject || subject.contains(document.activeElement)) continue;
          atRest.set(element, new Map(marksNear(subject).map((mark) => [keyOfMark(mark), mark.signature])));
        }
      };
      before?.blur();
      await settle();
      recordRest();
      for (const other of candidates) {
        if (atRest.size === candidates.filter((candidate) => candidate.isConnected).length) break;
        other.focus({ preventScroll: true, focusVisible: true });
        await settle();
        recordRest();
      }
      const found = [];
      for (const element of candidates.filter((candidate) => atRest.has(candidate) && candidate.isConnected)) {
        pressTab();
        // A box that holds the focus in (a modal dialog, a drawer) answers the key by moving the focus itself,
        // maybe to this very control, as a script does: without a ring, after a click. The control gives the
        // focus up, to take it as the keyboard gives it.
        if (document.activeElement === element) element.blur();
        element.focus({ preventScroll: true, focusVisible: true });
        await settle();
        if (document.activeElement !== element) continue;
        const subject = subjectOf(element);
        const own = recorder();
        const changed = marksNear(subject).filter((mark) => atRest.get(element).get(keyOfMark(mark)) !== mark.signature);
        const rings = changed.filter(({ kind }) => kind === 'contour extérieur');
        found.push({
          label: describe(subject), nodes: own.nodes, marks: changed.map(own.mark),
          browser: rings.some(({ element: box, pseudo }) => getComputedStyle(box, pseudo || null).outlineStyle === 'auto'),
          cuts: changed.flatMap(cutsOf),
          exemptFrom: [...exemptFrom].filter(([, elements]) => elements.has(element) || elements.has(subject)).map(([rule]) => rule),
        });
      }
      if (before && before !== document.body) before.focus({ preventScroll: true });
      else document.activeElement?.blur();
      await settle();
      return found;
    });
  }

  // How far a ring reaches past the border box of the element that draws it, on each side, in pixels: an
  // outline by its offset and its width, a ring (a shadow without blur) by its spread and its offsets. Null
  // for a mark that is no ring, a ring drawn inward, and one a pseudo-element draws, whose box is out of reach.
  function reachOf({ element, pseudo, kind, side }) {
    if (pseudo) return null;
    const computed = getComputedStyle(element);
    let reach = null;
    if (kind === 'contour extérieur') {
      const past = Number.parseFloat(computed.outlineOffset) + Number.parseFloat(computed.outlineWidth);
      reach = { left: past, right: past, top: past, bottom: past };
    } else if (kind === 'anneau') {
      const shadow = computed.boxShadow.split(/,(?![^(]*\))/)[Number(side)] ?? '';
      if (/\binset\b/.test(shadow)) return null;
      const [x = 0, y = 0, , spread = 0] = [...shadow.matchAll(/(-?[\d.]+)px/g)].map(([, length]) => Number(length));
      reach = { left: spread - x, right: spread + x, top: spread - y, bottom: spread + y };
    }
    return reach && Object.values(reach).some((past) => past > 0) ? reach : null;
  }

  // The boxes that cut off part of a ring, each with the sides it cuts and by how much, in pixels (more than
  // half a pixel). A box cuts what is drawn past its padding box when its overflow is not visible: one that
  // scrolls shows all it scrolls through, but never what lies past it (a ring does not widen what scrolls); one
  // that clips shows what it shows. A box around it sees only what shows through it: a row a list scrolls past
  // its edge is cut by the list alone, if at all. A box does not clip what it draws itself, nor an element out of
  // flow whose containing block lies outside it. The root and the body, which scroll the page, are left out.
  function cutsOf(mark) {
    const reach = reachOf(mark);
    if (!reach) return [];
    const { left, right, top, bottom } = mark.element.getBoundingClientRect();
    const ring = { left: left - reach.left, right: right + reach.right, top: top - reach.top, bottom: bottom + reach.bottom };
    // What a box does to an element positioned fixed or absolute within it.
    const holdsFixed = (style) => style.transform !== 'none' || style.perspective !== 'none' || style.filter !== 'none'
      || style.backdropFilter !== 'none' || /paint|layout|strict|content/.test(style.contain) || /transform|perspective|filter/.test(style.willChange);
    const cuts = [];
    let position = getComputedStyle(mark.element).position;
    for (let node = mark.element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (position === 'fixed' && !holdsFixed(style)) continue;
      if (position === 'absolute' && style.position === 'static' && !holdsFixed(style)) continue;
      position = style.position;
      const [across, down] = [style.overflowX, style.overflowY].map((overflow) => overflow !== 'visible');
      if (!across && !down) continue;
      const scrolls = (overflow) => ['auto', 'scroll'].includes(overflow);
      const box = node.getBoundingClientRect();
      const [x, y] = [box.left + node.clientLeft - (scrolls(style.overflowX) ? node.scrollLeft : 0), box.top + node.clientTop - (scrolls(style.overflowY) ? node.scrollTop : 0)];
      const [width, height] = [scrolls(style.overflowX) ? node.scrollWidth : node.clientWidth, scrolls(style.overflowY) ? node.scrollHeight : node.clientHeight];
      const sides = [
        ...(across ? [['gauche', x - ring.left], ['droite', ring.right - (x + width)]] : []),
        ...(down ? [['haut', y - ring.top], ['bas', ring.bottom - (y + height)]] : []),
      ].filter(([, past]) => past > 0.5).map(([side, past]) => ({ side, past: Math.round(past * 10) / 10 }));
      if (sides.length) cuts.push({ by: nameOf(node), sides });
      const [shownX, shownY] = [box.left + node.clientLeft, box.top + node.clientTop];
      if (across) Object.assign(ring, { left: Math.max(ring.left, shownX), right: Math.min(ring.right, shownX + node.clientWidth) });
      if (down) Object.assign(ring, { top: Math.max(ring.top, shownY), bottom: Math.min(ring.bottom, shownY + node.clientHeight) });
      if (ring.left >= ring.right || ring.top >= ring.bottom) break;
    }
    return cuts;
  }

  // An element and its ancestors.
  function ancestry(element) {
    const chain = [];
    for (let node = element; node; node = node.parentElement) chain.push(node);
    return chain;
  }

  // All the marks of a box and of what it contains, with their own nodes, each with its key.
  function keyedMarks(subject) {
    const own = recorder();
    const marks = marksAround(familyOf(subject), allKinds).map((mark) => ({ key: keyOfMark(mark), ...own.mark(mark) }));
    return { nodes: own.nodes, marks };
  }

  // Puts the attributes of an element back as they were, in their order.
  function putBack(node, attributes) {
    for (const { name } of [...node.attributes]) node.removeAttribute(name);
    for (const [name, value] of attributes) node.setAttribute(name, value);
  }

  // Measures with every transition turned off, so that a change of state shows at once, as it ends.
  async function withoutTransitions(measure) {
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { transition: none !important; }';
    document.head.append(style);
    try {
      return await measure();
    } finally {
      // The page is restyled as it was before the transitions come back.
      document.documentElement.getBoundingClientRect();
      style.remove();
    }
  }

  // The marks of boxes and of their pseudo-elements.
  function marksAround(boxes, kinds, pseudos = ['', '::before', '::after']) {
    return boxes.flatMap((box) => pseudos.flatMap((pseudo) => marksOf(box, pseudo, kinds)));
  }

  // The box a control is seen as: itself, or the label of a visually hidden control.
  function subjectOf(element) {
    return tuckedAway(element) ? element.labels?.[0] ?? element.closest('label') : element;
  }

  // A box and what it contains, shown, except other controls and what they contain.
  function familyOf(root) {
    const family = [root];
    const walk = (parent) => {
      for (const child of parent.children) {
        if (controlElements.has(child) || !shown(child) || tuckedAway(child)) continue;
        family.push(child);
        walk(child);
      }
    };
    walk(root);
    return family;
  }

  // The marks a box (an element or one of its pseudo-elements) paints, among `kinds`: its fill, the sides of
  // its border, its outline, its rings (shadows without blur that spread), its underline, its text and the
  // paint of an icon shape: `icône` when it is not in the colour of its text, `pictogramme` when it is, as the
  // arrow of a button without text, drawn by its own shape or from a sprite. A mark says whether it is drawn
  // over the box's own fill and seen against it (inside) or against what is behind the box. `signature` tells
  // a mark that changes.
  function marksOf(element, pseudo, kinds) {
    const computed = getComputedStyle(element, pseudo || null);
    if (pseudo && (['none', 'normal'].includes(computed.content) || computed.display === 'none')) return [];
    const marks = [];
    const add = (kind, colour, { over = true, inside = false, signature = colour, side = '' } = {}) => {
      if (kinds.has(kind) && colour && colour !== 'none') marks.push({ element, pseudo, kind, colour, over, inside, signature, side });
    };
    if (computed.backgroundColor !== 'rgba(0, 0, 0, 0)' || computed.backgroundImage !== 'none') {
      add('fond', computed.backgroundColor, { over: false, signature: `${computed.backgroundColor} ${computed.backgroundImage}` });
    }
    for (const side of sides) {
      if (painting(computed[`border${side}Style`], computed[`border${side}Width`])) add('contour', computed[`border${side}Color`], { side });
    }
    if (painting(computed.outlineStyle, computed.outlineWidth)) {
      const within = Number.parseFloat(computed.outlineOffset) < 0;
      add('contour extérieur', computed.outlineColor, { over: within, inside: within, signature: `${computed.outlineColor} ${computed.outlineWidth} ${computed.outlineOffset}` });
    }
    for (const [index, shadow] of computed.boxShadow.split(/,(?![^(]*\))/).entries()) {
      if (shadow.trim() === 'none') continue;
      const [, , blur = 0, spread = 0] = [...shadow.matchAll(/(-?[\d.]+)px/g)].map(([, length]) => Number(length));
      const colour = /^\s*([a-z-]+\([^)]*\)|#[\da-f]+|[a-z]+)/i.exec(shadow)?.[1];
      const inset = /\binset\b/.test(shadow);
      if (blur === 0 && spread > 0) add('anneau', colour, { over: inset, inside: inset, signature: shadow.trim(), side: String(index) });
    }
    if (!pseudo && computed.textDecorationLine !== 'none' && textColour(element)) add('soulignement', computed.textDecorationColor, { inside: true });
    if (!pseudo && textColour(element)) add('texte', textColour(element), { inside: true });
    if (!pseudo && element instanceof SVGGeometryElement) {
      const kindOf = (paint) => (paint === computed.color ? 'pictogramme' : 'icône');
      add(kindOf(computed.fill), computed.fill, { inside: true, side: 'fill' });
      if (Number.parseFloat(computed.strokeWidth) > 0) add(kindOf(computed.stroke), computed.stroke, { inside: true, side: 'stroke' });
    }
    // The shapes of a pictogram taken from a sprite are out of reach: it counts as drawn in the colour of its
    // text, as the sprites of the applications draw theirs (currentColor).
    if (!pseudo && element instanceof SVGUseElement) add('pictogramme', computed.color, { inside: true, side: 'use' });
    return marks;
  }

  // The colour of the text an element shows itself: its own text, the value of a field, or else its
  // placeholder. Null when it shows none.
  function textColour(element) {
    const computed = getComputedStyle(element);
    if (element.matches('select')) return computed.color;
    if (element.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="hidden"])')) {
      if (element.value) return computed.color;
      return element.placeholder ? getComputedStyle(element, '::placeholder').color : null;
    }
    return hasOwnText(element) ? computed.color : null;
  }

  // Inside an exempted element.
  function insideExempt(element) {
    for (let node = element; node; node = node.parentElement) if (exempt.has(node)) return true;
    return false;
  }

  // A disabled control and what it contains, exempt from contrast, as in WCAG.
  function inactive(element) {
    return Boolean(element.closest(':disabled, [aria-disabled="true"], [data-disabled]'));
  }

  // What draws a control whose boundary and focus are measured, or null: a control shown, neither exempt nor
  // disabled, and not a field one can only read.
  function measuredControl(element) {
    const subject = subjectOf(element);
    return subject && shown(subject) && !exempt.has(element) && !exempt.has(subject) && !inactive(element)
      && !readOnlyOutOfReach(element) ? subject : null;
  }

  // A field one can only read: read-only, and out of the keyboard's order. It shows a value, as a text does.
  function readOnlyOutOfReach(element) {
    return ['textbox', 'combobox'].includes(roles.get(element)) && element.matches('[readonly], [aria-readonly="true"]') && element.tabIndex < 0;
  }

  // Whether a control is named by a text it shows, of its own or of what it contains: a button or a link, not
  // the button of a drop-down list, whose text is the value chosen.
  function namedByText(element, subject) {
    return rolesNamedByText.has(roles.get(element)) && !element.matches('[aria-haspopup="listbox"]')
      && familyOf(subject).some((box) => !(box instanceof SVGElement) && textColour(box) !== null);
  }

  // Out of reach: inert, or hidden from assistive technologies, as what lies under a modal dialog is.
  function unseen(element) {
    return Boolean(element.closest('[inert], [aria-hidden="true"]'));
  }

  // The modal boxes open on the page: a dialog shown and itself within reach, which holds the rest of the page
  // out of reach (a dialog, a drawer). React Aria writes no aria-modal: it makes what lies under its box inert.
  function openModalBoxes() {
    return [...document.querySelectorAll('dialog:modal, [aria-modal="true"], [role="dialog"], [role="alertdialog"]')]
      .filter((box) => shown(box) && !unseen(box));
  }

  // Inside a clipped box of at most one pixel, as a visually hidden control or text is.
  function tuckedAway(element) {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const { width, height } = node.getBoundingClientRect();
      if (width > 1 || height > 1) continue;
      const computed = getComputedStyle(node);
      if (computed.overflow !== 'visible' || computed.clip !== 'auto' || computed.clipPath !== 'none') return true;
    }
    return false;
  }

  // The boxes of a measure, each recorded once, as nodes: its parent (-1 for the root), its background and
  // its opacity. A pseudo-element's parent is its element. A mark names its node.
  function recorder() {
    const ids = new Map();
    const nodes = [];
    const node = (element, pseudo = '') => {
      const key = ids.get(element) ?? new Map();
      ids.set(element, key);
      if (key.has(pseudo)) return key.get(pseudo);
      const parent = pseudo ? node(element) : element.parentElement ? node(element.parentElement) : -1;
      const computed = getComputedStyle(element, pseudo || null);
      nodes.push({ parent, background: computed.backgroundColor, image: computed.backgroundImage, opacity: computed.opacity });
      key.set(pseudo, nodes.length - 1);
      return nodes.length - 1;
    };
    const mark = ({ element, pseudo, kind, colour, over, inside }) => ({ node: node(element, pseudo), kind, colour, over, inside });
    return { nodes, node, mark };
  }
}

// Runs in the page: collect, once for each reading, with what they share, one after the other in the same
// task. Collect only waits for promises that are already settling, so the page does not run in between, but
// when it decodes the logo or measures the focus: the readings that decode it come last, and the focus is
// measured on its own, after every reading at rest.
// The function carries the text of collect, as the page gets the text of the function it runs, not what it
// refers to.
const collectEach = new Function('{ shared, readings }', `const collect = ${collect};
  return (async () => {
    const all = [];
    for (const reading of readings) all.push(await collect({ ...shared, ...reading }));
    return all;
  })();`);

// Lengths are compared in pixels. The tolerance absorbs the rounding of layout, far below what an eye or a
// 1px drift can show.
const layoutTolerance = 0.05;
const near = (found, expected) => Math.abs(found - expected) <= layoutTolerance;
const pixelLength = (text) => {
  const match = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)px$/.exec(text.trim());
  return match ? Number(match[1]) : Number.NaN;
};
const showPixels = (px) => `${Number(px.toFixed(2))}px`;
// A length DESIGN.md writes relative to the font size (1.55, -0.02em) is shown in pixels, as it is compared.
const showRelative = ({ px, label }) => (label.endsWith('px') ? label : `${showPixels(px)}, soit ${label}`);

function showColour(text) {
  const colour = renderedColour(text);
  if (!colour) return text;
  if (colour.alpha === 0) return 'transparent';
  if (colour.alpha < 1) return text;
  return rgbToHex(colour.rgb);
}

// A colour follows its token only when it is opaque and equal to it, channel for channel.
function sameColour(text, expected) {
  const colour = renderedColour(text);
  return Boolean(colour) && colour.alpha === 1 && sameRgb(colour.rgb, expected.rgb);
}

// The radii of the four corners as they are drawn, horizontal then vertical: a percentage is taken of the
// box, and corners that would overlap are all scaled down by the same factor, as CSS does. A control whose
// radius is at least half its height is thus drawn like the 999px token.
function drawnRadii(corners, width, height) {
  const sized = corners.map((text) => {
    const [horizontal, vertical = horizontal] = text.trim().split(/\s+/);
    const size = (part, full) => (part.endsWith('%') ? (Number.parseFloat(part) / 100) * full : pixelLength(part));
    return [size(horizontal, width), size(vertical, height)];
  });
  const [topLeft, topRight, bottomRight, bottomLeft] = sized;
  const fit = (side, a, b) => (a + b > 0 ? side / (a + b) : 1);
  const factor = Math.min(1, fit(width, topLeft[0], topRight[0]), fit(width, bottomLeft[0], bottomRight[0]),
    fit(height, topLeft[1], bottomLeft[1]), fit(height, topRight[1], bottomRight[1]));
  return sized.flat().map((radius) => radius * factor);
}

// A continuous corner as Chromium computes corner-shape: squircle.
const continuous = ['squircle', 'superellipse(2)'];

// The family a text is set in: the first of the list, whatever its quotes, letter case and spaces (next/font
// names a face after the variable that loads it: « geistMono » for « Geist Mono »).
const firstFamily = (families) => families.split(',')[0].trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\s+/g, '').toLowerCase();

// The colours of the displayed espace that nuit, survol-principal and the nuances de marque stand for, as
// expected colours. Under Gaia par défaut, they are the tokens themselves, named as DESIGN.md names them.
function espaceColours(colors, nuances, apparence) {
  const labels = { nuit: 'couleur primaire de l’espace', 'survol-principal': 'survol de la couleur primaire de l’espace' };
  const labelOf = (token) => labels[token] ?? 'nuance de la couleur primaire';
  return Object.fromEntries(Object.entries(shadesOf(apparence.couleurPrimaire, colors, nuances)).map(([token, hex]) => {
    const own = typeof colors[token] === 'string' && colors[token].toUpperCase() === hex;
    return [token, { rgb: hexToRgb(hex), label: own ? `${token} ${colors[token]}` : `${labelOf(token)} ${hex} (${token})` }];
  }));
}

// What blanc stands for in a text on nuit: the text the theme of the displayed espace sets on its couleur
// primaire, black on a pale one. Under Gaia par défaut, blanc itself.
function textOnNuit(colors, apparence) {
  const hex = textOnPrimary(apparence.couleurPrimaire);
  const own = typeof colors.blanc === 'string' && colors.blanc.toUpperCase() === hex;
  return { rgb: hexToRgb(hex), label: own ? `blanc ${colors.blanc}` : `texte sur la couleur primaire de l’espace ${hex} (blanc)` };
}

// The nuit tokens of DESIGN.md that the displayed espace must not show, given its own colours that stand for
// them: none when its couleur primaire is nuit, as under Gaia par défaut and in the console fournisseur.
function stayingNuit(colors, espace) {
  if (sameColour(String(colors.nuit), espace.nuit)) return [];
  return ['nuit', 'nuit-doux'].filter((token) => typeof colors[token] === 'string' && renderedColour(colors[token]))
    .map((token) => ({ token, hex: colors[token], rgb: renderedColour(colors[token]).rgb }))
    .filter(({ rgb }) => !Object.values(espace).some((own) => sameRgb(own.rgb, rgb)));
}

// The opaque colours of a computed value (a colour, a shadow, a gradient) that are one of `tokens`.
function* tokensIn(value, tokens) {
  for (const literal of colourLiterals(value, { names: 'none' })) {
    const colour = renderedColour(literal.text);
    if (colour?.alpha !== 1) continue;
    yield* tokens.filter(({ rgb }) => sameRgb(rgb, colour.rgb));
  }
}

// What an element that paints no background of its own shows through it: the colours behind it, as
// contrast.mjs composes them, each as whole channels (null when they cannot be told); undefined for an
// element that paints one.
function shownThrough(surfaces, node) {
  const { background, image } = surfaces[node];
  if (image !== 'none' || renderedColour(background)?.alpha !== 0) return undefined;
  return surfaceBehind(surfaces, node)?.map((rgb) => rgb.map(Math.round)) ?? null;
}

// The background of an element, as a finding shows it, when it is not the colour expected; null when it is.
// An element that paints none shows the surface it lies on: it follows its token when that surface is the
// token, whatever element paints it, and is reported with what it lets through otherwise.
function otherBackground(style, through, expected) {
  if (through === undefined) return sameColour(style['background-color'], expected) ? null : showColour(style['background-color']);
  if (through === null) return 'transparent, sur une image ou trop de dégradés';
  if (through.every((rgb) => sameRgb(rgb, expected.rgb))) return null;
  return `transparent, sur ${[...new Set(through.map(rgbToHex))].join(', ')}`;
}

// The mismatches between what a component entry expects and one element: rule, what is compared, the value
// found and the value DESIGN.md expects. A colour of the nuit tokens is that of the displayed espace.
// `through` is what the element shows where it paints no background (see shownThrough).
function* mismatches(expected, { style, width, height, through, button }, espace, onNuit) {
  const { rounded, typography, minHeight, size, padding } = expected;
  const [backgroundColor, borderColor] = [expected.backgroundColor, expected.borderColor]
    .map((colour) => (colour && espace[colour.token]) ?? colour);
  // A text in blanc on nuit, or on its hover, follows the espace too: blanc stands for the text its theme sets on
  // its couleur primaire.
  const textColor = expected.textColor?.token === 'blanc' && ['nuit', 'survol-principal'].includes(expected.backgroundColor?.token)
    ? onNuit : (expected.textColor && espace[expected.textColor.token]) ?? expected.textColor;
  const background = backgroundColor && otherBackground(style, through, backgroundColor);
  if (background) yield { rule: 'fond', what: componentProperties.backgroundColor.label, found: background, expected: backgroundColor.label };
  if (textColor && !sameColour(style.color, textColor)) {
    yield { rule: 'texte', what: componentProperties.textColor.label, found: showColour(style.color), expected: textColor.label };
  }
  if (rounded) {
    const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => style[`border-${corner}-radius`]);
    const drawn = drawnRadii(corners, width, height);
    const token = drawnRadii(rounded.corners.map(({ px }) => `${px}px`), width, height);
    if (!drawn.every((radius, index) => near(radius, token[index]))) {
      const found = corners.every((corner) => corner === corners[0]) ? corners[0] : corners.join(' ');
      yield { rule: 'rayon', what: componentProperties.rounded.label, found, expected: rounded.label };
    }
    // Each corner the radius rounds has a continuous corner (G2), but a circle that is not a button (#256).
    if (!rounded.circle || button) {
      const shapes = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => style[`corner-${corner}-shape`]);
      const arcs = shapes.filter((shape, index) => drawn[2 * index] > 0 && drawn[2 * index + 1] > 0 && !continuous.includes(shape));
      if (arcs.length) {
        const found = arcs.every((shape) => ['round', 'superellipse(1)'].includes(shape)) ? 'arc de cercle' : [...new Set(arcs)].join(', ');
        yield { rule: 'angle-continu', what: 'angle', found, expected: 'angle continu (corner-shape: squircle)' };
      }
    }
  }
  if (typography) {
    const typographic = (what, found, wanted) => ({ rule: 'typographie', what, found, expected: `${wanted} (typography.${typography.token})` });
    if (typography.fontFamily !== undefined && firstFamily(style['font-family']) !== firstFamily(typography.fontFamily)) {
      yield typographic('police', style['font-family'], typography.fontFamily);
    }
    if (typography.fontSize !== undefined && !near(pixelLength(style['font-size']), typography.fontSize)) {
      yield typographic('taille du texte', style['font-size'], showPixels(typography.fontSize));
    }
    if (typography.fontWeight !== undefined && Number(style['font-weight']) !== typography.fontWeight) {
      yield typographic('graisse', style['font-weight'], typography.fontWeight);
    }
    if (typography.lineHeight && !near(pixelLength(style['line-height']), typography.lineHeight.px)) {
      yield typographic('interligne', style['line-height'], showRelative(typography.lineHeight));
    }
    // « normal » adds no space between letters.
    const spacing = style['letter-spacing'] === 'normal' ? 0 : pixelLength(style['letter-spacing']);
    if (typography.letterSpacing && !near(spacing, typography.letterSpacing.px)) {
      yield typographic('interlettrage', style['letter-spacing'], showRelative(typography.letterSpacing));
    }
  }
  if (expected.height && !near(height, expected.height.px)) {
    yield { rule: 'hauteur', what: componentProperties.height.label, found: showPixels(height), expected: expected.height.label };
  }
  if (minHeight && !near(pixelLength(style['min-height']), minHeight.px)) {
    yield { rule: 'hauteur-min', what: componentProperties.minHeight.label, found: style['min-height'], expected: minHeight.label };
  }
  if (size && !(near(width, size.px) && near(height, size.px))) {
    yield { rule: 'dimensions', what: componentProperties.size.label, found: `${showPixels(width)} × ${showPixels(height)}`, expected: `${size.label} × ${size.label}` };
  }
  if (expected.width && !near(width, expected.width.px)) {
    yield { rule: 'largeur', what: componentProperties.width.label, found: showPixels(width), expected: expected.width.label };
  }
  if (padding) {
    const sides = ['top', 'right', 'bottom', 'left'].map((side) => style[`padding-${side}`]);
    if (!sides.every((side, index) => near(pixelLength(side), padding.sides[index]))) {
      yield { rule: 'marge-interne', what: componentProperties.padding.label, found: sides.join(' '), expected: padding.label };
    }
  }
  // A side without a style draws no border, whatever its width: Chromium computes it as 0px.
  const borders = ['top', 'right', 'bottom', 'left'].map((side) => ({
    colour: style[`border-${side}-color`], width: pixelLength(style[`border-${side}-width`]),
  }));
  // Four sides as CSS writes them, top, right, bottom, left, or one value when they are all the same.
  const showSides = (values) => (values.every((value) => value === values[0]) ? values[0] : values.join(' '));
  if (borderColor) {
    const painted = borders.filter(({ width }) => width > 0);
    if (!painted.length) yield { rule: 'contour', what: componentProperties.borderColor.label, found: 'aucun contour', expected: borderColor.label };
    else if (!painted.every(({ colour }) => sameColour(colour, borderColor))) {
      const found = showSides(borders.map(({ colour, width }) => (width > 0 ? showColour(colour) : 'aucun')));
      yield { rule: 'contour', what: componentProperties.borderColor.label, found, expected: borderColor.label };
    }
  }
  if (expected.borderWidth && !borders.every(({ width }, index) => near(width, expected.borderWidth.sides[index]))) {
    yield {
      rule: 'contour-epaisseur', what: componentProperties.borderWidth.label, found: showSides(borders.map(({ width }) => showPixels(width))), expected: expected.borderWidth.label,
    };
  }
}

// Brings a page to rest, as it is captured and inspected. A state is reached with gestures, which leave the
// pointer on the last action clicked: it goes to the corner of the page, so that no control shows its hover
// in place of what its entry describes, unless the pointer holds the state (`survol`). What follows the
// pointer may do so a moment later, as React does: two frames are left for it. Then every animation that
// ends has ended: an element that appears is inspected as it stays, not halfway through its entrance, nor a
// fill halfway back from its hover. A skeleton's shimmer or a spinner never ends: they are inspected as they
// are.
export async function atRest(page, { survol = false } = {}) {
  if (!survol) await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
    await Promise.all(document.getAnimations()
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished.catch(() => {})));
  });
}

// The height of the document, as far as it scrolls.
const documentHeight = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);

// Runs in the page, which it leaves as it is. One PNG image, in base64, `height` pixels of the page tall,
// made of screenshots (`slices`, in base64) `screen` pixels of the page tall, put one below the other.
async function stitched({ slices, width, height, screen }) {
  const images = await Promise.all(slices.map((slice) => createImageBitmap(new Blob([Uint8Array.fromBase64(slice)], { type: 'image/png' }))));
  // Image pixels per pixel of the page.
  const density = images[0].width / width;
  const canvas = new OffscreenCanvas(images[0].width, Math.round(height * density));
  const context = canvas.getContext('2d');
  images.forEach((image, index) => context.drawImage(image, 0, Math.round(index * screen * density)));
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()).toBase64();
}

// Saves a screenshot of the whole page at `path`, what lies below the screen included, as the page stands.
// Under forced colours, it never captures beyond the screen, unlike Playwright's fullPage for a page that
// does not fit: Chromium then drops their emulation, from the capture and from everything measured after
// it, though the page still matches (forced-colors: active). A taller page is captured one screen at a time
// instead, moved up under the screen by a transform of its root element, which neither scrolls it nor lays
// it out again, and the screens are put one below the other. In this capture, what is fixed to the screen
// (a dialog, say) is placed on the whole page, and what sticks out on the right is cut.
export async function capturePage(page, path, { forcedColours = false } = {}) {
  if (!forcedColours) {
    await page.screenshot({ path, fullPage: true });
    return;
  }
  const viewport = page.viewportSize();
  const height = await page.evaluate(documentHeight);
  if (height <= viewport.height) {
    await page.screenshot({ path });
    return;
  }
  // The transform is a style sheet of the capture's own, taken away after it.
  const sheet = await page.evaluateHandle(() => {
    const own = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, own];
    return own;
  });
  const slices = [];
  try {
    for (let top = 0; top < height; top += viewport.height) {
      await sheet.evaluate((own, top) => own.replaceSync(`:root { transform: translateY(${window.scrollY - top}px) !important; }`), top);
      slices.push((await page.screenshot()).toString('base64'));
    }
  } finally {
    await sheet.evaluate((own) => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== own); });
    await sheet.dispose();
  }
  writeFileSync(path, Buffer.from(await page.evaluate(stitched, { slices, width: viewport.width, height, screen: viewport.height }), 'base64'));
}

// Runs in the page. Whether it matches (forced-colors: active), and whether it paints forced colours: a
// colour of its own that they replace, on a probe it holds for a moment, shows it. The probe's style wins
// over any rule of the page.
function forcedColoursShown() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const probe = document.createElement('div');
  probe.style.cssText = 'display: none !important; forced-color-adjust: auto !important; background-color: rgb(1, 2, 3) !important';
  document.documentElement.append(probe);
  const painted = getComputedStyle(probe).backgroundColor !== 'rgb(1, 2, 3)';
  probe.remove();
  return { matched: matchMedia('(forced-colors: active)').matches, painted, reduced };
}

// Stops the inspection of a page whose forced colours are not those of its pass: not under them in their
// pass, or under them in another. Its measures would pass for those of its pass. Chromium can drop them and
// leave the page matching (forced-colors: active): only a page that also paints them is under them.
// The pass under forced colours is also the one under reduced motion, in which nothing may move: a page of it that
// does not ask for reduced motion would show movements it does not play.
async function requirePassColours(page, { forcedColours }) {
  const { matched, painted, reduced } = await page.evaluate(forcedColoursShown);
  if (forcedColours && !(matched && painted)) {
    const still = matched ? ' : elle répond encore à (forced-colors: active), mais ne les applique plus' : '';
    throw Error(`la page n’est pas en couleurs forcées, alors que ce passage l’est${still} ; ses relevés seraient faits sans elles.`);
  }
  if (!forcedColours && (matched || painted)) {
    throw Error('la page est en couleurs forcées, alors que ce passage ne l’est pas ; ses relevés seraient faits avec elles.');
  }
  if (forcedColours && !reduced) throw Error('la page n’est pas en mouvement réduit, alors que le passage en couleurs forcées l’est aussi ; ses mouvements seraient ceux de tous les jours.');
}

// How far, in pixels, the middle of a pictogram may lie from the middle of the first line of the text beside it.
const pictogramTolerance = 1;

// The width of a phone, at which the document must not scroll horizontally and no text may be clipped, and
// the phone variants of the component entries apply.
const phoneWidth = 390;
const isNarrow = (page) => (page.viewportSize()?.width ?? Infinity) <= phoneWidth;
// Runs in the page, on a control: brings the box that draws it (the label of a visually hidden control) into
// view, if it is not, and gives its middle, where the pointer goes; null when something else lies there, as the
// backdrop of a dialog over the page.
function placeOf(element) {
  const tiny = ({ width, height }) => width <= 1 || height <= 1;
  const subject = tiny(element.getBoundingClientRect()) ? element.labels?.[0] ?? element.closest('label') : element;
  if (!subject) return null;
  let box = subject.getBoundingClientRect();
  if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
    subject.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    box = subject.getBoundingClientRect();
  }
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
  const hit = document.elementFromPoint(x, y);
  return hit && (subject.contains(hit) || element.contains(hit)) ? { x, y } : null;
}

// The width of a large screen (`grandEcran`, screens.mjs), at which what is stretched is measured.
const wideWidth = 1920;
const isWide = (page) => (page.viewportSize()?.width ?? 0) >= wideWidth;

// The rendered design check of a DESIGN.md header (as `readHeader` returns it), for one run over several
// pages. Reading the header checks it: an unreadable component entry, `selecteurs` key or exception is a
// DesignError, before any page is opened.
//
// `inspect(page, apparence, { forcedColours })` returns the findings of one page open in Chromium, rendered
// with the given apparence de l'espace; with `forcedColours`, the page is rendered under forced-colours
// emulation and only the rule of forced colours applies, to the borders of buttons and fields and to the
// colours of pictograms. A page that is not under forced colours with `forcedColours`, or is under them
// without, stops the inspection. The rule of overflow, and the phone variants of the component entries,
// apply when the page is at most 390 px wide. A selector exception that names one rule exempts its elements
// from that rule only: the page is gathered once more for each rule such exceptions name, at the same moment as
// the first gathering; the focus, which may change the page, is measured after them, once, where the
// exceptions of a rule of the focus exempt their elements from it. Each finding names
// its rule, the element, the value found and what is expected; a component finding also names its component,
// its selector and what it compares (`property`). A finding on an element with or without an entry gives its
// box (`box`, see boxOf in collect). Height, width and size are those of the element's border box as it is
// drawn: a transform still running would change them, so a page is inspected at rest (`atRest`). A selector
// Chromium cannot read is a DesignError, not a finding.
//
// `finish()` returns the findings of the whole run, on DESIGN.md lines: the component entries no page showed,
// the phone variants no page showed at 390 px, and the selector exceptions that matched nothing, each with
// its selector. It also lists the entries marked prevue, and their phone variants, for information.
export function screenCheck(design) {
  const { components, colors, nuances } = design;
  const exceptions = design.exceptions.selectors;
  // The exceptions of every rule, and those of one rule, by the rule they name.
  const everyRule = exceptions.filter(({ rule }) => !rule);
  const oneRule = Map.groupBy(exceptions.filter(({ rule }) => rule), ({ rule }) => rule);
  const compared = components.filter((component) => !component.planned);
  // The primary actions, which must stay apart from the destructive action, by the background of its entry:
  // a colour it will have once built, while it is still prevue.
  const primarySelectors = compared.filter(({ name }) => name.startsWith('button-primary')).flatMap(({ selectors }) => selectors);
  // The encadrés: the elements of the entries whose corners all take the radius `encadre`.
  const encadreSelectors = compared.filter(({ expected }) => expected.rounded?.corners.every(({ token }) => token === 'encadre'))
    .flatMap(({ selectors }) => selectors);
  const destructive = components.find(({ name }) => name === 'button-destructive')?.expected.backgroundColor;
  // The entry of each hover variant, by the name of the variant.
  const entryOf = new Map(compared.filter(({ hover }) => hover).map(({ name, hover }) => [hover.name, name]));
  const shownComponents = new Set();
  const usedExceptions = new Set();

  async function inspect(page, apparence, { forcedColours = false, survol = false } = {}) {
    await requirePassColours(page, { forcedColours });
    const espace = espaceColours(colors, nuances, apparence);
    const onNuit = textOnNuit(colors, apparence);
    const nuitTokens = stayingNuit(colors, espace);
    // Roles are those Playwright computes, as `getByRole` finds them.
    const interactive = (await Promise.all(interactiveRoles.map(async (role) => (await page.getByRole(role).elementHandles())
      .map((element) => ({ element, role }))))).flat();
    const narrow = isNarrow(page);
    const wide = isWide(page);
    const pageWidth = page.viewportSize()?.width;
    // What the page shows, gathered once for each of `readings`, with its selector exceptions (`exempting`)
    // exempting the elements they match; with `focusOnly`, the focus indicators alone, the exceptions of a rule of
    // the focus (`focusExempting`) exempting their elements from that rule. All the gatherings are made in one go,
    // without letting the page run in between: each sees the page at the same moment.
    async function gather(readings) {
      const shared = {
        components: compared.map(({ selectors }) => ({ selectors })),
        interactive,
        properties,
        surveyPaint: nuitTokens.length > 0,
        primaries: primarySelectors,
        narrow,
        wide,
        encadres: encadreSelectors,
        forcedColours,
        // The logo the screens show: the one for a light background, in place of a logo too clear.
        logo: shownLogo(apparence)?.url ?? null,
        logoName: shownLogo(apparence)?.name ?? null,
        entreprise: apparence.entreprise ?? null,
      };
      const all = await page.evaluate(collectEach, {
        shared,
        readings: readings.map(({ exempting, focusExempting = [], focusOnly = false, decodeLogo = false, hovered = null, settle = false }) => ({
          exceptions: exempting.map(({ selector }) => ({ selector })),
          focusExceptions: focusExempting.map(({ selector, rule }) => ({ selector, rule })),
          focusOnly,
          decodeLogo,
          hovered,
          settle,
        })),
      });
      for (const [position, { exempting, focusExempting = [] }] of readings.entries()) {
        for (const [list, found] of [[exempting, all[position].exceptions], [focusExempting, all[position].focusExceptions ?? []]]) {
          for (const [index, exception] of list.entries()) {
            const { unreadable, matched } = found[index];
            if (unreadable) throw new DesignError(`exceptions, dans DESIGN.md : « ${exception.selector} » n’est pas un sélecteur CSS lisible.`);
            if (matched) usedExceptions.add(exception);
          }
        }
      }
      return all;
    }
    // Under reduced motion, what the page has moved since it opened, and still moves.
    const movements = forcedColours ? await page.evaluate(movementsOf) : [];
    // In a state the pointer holds, the control it holds: the innermost control under it, read before anything moves.
    const heldIndex = survol && !forcedColours ? await page.evaluate((elements) => {
      const under = elements.map((element) => element.matches(':hover'));
      return under.findIndex((hovered, index) => hovered
        && !elements.some((other, position) => under[position] && other !== elements[index] && elements[index].contains(other)));
    }, interactive.map(({ element }) => element)) : -1;
    try {
      // The findings of a rule that exceptions name come from a gathering in which they exempt their elements,
      // as an exception of every rule would; those of the other rules, from the gathering without them.
      // Decoding the logo lets the page run: the readings that decode it come after those that do not, the one of
      // the other rules first. Measuring the focus moves it, and a page may change when it does (a menu closes,
      // an option is no longer the one in focus): it is measured once, after every reading at rest, so that each sees the
      // page as it was first shown; the exceptions of a rule of the focus exempt their elements from that rule
      // there.
      const ofRule = ([rule, own]) => ({ rule, exempting: [...everyRule, ...own], decodeLogo: ofLogo(rule) });
      const ruled = [...oneRule].filter(([rule]) => !focusRules.includes(rule));
      const others = { rule: null, exempting: everyRule, decodeLogo: true };
      const readings = [
        ...ruled.filter(([rule]) => !ofLogo(rule)).map(ofRule),
        others,
        ...ruled.filter(([rule]) => ofLogo(rule)).map(ofRule),
      ];
      // On a laptop's width, but not on a phone's nor on a large screen, and unless the pointer holds the state,
      // each control is hovered after all the rest. Each is first read at rest here, in its own scope, with the
      // page as it is first shown: measuring the focus leaves a ring on the one it comes back to.
      const hovering = !forcedColours && !narrow && !wide && !survol;
      const hoverReadings = readings.filter((reading) => !reading.decodeLogo || reading === others)
        .map((reading) => ({ ...reading, decodeLogo: false }));
      const controlsAtRest = hovering ? interactive.flatMap((_, hovered) => hoverReadings.map((reading) => ({ ...reading, hovered }))) : [];
      // Before the first reading that decodes the logo, which lets the page run.
      const decoding = readings.indexOf(others);
      const all = await gather([...readings.slice(0, decoding), ...controlsAtRest, ...readings.slice(decoding)]);
      const gathered = [...all.slice(0, decoding), ...all.slice(decoding + controlsAtRest.length)];
      const atRest = all.slice(decoding, decoding + controlsAtRest.length);
      // Under forced colours, only their own rule applies.
      const focusExempting = focusRules.flatMap((rule) => oneRule.get(rule) ?? []);
      const [{ focus }] = forcedColours ? [{ focus: [] }] : await gather([{ exempting: everyRule, focusExempting, focusOnly: true }]);
      const judged = judgedBy(readings, gathered);
      // Those of the gathering without them first, then each rule as exceptions name it, then the focus, then
      // the hover.
      const findings = [others, ...readings.filter((reading) => reading !== others)].flatMap((reading) => judged.get(reading));
      findings.push(...focusFindings(focus, { apparence }));
      if (hovering) findings.push(...await hoverFindings(hoverReadings, atRest));
      // The control the pointer holds is measured as a hovered one: its pale fill is not its boundary if, at rest,
      // it paints nothing distinct. The pointer leaves it last, once all the rest is measured.
      const bareHeld = heldIndex >= 0 ? await bareAtRest(heldIndex, hoverReadings) : new Set();
      const kept = findings.filter((finding) => !(finding.rule === 'contraste-controle' && bareHeld.has(finding.element)));
      // A rule an exception could not name would be a rule no exception can silence.
      const unnamed = kept.find((finding) => !screenRules.includes(finding.rule));
      if (unnamed) throw Error(`règle « ${unnamed.rule} » absente de screenRules (scripts/check-design/design.mjs).`);
      return kept;
    } finally {
      await Promise.all(interactive.map(({ element }) => element.dispose()));
    }

    // The findings of gatherings, by reading: each those of its rule, the one without them those of the others.
    function judgedBy(list, all) {
      return new Map(list.map((reading, index) => [reading, all[index].skipped ? [] : judge(all[index])
        .filter((finding) => (reading.rule ? finding.rule === reading.rule : !oneRule.has(finding.rule)))]));
    }

    // The style of each element of an entry in gatherings, by label.
    function stylesIn(gatherings) {
      return new Map(gatherings.flatMap((gathering) => (gathering.skipped ? [] : gathering.components
        .flatMap(({ selectors }) => selectors.flatMap(({ elements = [] }) => elements.map(({ label, style }) => [label, JSON.stringify(style)]))))));
    }

    // The labels of the controls that paint nothing distinct in gatherings of one control: told by their text
    // alone, the fill they take under the pointer is no boundary (toldByText).
    function bareIn(gatherings) {
      return new Set(gatherings.flatMap((gathering) => (gathering.skipped ? [] : [...toldByText(gathering.legibility)])));
    }

    // The control of `interactive` at `index`, which the pointer holds, measured at rest, the pointer put back in
    // the corner: its label, if it then paints nothing distinct.
    async function bareAtRest(index, readings) {
      await page.mouse.move(0, 0);
      return bareIn(await gatherOne(index, readings));
    }

    // The readings of the control of `interactive` at `index`, in its own scope, once the page has settled.
    function gatherOne(index, readings) {
      return gather(readings.map((reading, position) => ({ ...reading, hovered: index, settle: position === 0 })));
    }

    // With the pointer over each control in turn, what it changes: the findings of the component entries (their
    // -survol variants in their place), of the apparence and of the contrast of the texts and of the boundary of
    // the control, as the hover shows them, which the same control did not give at rest (#320); the pale fill of
    // a control that paints nothing distinct at rest is no boundary. Each reading measures the control as it does
    // the page, with its exceptions. The pointer goes over the middle of the box that draws the control, brought
    // into view; a control something else covers there is not hovered. The pointer is then put back in the corner.
    async function hoverFindings(readings, atRest) {
      // A finding of a hover variant counts under the name of its entry: what it finds as the entry found it at
      // rest is already reported.
      const keyOf = ({ rule, component, selector, element, property, found, expected }) => JSON.stringify([rule, entryOf.get(component) ?? component, selector, element, property, found, expected]);
      const found = new Map();
      for (const [hovered, { element }] of interactive.entries()) {
        const rest = atRest.slice(hovered * readings.length, (hovered + 1) * readings.length);
        if (rest.every(({ skipped }) => skipped)) continue;
        const point = await element.evaluate(placeOf);
        if (!point) continue;
        await page.mouse.move(point.x, point.y);
        const over = await gatherOne(hovered, readings);
        const known = new Set([...judgedBy(readings, rest).values()].flat().map(keyOf));
        const bare = bareIn(rest);
        const [restStyles, overStyles] = [rest, over].map(stylesIn);
        for (const finding of [...judgedBy(readings, over).values()].flat()) {
          if (finding.rule === 'contraste-controle' && bare.has(finding.element)) continue;
          // An element the pointer does not change (a field with the focus, or one that can only be read) is
          // what its entry already judged at rest: its hover variant does not apply to it.
          if (entryOf.has(finding.component) && restStyles.get(finding.element) === overStyles.get(finding.element)) continue;
          const key = keyOf(finding);
          if (!known.has(key) && !found.has(key)) found.set(key, { ...finding, message: `au survol : ${finding.message}` });
        }
      }
      await page.mouse.move(0, 0);
      return [...found.values()];
    }

    // The findings of one gathering of the page.
    function judge(collected) {
      if (forcedColours) return [...forcedColoursFindings(collected.forced, { apparence }), ...reducedMotionFindings(movements, { apparence })];
      const findings = [];
      const surfaces = withFills(collected.surfaces);
      for (const [index, component] of compared.entries()) {
        // At a phone's width, the phone variant of an entry takes its place; on an element under the pointer, its
        // hover variant.
        const atWidth = (narrow && component.phone) || component;
        if (collected.components[index].matched) {
          shownComponents.add(component);
          shownComponents.add(atWidth);
        }
        for (const { selector, unreadable, elements } of collected.components[index].selectors) {
          if (unreadable) throw new DesignError(`selecteurs.${component.name}, dans DESIGN.md : « ${selector} » n’est pas un sélecteur CSS lisible.`);
          for (const element of elements) {
            const applied = (element.hovered && component.hover) || atWidth;
            shownComponents.add(applied);
            const through = shownThrough(surfaces, element.node);
            for (const { rule, what, found, expected } of mismatches(applied.expected, { ...element, through }, espace, onNuit)) {
              findings.push({
                rule, property: what, component: applied.name, selector, element: element.label, box: element.box, apparence: apparence.nom, found, expected: String(expected),
                message: `${what} : trouvé « ${found} », attendu « ${expected} » ; élément ${element.label}, sélecteur ${selector}.`,
              });
            }
          }
        }
      }
      for (const { role, label, box } of collected.unknown) {
        findings.push({
          rule: 'sans-fiche', element: label, box, apparence: apparence.nom, found: role, expected: 'une fiche ou une exception',
          message: `élément interactif (rôle ${role}) sans fiche ni exception : ${label} ; à relier à une fiche dans selecteurs, ou à inscrire dans exceptions.`,
        });
      }
      // An element is reported once for each property it paints nuit or nuit-doux, whichever it shows first.
      const primary = `couleur primaire de l’espace ${paintedPrimary(apparence.couleurPrimaire)}, ou une couleur hors de nuit et nuit-doux`;
      for (const { label, paint } of collected.painted) {
        const reported = new Set();
        for (const { property, value } of paint) {
          for (const { token, hex } of tokensIn(value, nuitTokens)) {
            if (reported.has(property)) continue;
            reported.add(property);
            findings.push({
              rule: 'apparence', element: label, property, apparence: apparence.nom, found: `${token} ${hex}`, expected: primary,
              message: `${property} en ${token} ${hex} sous l’apparence « ${apparence.nom} » : ${label} ; attendu ${primary}.`,
            });
          }
        }
      }
      findings.push(...legibilityFindings(collected.legibility, { apparence, destructive: destructive && (espace[destructive.token] ?? destructive) }));
      findings.push(...logoFindings(collected.logos, { apparence }));
      const add = (rule, element, found, expected, message, box) => findings.push({ rule, element, ...(box && { box }), apparence: apparence.nom, found, expected, message });
      const { overflow } = collected;
      const culprits = overflow?.culprits.filter((culprit) => !culprit.exempt) ?? [];
      // A document that only exempted elements make scroll is silent.
      if (overflow?.scroll > 0 && (culprits.length || !overflow.culprits.length)) {
        const label = culprits.map((culprit) => culprit.label).join(', ') || 'document';
        add('debordement', label, `${overflow.scroll}px`, '0px',
          `le document défile horizontalement de ${overflow.scroll} px à ${phoneWidth} px de large ; dépasse à droite : ${label}.`);
      }
      const { stretched } = collected;
      for (const { label, box, width, needed } of stretched.encadres) {
        add('contenu-etire', label, `${width} px de large pour un texte de ${needed} px`, 'la largeur de son texte',
          `encadré ${label} étiré à ${stretched.viewport} px : ${width} px de large pour un texte de ${needed} px ; un encadré posé dans la page a la largeur de son texte.`, box);
      }
      for (const { label, box, width, rem } of stretched.searches) {
        const shown = `${width} px (${rem.toFixed(1).replace('.', ',')} rem)`;
        add('contenu-etire', label, shown, '28 rem au plus',
          `recherche ${label} étirée à ${stretched.viewport} px : ${shown} ; une recherche fait 28 rem au plus.`, box);
      }
      for (const { label } of collected.clipped) {
        add('texte-coupe', label, 'texte coupé', 'texte entier',
          `texte coupé à ${pageWidth} px de large : ${label} ; une boîte qui ne défile pas en masque une partie.`);
      }
      for (const { subject, label, box, text, offset, drawn, whole } of collected.pictograms) {
        if (Math.abs(offset) > pictogramTolerance + layoutTolerance) {
          const found = `${showPixels(Math.abs(offset))} trop ${offset < 0 ? 'haut' : 'bas'}`;
          add('pictogramme-ligne', label, found, `${pictogramTolerance}px au plus`,
            `${subject} ${found} : son milieu s’écarte de plus de ${pictogramTolerance} px du milieu de la première ligne du texte « ${text} » ; élément ${label}.`, box);
        }
        if (whole && (whole.width - drawn.width > layoutTolerance || whole.height - drawn.height > layoutTolerance)) {
          const [found, expected] = [drawn, whole].map(({ width, height }) => `${showPixels(width)} × ${showPixels(height)}`);
          add('pictogramme-taille', label, found, expected,
            `${subject} rétréci devant le texte « ${text} » : dessiné à ${found}, attendu ${expected}, sa taille quand rien ne le rétrécit (flex: none) ; élément ${label}.`, box);
        }
      }
      for (const { label } of collected.errors) {
        add('erreur-sans-phrase', label, 'aucune phrase d’erreur', 'une phrase d’erreur reliée par aria-errormessage',
          `champ marqué invalide sans phrase d’erreur visible reliée par aria-errormessage : ${label} ; une erreur signalée par la couleur seule ne se lit pas, et une phrase reliée par aria-describedby seulement ne s’entend pas comme une erreur.`);
      }
      return findings;
    }
  }

  function finish() {
    const findings = [];
    for (const component of compared.filter((entry) => !shownComponents.has(entry))) {
      findings.push({
        rule: 'non-affichee', component: component.name, file: 'DESIGN.md', line: design.lineOf(['selecteurs', component.name]),
        message: `fiche « ${component.name} » : ses sélecteurs ne désignent aucun élément des écrans ouverts ; à corriger, ou à marquer prevue.`,
      });
    }
    // A phone variant is shown when the selectors of its entry match at a phone's width.
    for (const { name, phone } of compared.filter((entry) => entry.phone && !shownComponents.has(entry.phone))) {
      findings.push({
        rule: 'non-affichee', component: phone.name, file: 'DESIGN.md', line: design.lineOf(['components', phone.name]),
        message: `fiche « ${phone.name} » : les sélecteurs de « ${name} » ne désignent aucun élément des écrans ouverts à ${phoneWidth} px ; à corriger, ou à retirer.`,
      });
    }
    // A hover variant is shown when an element of its entry is under the pointer.
    for (const { name, hover } of compared.filter((entry) => entry.hover && !shownComponents.has(entry.hover))) {
      findings.push({
        rule: 'non-affichee', component: hover.name, file: 'DESIGN.md', line: design.lineOf(['components', hover.name]),
        message: `fiche « ${hover.name} » : aucun élément de « ${name} » n’a été survolé sur les écrans ouverts ; à corriger, ou à retirer.`,
      });
    }
    for (const exception of exceptions.filter((entry) => !usedExceptions.has(entry))) {
      findings.push({
        rule: 'exception', selector: exception.selector, file: 'DESIGN.md', line: exception.line,
        message: `exception sans effet : « ${exception.selector} » ne désigne aucun élément des écrans ouverts ; à retirer de DESIGN.md, ou à corriger.`,
      });
    }
    const planned = components.filter((component) => component.planned)
      .flatMap((component) => [component.name, ...[component.phone, component.hover].filter(Boolean).map(({ name }) => name)]);
    return { findings, planned };
  }

  return { inspect, finish };
}

// Reaches a state on an already-navigated page, brings it to rest, checks its apparence and request
// isolation, optionally saves a screenshot to `capturePath` (skipped when null), and runs `check.inspect`.
// Preserves `atRest`, `shownApparence`, `nothingLeft`, apparence checks, and forced-colours inspection
// identically whether captures are written or skipped.
export async function inspectRenderedPage(page, check, {
  apparence,
  forcedColours = false,
  survol = false,
  capturePath = null,
  reached,
  notReachedError = (error) => (error instanceof Error ? error : Error(String(error))),
  failure = () => null,
  nothingLeft = () => {},
  signal,
}) {
  // The whole page, as it is inspected or as it stands when it fails, so that it shows what went wrong.
  const capture = () => (capturePath ? capturePage(page, capturePath, { forcedColours }) : Promise.resolve());
  if (reached) {
    try {
      await reached(page);
    } catch (error) {
      signal?.throwIfAborted();
      // A page that cannot even be captured must not hide why the state was not reached.
      await capture().catch(() => {});
      throw notReachedError(error);
    }
  }
  await atRest(page, { survol });
  const shown = await shownApparence(page);
  // Fonts and logo loaded, before the apparence can fail the screen.
  await capture();
  // A refused request can explain an apparence not shown: it is said first.
  nothingLeft();
  const problem = failure(shown, apparence);
  if (problem) throw Error(problem);
  const findings = await check.inspect(page, apparence, { forcedColours, survol });
  nothingLeft();
  return findings;
}
