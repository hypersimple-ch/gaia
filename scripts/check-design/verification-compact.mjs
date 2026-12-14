// The compact page of verification of DESIGN.md (#249): the lines of the detailed page (verification-page.mjs),
// gathered in cards, a few to a row, each with what is needed to decide at a glance: the element as the
// screen shows it and as its entry draws it, one short line per line, and the verdict. A card groups the lines
// of one component entry, of one kind of element without an entry, of one rule of the code, or of one screen
// at 390 px. Both pages keep their verdicts under the same key: a verdict given on one is on the other.
//
// The recommendations of a line come from a file next to the page, written after the page is produced
// (`recommandations.js`, `window.gaiaRecommandations = { <id>: { verdict, raison, detail } }`): a card shows
// them, and « D'accord » gives each of its lines its recommendation. Nothing is decided until then.
import { shownText, tagOf, plural, verdicts } from './verification.mjs';
import { escape, facesOf, imagePath, imageView, inScript, lineNumbers, script, storageKey, style, styleOf, toolbar } from './verification-page.mjs';

export const recommendationsFile = 'recommandations.js';

// The verdicts as a card shows them, short; the label keeps the full text in its title, for the exports.
const shortChoices = {
  desaccord: { ecran: 'Corriger l’écran', fiche: 'Fiche en retard', variante: 'Variante' },
  'non-affichee': { montrer: 'Montrer à l’écran', prevue: 'Marquer « prevue »', retirer: 'Retirer la fiche' },
  exception: { retirer: 'Retirer', corriger: 'Corriger le sélecteur' },
  'sans-fiche': { rattacher: 'Rattacher', creer: 'Créer une fiche', defaut: 'Défaut du code' },
  code: { entrer: 'Entrer dans DESIGN.md', sortir: 'Sortir du code' },
  mesure: { confirmer: 'Confirmer le retrait', annuler: 'Annuler le retrait' },
  telephone: { juste: 'Juste', corriger: 'À corriger' },
};
const shortOf = (kind, key, text) => shortChoices[kind]?.[key] ?? text.replace(/ partout.*$/, '');

// The kind of an element without an entry, as a card gathers them: its tag and its classes, without the id
// React generates nor the text it shows.
const elementGroup = (title) => `${tagOf(title) ?? 'élément'}${[...title.replace(/« .* »$/, '').matchAll(/\.([\w-]+)/g)].map(([, name]) => `.${name}`).join('')}`;

// The card a line goes in: its key and its title.
function cardOf(line) {
  switch (line.kind) {
    case 'desaccord': return [`fiche:${line.component}`, line.component];
    case 'sans-fiche': { const group = elementGroup(line.title); return [`element:${group}`, group]; }
    case 'code': return [`regle:${line.rule}`, `Règle « ${line.rule} »`];
    case 'telephone': { const screen = line.title.split(' · ')[0]; return [`ecran:${screen}`, screen]; }
    default: return [line.id, line.title];
  }
}

// The element of a card as its entry draws it and as the screen shows it: every property any of its lines
// finds different, together.
function specimensOf(lines) {
  const drawn = lines.map(({ specimens }) => specimens).filter(Boolean);
  if (!drawn.length) return null;
  const [{ fiche, text }] = drawn;
  const differs = drawn.flatMap(({ ecran }) => Object.entries(ecran ?? {}).filter(([property, value]) => fiche[property] !== value));
  return { text, fiche, ecran: differs.length ? { ...fiche, ...Object.fromEntries(differs) } : null };
}

// The cards of a part of the page, in the order their first line comes.
export function cardsOf(part) {
  const cards = new Map();
  for (const line of part.lines) {
    const [key, title] = cardOf(line);
    if (!cards.has(key)) cards.set(key, { key, title, kind: line.kind, lines: [] });
    cards.get(key).lines.push(line);
  }
  return [...cards.values()].map((card) => ({
    ...card,
    image: card.lines.map(({ image }) => image).find((image) => image?.box) ?? card.lines.find(({ image }) => image)?.image ?? null,
    specimens: specimensOf(card.lines),
  }));
}

