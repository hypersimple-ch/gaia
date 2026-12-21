// The page of verification of DESIGN.md (#247): what it shows, line by line, from one run of the rendered
// design check (its --json findings and its screenshots), from `pnpm check:design --json`, from the
// delivered mockups and from the Git history. Each line is one decision for the design owner, who gives it a
// verdict on the page; the verdicts make the work list of « Compléter DESIGN.md » (#249). The console
// fournisseur is left out (#226): its screens and files are only counted.
//
// Nothing here reads a file, runs Git or opens a browser: the command (scripts/design-verification.mjs)
// gathers what it needs and hands it over, so that a sample run can be checked without them.
import { anonymous, elementKind } from './ratchet.mjs';
import { gaiaParDefaut } from './apparences.mjs';
import { captureName, stateLabel } from './screens.mjs';
import { isHexColour, rgbToHex } from './colours.mjs';

// The apparence whose colours the component entries name: under it, nuit is nuit.
export const reference = gaiaParDefaut.nom;

// The interface code the page covers: the application and @gaia/ui, and the lines of DESIGN.md the code
// check reports (an exception without effect). The console fournisseur's own code is left out.
const applicationCode = (file) => file.startsWith('apps/web/') || file.startsWith('packages/ui/') || file === 'DESIGN.md';

// The text a label shows, between « and », without the ellipsis that cut it; null for a label without one.
export function shownText(label) {
  const text = /« (.*) »$/.exec(label ?? '')?.[1];
  return text === undefined ? null : text;
}

// The element name of a label (`button`, `input`), before its id and classes.
export const tagOf = (label) => /^[a-z][a-z0-9-]*/.exec(label ?? '')?.[0] ?? null;

// The classes of the interface a label or a selector names: not those React Aria gives every control.
export const classesOf = (text) => [...new Set([...(text ?? '').replace(/« .* »$/, '').matchAll(/\.([a-zA-Z_][\w-]*)/g)]
  .map(([, name]) => name).filter((name) => !name.startsWith('react-aria-')))];

// Where a finding on a screen was made, as a line reads it.
export const placeOf = ({ ecran, etat, variante, apparence, couleursForcees, largeur }) =>
  `${ecran} · ${stateLabel({ etat, variante })} · ${apparence}${couleursForcees ? ', couleurs forcées' : ''} · ${largeur} px`;

