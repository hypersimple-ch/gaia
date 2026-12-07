// The rendered design check, over the pages of one run. On each page, it compares the computed style of every
// element matched by a component's selectors with every property its DESIGN.md entry declares, and reports
// the interactive elements no entry describes. Over the whole run, it reports the entries and the selector
// exceptions that matched nothing. Elements a selector exception matches are exempt from every rule.
import { shadesOf } from './apparences.mjs';
import { colourLiterals, hexToRgb } from './colours.mjs';
import { readComponents } from './components.mjs';
import { DesignError, readExceptions } from './design.mjs';

// The computed properties the comparison reads.
const properties = ['background-color', 'color', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-right-radius', 'border-bottom-left-radius', 'font-family', 'font-size', 'font-weight', 'line-height',
  'letter-spacing', 'min-height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left'];

// The accessible roles of the elements a user acts on. An element with one of them must be described by a
// component entry, or exempted.
const interactiveRoles = ['button', 'link', 'textbox', 'checkbox', 'tab', 'menuitem', 'combobox', 'switch'];

// Runs in the page. For each component, the elements its selectors match, each once, with their box and
// computed style; for each selector exception, whether it matches; the interactive elements that no
// selector matches; and, when `colours` is set, the colours every element paints, as computed. A hidden
// element is not on screen: it is left out. An exempted element is only counted.
function collect({ components, exceptions, interactive, properties, colours }) {
  const shown = (element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0
      && element.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true });
  };
  const matching = (selector) => {
    try { return [...document.querySelectorAll(selector)]; }
    catch { return null; }
  };
  const describe = (element) => {
    const classes = [...element.classList].slice(0, 2).map((name) => `.${name}`).join('');
    const text = (element.getAttribute('aria-label') ?? element.innerText ?? '').trim().replace(/\s+/g, ' ');
    const name = `${element.localName}${element.id ? `#${element.id}` : ''}${classes}`;
    return text ? `${name} « ${text.length > 40 ? `${text.slice(0, 40)}…` : text} »` : name;
  };

  const exempt = new Set();
  const exceptionsFound = exceptions.map(({ selector }) => {
    const candidates = matching(selector);
    if (!candidates) return { unreadable: true };
    const elements = candidates.filter(shown);
    for (const element of elements) exempt.add(element);
    return { matched: elements.length > 0 };
  });

  const described = new Set();
  const componentsFound = components.map(({ selectors }) => {
    const seen = new Set();
    let matched = false;
    const bySelector = selectors.map((selector) => {
      const candidates = matching(selector);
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
        elements.push({ label: describe(element), width, height, style });
      }
      return { selector, elements };
    });
    return { matched, selectors: bySelector };
  });

  // An element with several roles is reported once, under the first.
  const reported = new Set();
  const unknown = interactive.filter(({ element }) => !reported.has(element) && reported.add(element)
    && !described.has(element) && !exempt.has(element) && shown(element))
    .map(({ element, role }) => ({ role, label: describe(element) }));
  // The colours an element or one of its pseudo-elements paints, each with what it colours. A colour that
  // paints nothing is left out: a text colour without text of its own, which only passes to the children, a
  // border or an outline without width, a decoration without a line.
  const painted = [];
  if (colours) {
    const ownText = (element) => element.matches('input, textarea, select')
      || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    const drawn = (style, width) => !['none', 'hidden'].includes(style) && Number.parseFloat(width) > 0;
    const coloursOf = (computed, { text, shape }) => {
      const found = [];
      const add = (property, value) => { if (value && value !== 'none') found.push({ property, value }); };
      add('fond', computed.backgroundColor);
      if (computed.backgroundImage.includes('gradient')) add('fond', computed.backgroundImage);
      if (text) add('texte', computed.color);
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (drawn(computed[`border${side}Style`], computed[`border${side}Width`])) add('contour', computed[`border${side}Color`]);
      }
      if (drawn(computed.outlineStyle, computed.outlineWidth)) add('contour extérieur', computed.outlineColor);
      if (text && computed.textDecorationLine !== 'none') add('soulignement', computed.textDecorationColor);
      add('ombre', computed.boxShadow);
      if (text) add('ombre', computed.textShadow);
      if (shape) {
        add('remplissage', computed.fill);
        if (Number.parseFloat(computed.strokeWidth) > 0) add('trait', computed.stroke);
      }
      return found;
    };
    for (const element of document.querySelectorAll('body *')) {
      if (exempt.has(element) || !shown(element) || element.matches('style, script')) continue;
      const shape = element instanceof SVGGeometryElement || element instanceof SVGTextContentElement;
      const found = coloursOf(getComputedStyle(element), { text: ownText(element), shape });
      for (const pseudo of ['::before', '::after']) {
        const computed = getComputedStyle(element, pseudo);
        if (['none', 'normal'].includes(computed.content) || computed.display === 'none') continue;
        const text = !['""', "''"].includes(computed.content);
        for (const { property, value } of coloursOf(computed, { text, shape: false })) found.push({ property: `${property} (${pseudo})`, value });
      }
      if (found.length) painted.push({ label: describe(element), colours: found });
    }
  }
  return { components: componentsFound, exceptions: exceptionsFound, unknown, painted };
}