// What a line says in one short sentence.
function summaryOf(line) {
  switch (line.kind) {
    case 'desaccord': {
      const [first, ...more] = line.values;
      if (!first) return line.difference[0] ?? '';
      return `${first.property ?? line.rule} : ${first.found} → ${first.expected}${more.length ? ` (et ${plural(more.length, 'autre valeur', 'autres valeurs')})` : ''}`;
    }
    case 'non-affichee': case 'exception': return line.difference[0] ?? '';
    case 'sans-fiche': {
      const text = shownText(line.labels[0] ?? line.title);
      return `${text ? `« ${text} »` : line.role ?? line.title} · ${line.screens.slice(0, 3).join(', ')}${line.screens.length > 3 ? '…' : ''}`;
    }
    case 'code': return `${line.value} · ${line.files.join(', ')}`;
    case 'telephone': return line.title.split(' · ').slice(1).join(' · ');
    default: return '';
  }
}

// A value of the code, drawn: a colour, a radius, a shadow or a size.
function sampleOf(line) {
  if (line.kind !== 'code') return '';
  const value = String(line.value);
  const sample = line.colour ? { background: value }
    : line.rule === 'ombre' ? { 'box-shadow': value, background: 'white' }
      : line.rule === 'rayon' ? { 'border-radius': value, border: '2px solid #5B6270' }
        : line.rule === 'taille' ? { 'font-size': value } : null;
  if (!sample || /[;{}<>]/.test(value)) return '';
  return `<span class="sample${line.rule === 'taille' ? ' text' : ''}" style="${escape(styleOf(sample))}">${line.rule === 'taille' ? 'Aa' : ''}</span>`;
}

function specimensView(specimens, [before, after] = ['Aujourd’hui à l’écran', 'Selon la fiche']) {
  if (!specimens) return '';
  const drawn = (css, caption) => `<figure><div class="specimen" style="${escape(styleOf(css))}">${escape(specimens.text)}</div><figcaption>${escape(caption)}</figcaption></figure>`;
  return `<div class="specimens">${specimens.ecran ? drawn(specimens.ecran, before) : ''}${drawn(specimens.fiche, after)}</div>`;
}

// What a card shows above its lines.
function picturesOf(card) {
  switch (card.kind) {
    case 'desaccord': case 'sans-fiche':
      return `<div class="pictures">${imageView(card.image, { width: 340, height: 200 })}${specimensView(card.specimens)}</div>`;
    case 'mesure': {
      const [line] = card.lines;
      const drawn = line.specimens ? specimensView({ text: line.specimens.text, ecran: line.specimens.sans, fiche: line.specimens.avec }, ['Aujourd’hui', 'Avec la mesure']) : '';
      return `${drawn}<pre>${escape(line.removed.join('\n'))}</pre>`;
    }
    case 'bord': return `<div class="borders">${card.lines[0].values.map(({ value, where }) => `<figure><div class="field" style="border-color: ${escape(value)}">Adresse e-mail</div>
      <figcaption><code>${escape(value)}</code> : ${escape(where.join(' ; '))}</figcaption></figure>`).join('')}</div>`;
    default: return '';
  }
}

// A phone state, small; it opens the whole screenshot.
function thumbnailOf(line) {
  const { image } = line;
  if (!image || image.missing) return `<p class="missing">Capture absente</p>`;
  const path = imagePath(image.capture);
  return `<a class="thumbnail" href="${path}" target="_blank" title="Ouvrir la capture entière"><img src="${path}" alt="${escape(line.title)}" loading="lazy"></a>`;
}