export const plural = (count, one, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
// A list sorted from the highest key to the lowest.
const highestFirst = (list, keyOf) => [...list].sort((a, b) => keyOf(b) - keyOf(a));
const mostFoundFirst = (lines) => highestFirst(lines, ({ occurrences }) => occurrences.length);

// The findings sorted by what the page does with them: `entries`, findings that set a component entry against
// the screen or that a line of DESIGN.md carries; `unknown`, elements without an entry; `others`, the other
// findings of the application's screens; `console`, those of the console fournisseur. Each keeps its index in
// the list read, which the page shows on its line.
export function sortScreenFindings(findings, consoleScreens) {
  const sorted = { entries: [], unknown: [], others: [], console: [] };
  findings.forEach((finding, index) => {
    const indexed = { ...finding, index };
    if (finding.ecran && consoleScreens.has(finding.ecran)) sorted.console.push(indexed);
    else if (!finding.ecran || finding.component) sorted.entries.push(indexed);
    else if (finding.rule === 'sans-fiche') sorted.unknown.push(indexed);
    else sorted.others.push(indexed);
  });
  return sorted;
}

// The occurrence of a finding that best shows it: under Gaia par défaut, with its box and its screenshot when
// there is one, at rest, at 1366 px.
function representative(occurrences, captures) {
  const score = (finding) => (finding.apparence === reference ? 16 : 0) + (finding.couleursForcees ? 0 : 8)
    + (finding.box && captures.has(captureOf(finding)) ? 4 : 0) + (finding.etat === 'repos' ? 2 : 0) + (finding.largeur === 1366 ? 1 : 0);
  return highestFirst(occurrences, score)[0];
}

// The screenshot of a finding on a screen.
export const captureOf = (finding) => captureName(finding, finding, finding.largeur);

// An image of a finding: its screenshot, its width in pixels of the page (wider than the screen when the page
// overflows), and the element's box in it, if the run gave one. `captures` gives the width of each screenshot.
function imageOf(finding, captures) {
  if (!finding?.ecran) return null;
  const capture = captureOf(finding);
  if (!captures.has(capture)) return { missing: capture };
  return { capture, box: finding.box ?? null, width: captures.get(capture) ?? finding.largeur, place: placeOf(finding) };
}

// The distinct values found, each with how often and where, the most frequent first.
function valuesOf(occurrences) {
  const groups = Map.groupBy(occurrences, ({ property, found, expected }) => JSON.stringify([property ?? null, found ?? null, expected ?? null]));
  return highestFirst([...groups.values()].map((same) => ({
    property: same[0].property ?? null, found: same[0].found ?? null, expected: same[0].expected ?? null,
    count: same.length, occurrences: same,
  })), ({ count }) => count);
}

// --- Specimens: an element drawn as its entry says, and as the screen shows it. -----------------------------

// The CSS of a component entry, as readComponents gives what it expects.
export function entryStyle(expected) {
  const style = {};
  if (expected.backgroundColor) style.background = rgbToHex(expected.backgroundColor.rgb);
  if (expected.textColor) style.color = rgbToHex(expected.textColor.rgb);
  if (expected.rounded) {
    // One radius when the four corners share it, each corner in the order of CSS otherwise.
    const corners = expected.rounded.corners.map(({ px }) => `${px}px`);
    style['border-radius'] = new Set(corners).size === 1 ? corners[0] : corners.join(' ');
  }
  const { typography } = expected;
  if (typography) {
    if (typography.fontFamily) style['font-family'] = typography.fontFamily;
    if (typography.fontSize !== undefined) style['font-size'] = `${typography.fontSize}px`;
    if (typography.fontWeight !== undefined) style['font-weight'] = String(typography.fontWeight);
    if (typography.lineHeight) style['line-height'] = `${typography.lineHeight.px}px`;
    if (typography.letterSpacing) style['letter-spacing'] = `${typography.letterSpacing.px}px`;
  }
  if (expected.height) style.height = `${expected.height.px}px`;
  if (expected.minHeight) style['min-height'] = `${expected.minHeight.px}px`;
  if (expected.size) Object.assign(style, { width: `${expected.size.px}px`, height: `${expected.size.px}px` });
  if (expected.width) style.width = `${expected.width.px}px`;
  if (expected.padding) style.padding = expected.padding.sides.map((side) => `${side}px`).join(' ');
  return style;
}

// A value found that CSS can draw: no quote, bracket or semicolon that would leave the property.
const drawable = (value) => typeof value === 'string' && /^[-#().,%\w\s"'/]+$/u.test(value) && !/[;{}<>]/.test(value);

// The CSS properties a property of the rendered check sets, from the value it found.
function foundStyle(property, found) {
  if (!drawable(found)) return null;
  switch (property) {
    case 'fond': {
      // « transparent, sur #F1F4F8 » shows the surface behind.
      const colour = [...found.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)].at(-1)?.[0];
      return { background: colour ?? (found.startsWith('transparent') ? 'transparent' : found) };
    }
    case 'couleur du texte': return { color: found };
    case 'rayon': return { 'border-radius': found };
    case 'police': return { 'font-family': found };
    case 'taille du texte': return { 'font-size': found };
    case 'graisse': return { 'font-weight': found };
    case 'interligne': return { 'line-height': found };
    case 'interlettrage': return { 'letter-spacing': found };
    case 'hauteur': return { height: found };
    case 'hauteur minimale': return { 'min-height': found };
    case 'largeur': return { width: found };
    case 'largeur × hauteur': {
      const [width, height] = found.split(' × ');
      return height ? { width, height } : null;
    }
    case 'marge intérieure': return { padding: found };
    default: return null;
  }
}

// The two specimens of a line: the element as its entry draws it, and with what the screen shows in place of
// each property that differs (the value most often found under Gaia par défaut).
function specimensOf(entry, occurrences, text) {
  if (!entry) return null;
  const fiche = entryStyle(entry.expected);
  const ecran = { ...fiche };
  const byProperty = Map.groupBy(valuesOf(occurrences.filter(({ apparence, couleursForcees }) => apparence === reference && !couleursForcees)), ({ property }) => property);
  let drawn = false;
  for (const [property, list] of byProperty) {
    const style = foundStyle(property, list[0].found);
    if (style) { Object.assign(ecran, style); drawn = true; }
  }
  return { text: text || entry.name, fiche, ecran: drawn ? ecran : null };
}

// --- Mockups -------------------------------------------------------------------------------------------------

// The value of a measured element of a mockup for a property of the rendered check.
const mockupProperty = {
  fond: 'background', 'couleur du texte': 'color', rayon: 'radius', police: 'fontFamily', 'taille du texte': 'fontSize',
  graisse: 'fontWeight', interligne: 'lineHeight', interlettrage: 'letterSpacing', hauteur: 'height', 'hauteur minimale': 'minHeight',
  largeur: 'width', 'marge intérieure': 'padding',
};
function mockupValue(element, property) {
  if (property === 'largeur × hauteur') return element.width && element.height ? `${element.width} × ${element.height}` : null;
  // A mockup seldom sets a minimum height: the height it draws then says what it wanted.
  if (property === 'hauteur minimale' && ['auto', '0px'].includes(element.values.minHeight)) {
    return element.height ? `aucune, hauteur dessinée ${element.height}` : null;
  }
  return element.values[mockupProperty[property]] ?? null;
}

// The kind of an element, as a mockup and the application may draw it: a button and a link that look alike
// are often one in a mockup and the other in the code.
const kindOf = (tag) => (['button', 'a'].includes(tag) ? 'action' : tag);

// The values the delivered mockups give the elements of a line, found by their kind and the text they show
// (an element with no text cannot be found in them): for each property, the distinct values with the mockups
// that show them. `searched` lists the texts looked for.
export function mockupValuesOf(occurrences, mockups) {
  const sought = new Map();
  for (const { element } of occurrences) {
    const text = shownText(element);
    if (text) sought.set(`${kindOf(tagOf(element))}|${text}`, { kind: kindOf(tagOf(element)), text });
  }
  const properties = [...new Set(occurrences.map(({ property }) => property).filter(Boolean))];
  const matches = mockups.filter((candidate) => [...sought.values()].some(({ kind, text }) => kindOf(candidate.tag) === kind
    && (text.endsWith('…') ? candidate.text.startsWith(text.slice(0, -1)) : candidate.text === text)));
  const values = properties.map((property) => {
    const found = Map.groupBy(matches.map((element) => ({ value: mockupValue(element, property), file: element.file }))
      .filter(({ value }) => value !== null && value !== undefined && value !== ''), ({ value }) => value);
    return { property, values: [...found].map(([value, list]) => ({ value, files: [...new Set(list.map(({ file }) => file))] })) };
  });
  return { searched: [...sought.values()].map(({ text }) => text), values };
}

// --- History -------------------------------------------------------------------------------------------------

// Two commit dates, as Git writes them short (AAAA-MM-JJ), compared.
const later = (a, b) => Boolean(a) && (!b || a > b);

// How a line of disagreement is classified, from where it is found and from the history: whether the entry
// stayed behind a change of the code, the screen strayed from its entry, or a variant is to be described.
// Only a proposal: the verdict is the design owner's, by the rule written at the top of the page.
export function classify({ rule, occurrences, history }) {
  if (rule === 'non-affichee') return 'Fiche sur aucun écran : ses sélecteurs ne trouvent rien.';
  if (rule === 'exception') return 'Exception sans effet : son sélecteur ne désigne rien.';
  if (occurrences.length && occurrences.every(({ largeur }) => largeur === 390)) {
    return 'Téléphone seulement : variante de la fiche à décrire, ou écran à corriger.';
  }
  const states = new Set(occurrences.map(({ etat }) => etat));
  if (states.size && [...states].every((etat) => ['attente', 'chargement'].includes(etat))) {
    return `État « ${[...states].join(' », « ')} » seulement : variante de la fiche à décrire, ou écran à corriger.`;
  }
  const [fiche, code] = [history.fiche[0]?.date, history.code[0]?.date];
  if (later(code, fiche)) {
    return `À vérifier dans l’historique : le code de ses classes a changé le ${code}${fiche ? `, après la fiche (${fiche})` : ', la fiche jamais'}. La fiche n’est en retard que si ce changement voulait ce que montre l’écran.`;
  }
  if (fiche) return `Écran à corriger : la fiche (${fiche}) est plus récente que le code${code ? ` (${code})` : ''}.`;
  return 'Écran à corriger : rien dans l’historique ne montre une fiche en retard.';
}

// --- Lines ---------------------------------------------------------------------------------------------------

// The difference, written plainly, for the most frequent values.
function differenceOf(values) {
  const shown = values.slice(0, 3).map(({ property, found, expected, count }) =>
    `${property ?? 'valeur'} : ${found ?? '?'} à l’écran, ${expected ?? '?'} selon la fiche (${plural(count, 'fois', 'fois')})`);
  const more = values.length > 3 ? [`et ${plural(values.length - 3, 'autre valeur', 'autres valeurs')}`] : [];
  return [...shown, ...more];
}

// The screens a line was found on, each once.
const screensOf = (occurrences) => [...new Set(occurrences.map(({ ecran }) => ecran).filter(Boolean))];

// The lines of disagreement between a component entry and the screen: one per entry and rule, and one per
// line of DESIGN.md that a finding carries (an entry no screen shows, an exception without effect).
function disagreements(findings, { components, captures, mockups, history }) {
  // A phone or hover variant is found under its own name, with the selectors of its entry.
  const byEntry = new Map(components.flatMap((entry) => [[entry.name, entry],
    ...[entry.phone, entry.hover].filter(Boolean).map((variant) => [variant.name, { ...variant, selectors: entry.selectors }])]));
  const groups = Map.groupBy(findings, ({ rule, component, selector }) => (component ? `${component}:${rule}` : `${rule}:${selector}`));
  return mostFoundFirst([...groups].map(([key, occurrences]) => {
    const [{ rule, component, selector }] = occurrences;
    const entry = byEntry.get(component);
    const onScreen = occurrences.filter(({ ecran }) => ecran);
    const values = valuesOf(onScreen);
    const lineHistory = {
      fiche: component ? history.fiche(component) : [],
      code: history.code(classesOf((entry?.selectors ?? [selector]).join(' '))),
    };
    const shown = representative(onScreen, captures);
    return {
      id: `desaccord:${key}`, kind: rule === 'non-affichee' ? 'non-affichee' : rule === 'exception' ? 'exception' : 'desaccord',
      title: component ? `${component} · ${rule}` : `exception « ${selector} » · ${rule}`,
      rule, component: component ?? null, selector: selector ?? null, occurrences,
      difference: onScreen.length ? differenceOf(values) : occurrences.map(({ message }) => message),
      values, fiche: entry ? Object.entries(entryStyle(entry.expected)) : [],
      selectors: entry?.selectors ?? [],
      mockup: onScreen.length ? mockupValuesOf(onScreen, mockups) : null,
      image: imageOf(shown, captures),
      specimens: onScreen.length ? specimensOf(entry, onScreen, shownText(shown?.element)) : null,
      history: lineHistory, classement: classify({ rule, occurrences: onScreen, history: lineHistory }),
      screens: screensOf(onScreen),
    };
  }));
}

// The lines of interactive elements without an entry: one per kind of element, as the ratchet tells them apart.
function withoutEntry(findings, { captures, history }) {
  const groups = Map.groupBy(findings, ({ element }) => elementKind(anonymous(element)));
  return mostFoundFirst([...groups].map(([kind, occurrences]) => {
    const shown = representative(occurrences, captures);
    return {
      id: `sans-fiche:${kind}`, kind: 'sans-fiche', title: kind, occurrences,
      role: [...new Set(occurrences.map(({ found }) => found).filter(Boolean))].join(', ') || null,
      labels: [...new Set(occurrences.map(({ element }) => element))].slice(0, 6),
      image: imageOf(shown, captures), screens: screensOf(occurrences),
      history: { code: history.code(classesOf(kind)) },
    };
  }));
}

// The lines of values of the code DESIGN.md does not hold: one per rule and value.
function codeValues(findings, { history }) {
  const groups = Map.groupBy(findings, ({ rule, value }) => `${rule}:${value}`);
  return mostFoundFirst([...groups].map(([key, occurrences]) => {
    const [{ rule, value }] = occurrences;
    const files = [...new Set(occurrences.map(({ file }) => file))];
    return {
      id: `code:${key}`, kind: 'code', title: `${value} · ${rule}`, rule, value, occurrences,
      colour: typeof value === 'string' && isHexColour(value) ? value : null,
      files, history: { value: history.value(String(value), files) },
    };
  }));
}

// The lines of the other findings of the application's screens, for information: one per rule and component
// entry or kind of element.
function otherFindings(findings) {
  const groups = Map.groupBy(findings, ({ rule, component, element }) => `${rule}:${component ?? elementKind(anonymous(element ?? ''))}`);
  return mostFoundFirst([...groups].map(([key, occurrences]) => ({
    id: `autre:${key}`, kind: 'autre', title: key.replace(':', ' · '), occurrences, message: occurrences[0].message,
    screens: screensOf(occurrences),
  })));
}

// The lines of the phone: every state of every screen of the application at 390 px.
function phoneStates(renders, captures) {
  return renders.map((render) => {
    const capture = captureName(render, { apparence: reference, couleursForcees: false }, 390);
    return {
      id: `telephone:${render.ecran}:${stateLabel(render)}`, kind: 'telephone', title: `${render.ecran} · ${stateLabel(render)}`,
      image: captures.has(capture) ? { capture, box: null, width: captures.get(capture) ?? 390, place: `${render.ecran} · ${stateLabel(render)} · ${reference} · 390 px` } : { missing: capture },
    };
  });
}

// The rule of decision, written at the top of the page (#223, Q6).
export const decisionRule = 'Quand une fiche et l’écran ne sont pas d’accord, l’écran ne l’emporte que si l’historique montre que la fiche est restée en retard sur un changement voulu. Sinon, c’est l’écran qu’on corrige.';

// The verdicts each kind of line offers, as [key, text].
export const verdicts = {
  desaccord: [['ecran', 'L’écran a tort : corriger le code'], ['fiche', 'La fiche est en retard : la mettre à jour'], ['variante', 'Variante à décrire (téléphone ou état)']],
  'non-affichee': [['montrer', 'Montrer l’élément sur un écran du robot'], ['prevue', 'Marquer la fiche « prevue »'], ['retirer', 'Retirer la fiche']],
  exception: [['retirer', 'Retirer l’exception'], ['corriger', 'Corriger son sélecteur']],
  'sans-fiche': [['rattacher', 'Rattacher à une fiche existante'], ['creer', 'Créer une fiche'], ['defaut', 'Défaut du code']],
  code: [['entrer', 'Entrer dans DESIGN.md'], ['sortir', 'Sortir du code']],
  mesure: [['confirmer', 'Confirmer le retrait'], ['annuler', 'Annuler le retrait']],
  // One per value the page finds for the border of the fields (see fieldBorderChoices).
  bord: [],
  telephone: [['juste', 'Juste : il devient la référence et donne une fiche de variante'], ['corriger', 'À corriger : il sera dessiné avant d’être codé']],
};

// The verdicts of the border of the fields: keep one of the values found, everywhere.
export const fieldBorderChoices = (values) => values.map(({ value, where }) =>
  [value.replace('#', ''), `Garder ${value} partout${where.some((place) => place.includes('gris-champ')) ? ' (gris-champ)' : ''}`]);

// What the page shows, part by part, from what the command gathered:
// - `screen`: the findings of the run of `pnpm check:design:screen` (its --json, all parts together);
// - `code`: the findings of `pnpm check:design --json`;
// - `components`: the component entries of DESIGN.md, as readComponents gives them;
// - `consoleScreens`: the names of the console fournisseur's screens;
// - `phone`: the renders of the application's screens shown at 390 px (ecran, etat, variante);
// - `captures`: the screenshots of the run, each name with its width in pixels of the page;
// - `mockups`: the elements of the delivered mockups, as measureMockups gives them;
// - `history`: `fiche(name)`, `code(classes)` and `value(value, files)`, each the commits, newest first;
// - `measures`: the measures Mateo removed, each with its commit and the lines it removed;
// - `fieldBorders`: the values of the border of the fields, each with where it is written;
// - `generated`: the date, the commit of the checkout and the run read.
export function verificationOf({ screen, code, components, consoleScreens, phone, captures, mockups, history, measures, fieldBorders, generated }) {
  const sorted = sortScreenFindings(screen, consoleScreens);
  const codeFindings = code.map((finding, index) => ({ ...finding, index }));
  const ownCode = codeFindings.filter(({ file }) => applicationCode(file));
  const context = { components, captures, mockups, history };
  const parts = [
    { id: 'desaccords', title: 'Désaccords entre une fiche et l’écran', intro: 'Pour chaque fiche et chaque règle : l’image d’aujourd’hui, l’élément selon la fiche et selon l’écran, la différence, les valeurs de la fiche, de la maquette et de l’écran, l’historique et un classement proposé.', lines: disagreements(sorted.entries, context) },
    { id: 'sans-fiche', title: 'Éléments sans fiche', intro: 'Éléments interactifs qu’aucune fiche ne décrit : les rattacher à une fiche existante, créer une fiche, ou les classer comme défaut du code.', lines: withoutEntry(sorted.unknown, context) },
    { id: 'code', title: 'Valeurs du code absentes de DESIGN.md', intro: 'Écarts de pnpm check:design dans l’application et @gaia/ui : la valeur entre dans DESIGN.md, ou sort du code.', lines: codeValues(ownCode, context) },
    { id: 'mesures', title: 'Mesures retirées par Mateo', intro: 'Mesures que le guide de design donnait et qu’un commit de Mateo a retirées : confirmer ou annuler le retrait.', lines: measures.map((measure) => ({ ...measure, id: `mesure:${measure.id}`, kind: 'mesure' })) },
    { id: 'bord', title: 'Bord des champs', intro: 'Plusieurs gris pour le bord des champs : une seule valeur est retenue.', lines: [{
      id: 'bord-des-champs', kind: 'bord', title: 'Bord des champs', values: fieldBorders.values, choices: fieldBorderChoices(fieldBorders.values),
      images: fieldBorders.images.map((finding) => imageOf(finding, captures)).filter(Boolean),
    }] },
    { id: 'telephone', title: 'Téléphone', intro: 'Chaque écran et chaque état de l’application à 390 px, sous Gaia par défaut, tirés des captures du robot.', lines: phoneStates(phone, captures) },
  ];
  return {
    generated, rule: decisionRule, parts,
    others: { id: 'autres', title: 'Autres écarts des écrans de l’application (pour information)', intro: 'Contraste, apparence, couleurs forcées, logo, texte coupé… Ils ne mettent pas une fiche en cause : ils relèvent des tickets du code. Rien à trancher ici.', lines: otherFindings(sorted.others) },
    leftOut: { screen: sorted.console.length, code: codeFindings.length - ownCode.length },
    counts: { screen: screen.length, code: code.length },
  };
}

// The screenshots a page shows, each once.
export function imagesOf(model) {
  const lines = [...model.parts.flatMap(({ lines }) => lines), ...model.others.lines];
  return [...new Set(lines.flatMap((line) => [line.image, ...(line.images ?? [])]).map((image) => image?.capture).filter(Boolean))];
}