// Lengths are compared in pixels. The tolerance absorbs the rounding of layout, far below what an eye or a
// 1px drift can show.
const tolerance = 0.05;
const near = (found, expected) => Math.abs(found - expected) <= tolerance;
const pixelsOf = (text) => {
  const match = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)px$/.exec(text.trim());
  return match ? Number(match[1]) : Number.NaN;
};
const showPixels = (px) => `${Number(px.toFixed(2))}px`;
// A length DESIGN.md writes relative to the font size (1.55, -0.02em) is shown in pixels, as it is compared.
const showRelative = ({ px, label }) => (label.endsWith('px') ? label : `${showPixels(px)}, soit ${label}`);

// A computed colour as sRGB bytes and alpha, whatever notation Chromium serialises it in.
function renderedColour(text) {
  const [literal] = colourLiterals(text, { names: 'none' });
  if (!literal || literal.text !== text.trim()) return null;
  const alpha = /^rgba\(.*,\s*([^,)]+)\)$/.exec(literal.text) ?? /\/\s*([^)]+)\)$/.exec(literal.text);
  const opacity = !alpha ? 1 : alpha[1].trim().endsWith('%') ? Number.parseFloat(alpha[1]) / 100 : Number(alpha[1]);
  return { rgb: literal.rgb, alpha: opacity };
}