function lineView(line, card, part, number) {
  const choices = line.choices ?? verdicts[line.kind] ?? [];
  const name = `verdict-${number}`;
  const detail = line.kind === 'sans-fiche'
    ? `<input type="text" name="detail" list="fiches" autocomplete="off" placeholder="Fiche" aria-label="Fiche à rattacher ou à créer : ${escape(line.title)}">` : '';
  return `<div class="line${line.kind === 'telephone' ? ' phone' : ''}" data-id="${escape(line.id)}" data-part="${escape(part.title)}" data-title="${escape(line.title)}">
      ${line.kind === 'telephone' ? thumbnailOf(line) : ''}
      <p class="what">${sampleOf(line)}${escape(summaryOf(line))}</p>
      <div class="choices" role="radiogroup" aria-label="Verdict : ${escape(line.title)}">${choices.map(([key, text]) =>
    `<label title="${escape(text)}"><input type="radio" name="${name}" value="${escape(key)}"> ${escape(shortOf(line.kind, key, text))}</label>`).join('')}</div>
      ${detail}
      <p class="reco" hidden></p>
      <a class="more" href="index.html#ligne-${number}">Détails</a>
      <textarea name="note" hidden></textarea>
    </div>`;
}

function cardView(card, part, numbers) {
  const choices = card.lines[0].choices ?? verdicts[card.kind] ?? [];
  const all = card.lines.length > 1 ? `<span class="quiet">Toute la carte :</span>${choices.map(([key, text]) =>
    `<button type="button" data-all="${escape(key)}">${escape(shortOf(card.kind, key, text))}</button>`).join('')}` : '';
  return `<article class="card${card.kind === 'telephone' ? ' wide' : ''}" data-card>
    <header><h3>${escape(card.title)}</h3><span class="count">${plural(card.lines.length, 'ligne')}</span></header>
    ${picturesOf(card)}
    <div class="lines">${card.lines.map((line) => lineView(line, card, part, numbers.get(line.id))).join('')}</div>
    <div class="card-actions"><button type="button" class="agree" hidden>D’accord</button>${all}</div>
    <label class="card-note">Note <textarea rows="1"></textarea></label>
  </article>`;
}

const compactStyle = `
main { max-width: 1440px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(400px, 1fr)); gap: 12px; align-items: start; }
.card { background: white; border: 1px solid var(--filet); border-radius: 12px; padding: 12px 14px; display: grid; gap: 8px; }
.card.wide { grid-column: 1 / -1; }
.card[data-decided] { border-color: #8FB59A; }
body.hide-decided .card[data-decided] { display: none; }
.card > header { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; }
.card .pictures { gap: 12px; }
.card .specimens { padding: 10px; gap: 12px; flex-wrap: wrap; }
.card .specimen { max-width: 300px; }
.card pre { margin: 0; font-size: 12px; }
.lines { display: grid; gap: 6px; }
.card.wide .lines { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
.card .line, body.hide-decided .card .line[data-decided] { display: grid; gap: 2px; margin: 0; padding: 6px 0 0; background: none; border: 0; border-top: 1px solid var(--filet); border-radius: 0; }
.card .line.phone { border-top: 0; padding: 0; align-content: start; }
.card .line[data-decided] .what { color: var(--gris); }
.what { margin: 0; font-size: 13px; display: flex; gap: 6px; align-items: center; overflow-wrap: anywhere; }
.choices { display: flex; flex-wrap: wrap; gap: 2px 12px; font-size: 13px; }
.choices label { display: inline-flex; gap: 4px; align-items: center; cursor: pointer; }
.line input[name="detail"] { font: inherit; font-size: 13px; padding: 2px 6px; border: 1px solid #757D89; border-radius: 6px; max-width: 220px; }
.reco { margin: 0; font-size: 12px; color: var(--nuit); }
.more { font-size: 12px; color: var(--gris); justify-self: start; }
.thumbnail { display: block; height: 420px; overflow: hidden; border: 1px solid var(--filet); border-radius: 6px; }
.thumbnail img { display: block; width: 100%; }
.sample { display: inline-block; flex: none; width: 22px; height: 22px; border-radius: 4px; border: 1px solid var(--filet); }
.sample.text { width: auto; height: auto; border: 0; line-height: 1; }
.card-actions { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; font-size: 13px; }
.card-actions button { font: inherit; padding: 4px 10px; border-radius: 8px; border: 1px solid var(--gris); background: white; cursor: pointer; }
.card-actions .agree { background: var(--nuit); border-color: var(--nuit); color: white; }
.card-note { display: grid; gap: 2px; font-size: 12px; color: var(--gris); }
.card-note textarea { font: inherit; font-size: 13px; color: var(--texte); padding: 4px 8px; border: 1px solid #757D89; border-radius: 6px; }
`;

