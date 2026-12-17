// The movements of a stylesheet, read against the motion list of DESIGN.md: every duration, delay and curve the
// code writes in `transition` and `animation` (shorthands and longhands) is one of a movement the list names.
// The list is read by readMotion (design.mjs): durations and delays in milliseconds, curves as written there.
// And, for the rendered check, the movements a page plays under reduced motion, of which none may move an
// element or change its size.

// A CSS time, in milliseconds: « 150ms », « .15s », « 1.5s ».
const time = /^([+-]?(?:\d+\.?\d*|\.\d+))(ms|s)$/i;
const milliseconds = (token) => {
  const match = time.exec(token);
  if (!match) return null;
  const value = Number.parseFloat(match[1]);
  return match[2].toLowerCase() === 's' ? value * 1000 : value;
};
const curveKeywords = new Set(['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'step-start', 'step-end']);
const curveFunction = /^(cubic-bezier|steps|linear)\(/i;

// The items of a comma-separated value, with their offset in it, commas inside parentheses kept.
function* items(value) {
  let depth = 0, start = 0;
  for (let index = 0; index <= value.length; index += 1) {
    const char = value[index];
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if ((char === ',' && depth === 0) || index === value.length) {
      const item = value.slice(start, index);
      const lead = item.search(/\S/);
      if (lead >= 0) yield { text: item.trim(), offset: start + lead };
      start = index + 1;
    }
  }
}

// The words of an item, a function and its parentheses being one word.
function words(item) {
  const found = [];
  let depth = 0, word = '';
  for (const char of item) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (/\s/.test(char) && depth === 0) { if (word) found.push(word); word = ''; } else word += char;
  }
  if (word) found.push(word);
  return found;
}

// A curve as it compares: keywords in lower case, a function without spaces, its numbers written plainly.
export function sameCurve(curve) {
  const text = curve.trim().toLowerCase();
  const match = /^([a-z-]+)\((.*)\)$/s.exec(text);
  if (!match) return text;
  const args = match[2].split(',').map((arg) => {
    const plain = arg.trim();
    return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(plain) ? String(Number(plain)) : plain.replace(/\s+/g, ' ');
  });
  return `${match[1]}(${args.join(',')})`;
}

const isCurve = (word) => curveKeywords.has(word.toLowerCase()) || curveFunction.test(word);
const usesVariable = (text) => /\bvar\(/i.test(text);

// What a shorthand item moves: its duration, delay and curve (ease and 0 when it gives none). An item with no
// duration, or a duration of 0, moves nothing.
function shorthandMovement(item) {
  const times = [], curves = [];
  for (const word of words(item)) {
    const ms = milliseconds(word);
    if (ms !== null) times.push({ word, ms });
    else if (isCurve(word)) curves.push(word);
  }
  if (!times.length || times[0].ms === 0) return null;
  return { duration: times[0], delay: times[1] ?? { word: '0s', ms: 0 }, curve: curves[0] ?? 'ease' };
}

const listed = (motion) => (motion.length
  ? motion.map((entry) => `${entry.name} (${entry.duration}ms${entry.delay ? `, délai ${entry.delay}ms` : ''} ${entry.timingFunction})`).join(', ')
  : 'aucun : DESIGN.md n’a pas de liste motion');

const finding = (value, what, motion) => ({
  rule: 'mouvement',
  value,
  message: `mouvement « ${what} » absent de la liste motion de DESIGN.md ; autorisé : ${listed(motion)}.`,
});

// The findings for one declaration of a stylesheet: property, value and the offset of its value in the text.
export function* motionFindings({ property, value }, motion) {
  const kind = /^(transition|animation)(?:-(duration|delay|timing-function))?$/.exec(property);
  if (!kind) return;
  const [, , longhand] = kind;
  for (const item of items(value)) {
    if (/^(none|initial|inherit|unset|revert|revert-layer)$/i.test(item.text)) continue;
    if (usesVariable(item.text)) {
      yield { offset: item.offset, ...finding(item.text, `${item.text}, écrit par une variable que la vérification ne peut pas lire`, motion) };
      continue;
    }
    if (longhand === 'duration' || longhand === 'delay') {
      const ms = milliseconds(item.text);
      if (ms === null || ms === 0) continue;
      const known = motion.some((entry) => (longhand === 'duration' ? entry.duration : entry.delay) === ms);
      if (!known) yield { offset: item.offset, ...finding(item.text, longhand === 'delay' ? `délai ${item.text}` : item.text, motion) };
      continue;
    }
    if (longhand === 'timing-function') {
      if (!motion.some((entry) => sameCurve(entry.timingFunction) === sameCurve(item.text))) {
        yield { offset: item.offset, ...finding(item.text, item.text, motion) };
      }
      continue;
    }
    const movement = shorthandMovement(item.text);
    if (!movement) continue;
    const { duration, delay, curve } = movement;
    const known = motion.some((entry) => entry.duration === duration.ms && entry.delay === delay.ms
      && sameCurve(entry.timingFunction) === sameCurve(curve));
    if (known) continue;
    const what = `${duration.word} ${curve}${delay.ms ? `, délai ${delay.word}` : ''}`;
    yield { offset: item.offset, ...finding(item.text, what, motion) };
  }
}

// A movement a component writes itself, with element.animate(): its duration and curve are not in the stylesheet,
// where the list is checked.
export const scriptedMotion = /\.animate\(/g;
export const scriptedFinding = {
  rule: 'mouvement',
  value: '.animate(',
  message: 'mouvement écrit en JavaScript (element.animate) : la liste motion de DESIGN.md ne peut pas le vérifier ; autorisé : une animation ou une transition de la feuille de styles, avec une durée et une courbe de la liste.',
};

// Under reduced motion nothing moves or changes size (DESIGN.md): an animation or a transition may change
// opacity and colours only. The properties that move an element or change its size.
export const movingProperties = /^(transform|translate|scale|rotate|offset-.*|inset.*|top|left|right|bottom|(min-|max-)?(width|height)|(min-|max-)?(inline|block)-size|margin.*|padding.*|grid-template-.*)$/;

// Runs in the page, before its scripts (an init script of the rendered check): records every animation and
// transition the page starts, with what it animates, in `window.__gaiaMotions`. The rendered check reads them
// with `movementsOf`, under reduced motion.
export function recordMotion() {
  if (window.__gaiaMotions) return;
  const seen = (window.__gaiaMotions = []);
  const onStart = (event) => {
    const pseudo = event.pseudoElement || null;
    const ofTarget = document.getAnimations().filter((animation) =>
      animation.effect?.target === event.target && (animation.effect.pseudoElement ?? null) === pseudo);
    const animation = event.type === 'transitionrun'
      ? ofTarget.find((candidate) => candidate instanceof CSSTransition && candidate.transitionProperty === event.propertyName)
      : ofTarget.find((candidate) => candidate instanceof CSSAnimation && candidate.animationName === event.animationName);
    if (animation) seen.push(animation);
  };
  addEventListener('animationstart', onStart, true);
  addEventListener('transitionrun', onStart, true);
}

// Runs in the page. Every animation and transition the page has started since `recordMotion` and still runs,
// once: the element it animates (described as the findings name elements), and the properties it animates.
export function movementsOf() {
  const all = new Set([...(window.__gaiaMotions ?? []), ...document.getAnimations()]);
  const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const describe = (element, pseudo) => {
    if (!(element instanceof Element)) return 'élément retiré';
    const classes = [...element.classList].slice(0, 3).map((name) => `.${name}`).join('');
    return `${element.localName}${classes}${pseudo ?? ''}`;
  };
  const found = new Map();
  for (const animation of all) {
    const effect = animation.effect;
    if (!effect) continue;
    const properties = animation instanceof CSSTransition ? [animation.transitionProperty]
      : [...new Set(effect.getKeyframes().flatMap((frame) => Object.keys(frame)))]
        .filter((key) => !['offset', 'computedOffset', 'easing', 'composite'].includes(key)).map(kebab);
    const label = describe(effect.target, effect.pseudoElement);
    const name = animation instanceof CSSAnimation ? animation.animationName : null;
    const key = `${label} ${name ?? ''} ${properties.join(',')}`;
    if (!found.has(key)) found.set(key, { label, name, properties });
  }
  return [...found.values()];
}

// The findings of the movements of a page under reduced motion: one for each animation or transition that
// moves an element or changes its size.
export function reducedMotionFindings(movements, { apparence }) {
  return movements.flatMap(({ label, name, properties }) => {
    const moving = properties.filter((property) => movingProperties.test(property));
    if (!moving.length) return [];
    const what = name ? `l’animation « ${name} »` : 'une transition';
    return [{
      rule: 'mouvement-reduit', element: label, apparence: apparence.nom, found: moving.join(', '), expected: 'opacité ou couleur seulement',
      message: `en mouvement réduit, ${what} déplace ou redimensionne ${label} (${moving.join(', ')}) : rien ne se déplace ni ne change de taille, seuls les fondus restent.`,
    }];
  });
}