function showColour(text) {
  const colour = renderedColour(text);
  if (!colour) return text;
  if (colour.alpha === 0) return 'transparent';
  if (colour.alpha < 1) return text;
  return `#${colour.rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

// A colour follows its token only when it is opaque and equal to it, channel for channel.
function sameColour(text, expected) {
  const colour = renderedColour(text);
  return Boolean(colour) && colour.alpha === 1 && colour.rgb.every((channel, index) => channel === expected.rgb[index]);
}

// The radii of the four corners as they are drawn, horizontal then vertical: a percentage is taken of the
// box, and corners that would overlap are all scaled down by the same factor, as CSS does. A control whose
// radius is at least half its height is thus drawn like the 999px token.
function drawnRadii(corners, width, height) {
  const sized = corners.map((text) => {
    const [horizontal, vertical = horizontal] = text.trim().split(/\s+/);
    const size = (part, full) => (part.endsWith('%') ? (Number.parseFloat(part) / 100) * full : pixelsOf(part));
    return [size(horizontal, width), size(vertical, height)];
  });
  const [topLeft, topRight, bottomRight, bottomLeft] = sized;
  const fit = (side, a, b) => (a + b > 0 ? side / (a + b) : 1);
  const factor = Math.min(1, fit(width, topLeft[0], topRight[0]), fit(width, bottomLeft[0], bottomRight[0]),
    fit(height, topLeft[1], bottomLeft[1]), fit(height, topRight[1], bottomRight[1]));
  return sized.flat().map((radius) => radius * factor);
}

// The family a text is set in: the first of the list, whatever its quotes and letter case.
const firstFamily = (families) => families.split(',')[0].trim().replace(/^(["'])(.*)\1$/, '$2').toLowerCase();

// The colours of the displayed espace that nuit and nuit-doux stand for, as expected colours. Under Gaia par
// défaut, they are the tokens themselves, named as DESIGN.md names them.
function espaceColours(colors, apparence) {
  const labels = { nuit: 'couleur primaire de l’espace', 'nuit-doux': 'teinte pâle de la couleur primaire' };
  return Object.fromEntries(Object.entries(shadesOf(apparence.couleurPrimaire, colors)).map(([token, hex]) => {
    const own = typeof colors[token] === 'string' && colors[token].toUpperCase() === hex;
    return [token, { rgb: hexToRgb(hex), label: own ? `${token} ${colors[token]}` : `${labels[token]} ${hex} (${token})` }];
  }));
}

// The nuit tokens of DESIGN.md that the displayed espace must not show, given the colours that stand for them
// there: none when its couleur primaire is nuit, as under Gaia par défaut and in the console fournisseur.
function stayingNuit(colors, colours) {
  if (colours.nuit && sameColour(String(colors.nuit), colours.nuit)) return [];
  return ['nuit', 'nuit-doux'].filter((token) => typeof colors[token] === 'string' && renderedColour(colors[token]))
    .map((token) => ({ token, hex: colors[token], rgb: renderedColour(colors[token]).rgb }))
    .filter(({ rgb }) => !Object.values(colours).some((own) => own.rgb.every((channel, index) => channel === rgb[index])));
}

// The opaque colours of a computed value (a colour, a shadow, a gradient) that are one of `tokens`.
function* tokensIn(value, tokens) {
  for (const literal of colourLiterals(value, { names: 'none' })) {
    const colour = renderedColour(literal.text);
    if (colour?.alpha !== 1) continue;
    yield* tokens.filter(({ rgb }) => rgb.every((channel, index) => channel === colour.rgb[index]));
  }
}

// The mismatches between what a component entry expects and one element: rule, what is compared, the value
// found and the value DESIGN.md expects. A colour of the nuit tokens is that of the displayed espace.
function* mismatches(expected, { style, width, height }, colours) {
  const { rounded, typography, minHeight, size, padding } = expected;
  const [backgroundColor, textColor] = [expected.backgroundColor, expected.textColor]
    .map((colour) => (colour && colours[colour.token]) ?? colour);
  if (backgroundColor && !sameColour(style['background-color'], backgroundColor)) {
    yield { rule: 'fond', what: 'fond', found: showColour(style['background-color']), expected: backgroundColor.label };
  }
  if (textColor && !sameColour(style.color, textColor)) {
    yield { rule: 'texte', what: 'couleur du texte', found: showColour(style.color), expected: textColor.label };
  }
  if (rounded) {
    const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => style[`border-${corner}-radius`]);
    const drawn = drawnRadii(corners, width, height);
    const token = drawnRadii(corners.map(() => `${rounded.px}px`), width, height);
    if (!drawn.every((radius, index) => near(radius, token[index]))) {
      const found = corners.every((corner) => corner === corners[0]) ? corners[0] : corners.join(' ');
      yield { rule: 'rayon', what: 'rayon', found, expected: rounded.label };
    }
  }
  if (typography) {
    const typographic = (what, found, wanted) => ({ rule: 'typographie', what, found, expected: `${wanted} (typography.${typography.token})` });
    if (typography.fontFamily !== undefined && firstFamily(style['font-family']) !== firstFamily(typography.fontFamily)) {
      yield typographic('police', style['font-family'], typography.fontFamily);
    }
    if (typography.fontSize !== undefined && !near(pixelsOf(style['font-size']), typography.fontSize)) {
      yield typographic('taille du texte', style['font-size'], showPixels(typography.fontSize));
    }
    if (typography.fontWeight !== undefined && Number(style['font-weight']) !== typography.fontWeight) {
      yield typographic('graisse', style['font-weight'], typography.fontWeight);
    }
    if (typography.lineHeight && !near(pixelsOf(style['line-height']), typography.lineHeight.px)) {
      yield typographic('interligne', style['line-height'], showRelative(typography.lineHeight));
    }
    // « normal » adds no space between letters.
    const spacing = style['letter-spacing'] === 'normal' ? 0 : pixelsOf(style['letter-spacing']);
    if (typography.letterSpacing && !near(spacing, typography.letterSpacing.px)) {
      yield typographic('interlettrage', style['letter-spacing'], showRelative(typography.letterSpacing));
    }
  }
  if (expected.height && !near(height, expected.height.px)) {
    yield { rule: 'hauteur', what: 'hauteur', found: showPixels(height), expected: expected.height.label };
  }
  if (minHeight && !near(pixelsOf(style['min-height']), minHeight.px)) {
    yield { rule: 'hauteur-min', what: 'hauteur minimale', found: style['min-height'], expected: minHeight.label };
  }
  if (size && !(near(width, size.px) && near(height, size.px))) {
    yield { rule: 'dimensions', what: 'largeur × hauteur', found: `${showPixels(width)} × ${showPixels(height)}`, expected: `${size.label} × ${size.label}` };
  }
  if (expected.width && !near(width, expected.width.px)) {
    yield { rule: 'largeur', what: 'largeur', found: showPixels(width), expected: expected.width.label };
  }
  if (padding) {
    const sides = ['top', 'right', 'bottom', 'left'].map((side) => style[`padding-${side}`]);
    if (!sides.every((side, index) => near(pixelsOf(side), padding.sides[index]))) {
      yield { rule: 'marge-interne', what: 'marge intérieure', found: sides.join(' '), expected: padding.label };
    }
  }
}

// The rendered design check of a DESIGN.md header (as `readHeader` returns it), for one run over several
// pages. Reading the header checks it: an unreadable component entry, `selecteurs` key or exception is a
// DesignError, before any page is opened.
//
// `inspect(page, apparence)` returns the findings of one page open in Chromium, rendered with the given
// apparence de l'espace. Each finding names its rule, the element, the value found and what is expected; a
// component finding also names its component and selector. Height, width and size are those of the element's
// border box as it is drawn: a transform still running would change them, so a page is inspected at rest. A
// selector Chromium cannot read is a DesignError, not a finding.
//
// `finish()` returns the findings of the whole run, on DESIGN.md lines: the component entries no page showed
// and the selector exceptions that matched nothing. It also lists the entries marked prevue, for information.
export function screenCheck(header) {
  const components = readComponents(header);
  const exceptions = readExceptions(header).selectors;
  const compared = components.filter((component) => !component.planned);
  const colors = header.tokens.colors ?? {};
  const shownComponents = new Set();
  const usedExceptions = new Set();

  async function inspect(page, apparence) {
    const colours = espaceColours(colors, apparence);
    const forbidden = stayingNuit(colors, colours);
    // Roles are those Playwright computes, as `getByRole` finds them.
    const interactive = [];
    for (const role of interactiveRoles) {
      for (const element of await page.getByRole(role).elementHandles()) interactive.push({ element, role });
    }
    let collected;
    try {
      collected = await page.evaluate(collect, {
        components: compared.map(({ selectors }) => ({ selectors })),
        exceptions: exceptions.map(({ selector }) => ({ selector })),
        interactive,
        properties,
        colours: forbidden.length > 0,
      });
    } finally {
      await Promise.all(interactive.map(({ element }) => element.dispose()));
    }
    const findings = [];
    for (const [index, exception] of exceptions.entries()) {
      const { unreadable, matched } = collected.exceptions[index];
      if (unreadable) throw new DesignError(`exceptions, dans DESIGN.md : « ${exception.selector} » n’est pas un sélecteur CSS lisible.`);
      if (matched) usedExceptions.add(exception);
    }
    for (const [index, component] of compared.entries()) {
      if (collected.components[index].matched) shownComponents.add(component);
      for (const { selector, unreadable, elements } of collected.components[index].selectors) {
        if (unreadable) throw new DesignError(`selecteurs.${component.name}, dans DESIGN.md : « ${selector} » n’est pas un sélecteur CSS lisible.`);
        for (const element of elements) {
          for (const { rule, what, found, expected } of mismatches(component.expected, element, colours)) {
            findings.push({
              rule, component: component.name, selector, element: element.label, apparence: apparence.nom, found, expected: String(expected),
              message: `${what} : trouvé « ${found} », attendu « ${expected} » ; élément ${element.label}, sélecteur ${selector}.`,
            });
          }
        }
      }
    }
    for (const { role, label } of collected.unknown) {
      findings.push({
        rule: 'sans-fiche', element: label, apparence: apparence.nom, found: role, expected: 'une fiche ou une exception',
        message: `élément interactif (rôle ${role}) sans fiche ni exception : ${label} ; à relier à une fiche dans selecteurs, ou à inscrire dans exceptions.`,
      });
    }
    // An element is reported once for each thing it colours nuit.
    const primary = `couleur primaire de l’espace ${apparence.couleurPrimaire.toUpperCase()}, ou une couleur hors de nuit et nuit-doux`;
    for (const { label, colours: paintedColours } of collected.painted) {
      const reported = new Set();
      for (const { property, value } of paintedColours) {
        for (const { token, hex } of tokensIn(value, forbidden)) {
          if (reported.has(property)) continue;
          reported.add(property);
          findings.push({
            rule: 'apparence', element: label, property, apparence: apparence.nom, found: `${token} ${hex}`, expected: primary,
            message: `${property} en ${token} ${hex} sous l’apparence « ${apparence.nom} » : ${label} ; attendu ${primary}.`,
          });
        }
      }
    }
    return findings;
  }

  function finish() {
    const findings = [];
    for (const component of compared.filter((entry) => !shownComponents.has(entry))) {
      findings.push({
        rule: 'non-affichee', component: component.name, file: 'DESIGN.md', line: header.lineOf(['selecteurs', component.name]),
        message: `fiche « ${component.name} » : ses sélecteurs ne désignent aucun élément des écrans ouverts ; à corriger, ou à marquer prevue.`,
      });
    }
    for (const exception of exceptions.filter((entry) => !usedExceptions.has(entry))) {
      findings.push({
        rule: 'exception', file: 'DESIGN.md', line: exception.line,
        message: `exception sans effet : « ${exception.selector} » ne désigne aucun élément des écrans ouverts ; à retirer de DESIGN.md, ou à corriger.`,
      });
    }
    return { findings, planned: components.filter((component) => component.planned).map((component) => component.name) };
  }

  return { inspect, finish };
}