// What the compact page adds to the script of the detailed one: the recommendations, « D'accord », the
// verdict of a whole card, its note, and whether every line of a card is decided.
const compactScript = `
(() => {
  const { choose } = window.gaiaVerdicts;
  const recommended = window.gaiaRecommandations ?? {};
  const linesOf = (card) => [...card.querySelectorAll('.line[data-id]')];
  const decided = (card) => card.toggleAttribute('data-decided', linesOf(card).every((line) => line.hasAttribute('data-decided')));
  for (const card of document.querySelectorAll('[data-card]')) {
    const agree = card.querySelector('.agree');
    for (const line of linesOf(card)) {
      const given = recommended[line.dataset.id];
      if (!given?.verdict) continue;
      const text = line.querySelector('input[type="radio"][value="' + CSS.escape(given.verdict) + '"]')?.parentElement.textContent.trim() ?? given.verdict;
      const reco = line.querySelector('.reco');
      reco.textContent = 'Recommandé : ' + text + (given.detail ? ' (' + given.detail + ')' : '') + (given.raison ? ' — ' + given.raison : '');
      reco.hidden = false;
      agree.hidden = false;
    }
    agree.addEventListener('click', () => {
      for (const line of linesOf(card)) {
        const given = recommended[line.dataset.id];
        if (given?.verdict) choose(line, given.verdict, given.detail);
      }
      decided(card);
    });
    for (const button of card.querySelectorAll('[data-all]')) {
      button.addEventListener('click', () => {
        for (const line of linesOf(card)) if (line.querySelector('input[type="radio"][value="' + CSS.escape(button.dataset.all) + '"]')) choose(line, button.dataset.all);
        decided(card);
      });
    }
    const note = card.querySelector('.card-note textarea');
    note.value = linesOf(card)[0].querySelector('textarea[name="note"]').value;
    note.addEventListener('input', () => {
      for (const line of linesOf(card)) {
        const own = line.querySelector('textarea[name="note"]');
        own.value = note.value;
        own.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    card.addEventListener('change', () => decided(card));
    decided(card);
  }
})();
`;

// The compact page, as one HTML text: the same lines as the detailed page but those given for information.
export function compactPage(model, { fonts = [], fiches = [] } = {}) {
  const numbers = lineNumbers(model);
  const sections = model.parts.map((part) => `<section class="part" id="${escape(part.id)}">
    <h2>${escape(part.title)}</h2>
    ${part.lines.length ? `<div class="cards">${cardsOf(part).map((card) => cardView(card, part, numbers)).join('\n')}</div>` : '<p>Aucune ligne.</p>'}
  </section>`).join('\n');
  const { generated } = model;
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vérification de DESIGN.md (compacte)</title>
<style>${facesOf(fonts)}${style}${compactStyle}</style>
</head>
<body>
<main>
<h1>Vérification de DESIGN.md, version compacte</h1>
<p class="quiet">Mêmes lignes et mêmes verdicts que la page détaillée (<code>index.html</code>, à côté), produite le ${escape(generated.date)} sur le commit <code>${escape(generated.commit)}</code>. « Détails » ouvre une ligne sur la page détaillée. « D’accord » donne à chaque ligne de la carte sa recommandation.</p>
<p class="rule"><strong>Règle de décision.</strong> ${escape(model.rule)}</p>
${toolbar('Masquer les cartes tranchées')}
<nav><ul>${model.parts.map((part) => `<li><a href="#${escape(part.id)}">${escape(part.title)}</a> : <span data-part-count="${escape(part.title)}"></span> tranchées</li>`).join('')}</ul></nav>
${sections}
<datalist id="fiches">${fiches.map((name) => `<option value="${escape(name)}">`).join('')}</datalist>
</main>
<script src="${recommendationsFile}"></script>
<script>${script(storageKey, generated)}${compactScript}</script>
</body>
</html>
`;
}
