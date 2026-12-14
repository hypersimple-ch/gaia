// The page of verification of DESIGN.md (#247), as HTML: one file, its style sheet, its script and its fonts
// inside, and the screenshots it shows in its own folder (`images/`), so that Safari opens it from the disk
// without reading anything outside its folder. Each line of a part holds its verdict; the page keeps the
// verdicts in the browser (localStorage), and exports them: as Markdown, the work list of « Compléter
// DESIGN.md » (#249), and as JSON, which another copy of the page takes back.
import { placeOf, plural, verdicts } from './verification.mjs';

// The folder of the screenshots, next to the page.
export const imagesFolder = 'images';

export const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
// Escaped for an attribute and for url(…) alike.
export const imagePath = (capture) => `${imagesFolder}/${encodeURIComponent(capture).replace(/['()]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`;
export const styleOf = (style) => Object.entries(style).map(([property, value]) => `${property}: ${value}`).join('; ');

// A screenshot, or the part of it that shows the element of a finding, with the element outlined. It opens
// the whole screenshot.
export function imageView(image, { width = 520, height = 300, caption = 'Aujourd’hui' } = {}) {
  if (!image) return '';
  if (image.missing) return `<p class="missing">Capture absente du passage : ${escape(image.missing)}</p>`;
  const path = imagePath(image.capture);
  const place = `<figcaption>${escape(caption)} : ${escape(image.place)}</figcaption>`;
  if (!image.box) {
    const shown = Math.min(width, image.width <= 390 ? 260 : width);
    return `<figure class="capture"><a href="${path}" target="_blank"><img src="${path}" alt="${escape(image.place)}" loading="lazy" style="width: ${shown}px"></a>${place}</figure>`;
  }
  const { x, y, width: boxWidth, height: boxHeight } = image.box;
  const margin = 24;
  const [left, top] = [Math.max(0, x - margin), Math.max(0, y - margin)];
  const [cropWidth, cropHeight] = [Math.min(image.width - left, boxWidth + 2 * margin), boxHeight + 2 * margin];
  const scale = Math.min(1, width / cropWidth, height / cropHeight);
  const px = (value) => `${Math.round(value * scale * 10) / 10}px`;
  return `<figure class="capture"><a class="crop" href="${path}" target="_blank" title="Ouvrir la capture entière" style="${styleOf({
    width: px(cropWidth), height: px(cropHeight), 'background-image': `url('${path}')`, 'background-size': `${px(image.width)} auto`,
    'background-position': `-${px(left)} -${px(top)}`,
  })}"><span class="mark" style="${styleOf({ left: px(x - left), top: px(y - top), width: px(boxWidth), height: px(boxHeight) })}"></span></a>${place}</figure>`;
}

const commits = (list, empty = 'Aucun commit trouvé.') => (list.length
  ? `<ul class="commits">${list.map(({ hash, date, author, subject }) => `<li><code>${escape(hash)}</code> ${escape(date)} · ${escape(author)} · ${escape(subject)}</li>`).join('')}</ul>`
  : `<p class="quiet">${escape(empty)}</p>`);

// The findings of a line, one per entry of the list, each named by its index in what the command read.
function occurrencesView(occurrences, attribute = 'data-ecart') {
  const items = occurrences.map((finding) => {
    const where = finding.ecran ? placeOf(finding) : `${finding.file ?? 'DESIGN.md'}${finding.line ? `:${finding.line}` : ''}`;
    const what = finding.found !== undefined && finding.found !== null && finding.expected !== undefined && finding.expected !== null
      ? `${finding.property ? `${finding.property} : ` : ''}${finding.found} (attendu ${finding.expected})` : finding.message;
    const element = finding.element ? ` · ${finding.element}` : '';
    return `<li ${attribute}="${finding.index}">${escape(where)}${escape(element)} — ${escape(what)}</li>`;
  });
  return `<details class="occurrences"><summary>${plural(occurrences.length, 'écart')} en détail</summary><ul>${items.join('')}</ul></details>`;
}

// The verdict of a line: one choice among those of its kind, a detail where it needs one, and a note.
function verdictView(line, number) {
  const choices = line.choices ?? verdicts[line.kind];
  if (!choices) return '';
  const name = `verdict-${number}`;
  const detail = line.kind === 'sans-fiche'
    ? `<label class="detail">Fiche à rattacher ou à créer <input type="text" name="detail" list="fiches" autocomplete="off"></label>` : '';
  return `<fieldset class="verdict"><legend>Verdict</legend>${choices.map(([key, text]) =>
    `<label class="choice"><input type="radio" name="${name}" value="${escape(key)}"> ${escape(text)}</label>`).join('')}${detail}
    <label class="note">Note <textarea name="note" rows="2"></textarea></label>
    <button type="button" class="clear">Effacer le verdict</button></fieldset>`;
}

function disagreementBody(line) {
  const specimens = line.specimens ? `<div class="specimens">
      <figure><div class="specimen" style="${escape(styleOf(line.specimens.fiche))}">${escape(line.specimens.text)}</div><figcaption>Selon la fiche</figcaption></figure>
      ${line.specimens.ecran ? `<figure><div class="specimen" style="${escape(styleOf(line.specimens.ecran))}">${escape(line.specimens.text)}</div><figcaption>Selon l’écran</figcaption></figure>` : ''}
    </div>` : '';
  const fiche = line.fiche.length
    ? `<ul>${line.fiche.map(([property, value]) => `<li><code>${escape(property)}: ${escape(value)}</code></li>`).join('')}</ul>` : '<p class="quiet">—</p>';
  const mockup = !line.mockup ? '<p class="quiet">—</p>'
    : !line.mockup.searched.length ? '<p class="quiet">Élément sans texte : introuvable dans les maquettes.</p>'
      : line.mockup.values.some(({ values }) => values.length)
        ? `<ul>${line.mockup.values.map(({ property, values }) => `<li>${escape(property)} : ${values.length
          ? values.map(({ value, files }) => `<code>${escape(value)}</code> (${escape(files.join(', '))})`).join(' ; ') : 'pas de valeur'}</li>`).join('')}</ul>`
        : `<p class="quiet">Absent des maquettes (cherché : « ${escape(line.mockup.searched.slice(0, 4).join(' », « '))} »).</p>`;
  const screen = line.values.length
    ? `<table><thead><tr><th>Propriété</th><th>Écran</th><th>Fiche</th><th>Fois</th></tr></thead><tbody>${line.values.map(({ property, found, expected, count }) =>
      `<tr><td>${escape(property ?? '')}</td><td><code>${escape(found)}</code></td><td><code>${escape(expected)}</code></td><td>${count}</td></tr>`).join('')}</tbody></table>`
    : '<p class="quiet">—</p>';
  return `<div class="pictures">${imageView(line.image)}${specimens}</div>
    <ul class="difference">${line.difference.map((text) => `<li>${escape(text)}</li>`).join('')}</ul>
    <div class="values"><section><h4>Fiche</h4>${fiche}${line.selectors.length ? `<p class="quiet">Sélecteurs : ${line.selectors.map((selector) => `<code>${escape(selector)}</code>`).join(', ')}</p>` : ''}</section>
      <section><h4>Maquette</h4>${mockup}</section><section><h4>Écran</h4>${screen}</section></div>
    <div class="history"><section><h4>Historique de la fiche</h4>${commits(line.history.fiche)}</section><section><h4>Historique du code</h4>${commits(line.history.code)}</section></div>
    <p class="classement"><strong>Classement proposé :</strong> ${escape(line.classement)}</p>
    ${line.screens.length ? `<p class="quiet">Écrans : ${escape(line.screens.join(', '))}</p>` : ''}`;
}

function bodyOf(line) {
  switch (line.kind) {
    case 'desaccord': case 'non-affichee': case 'exception': return disagreementBody(line);
    case 'sans-fiche': return `<div class="pictures">${imageView(line.image)}</div>
      <p>Rôle : ${escape(line.role ?? '—')}. Écrans : ${escape(line.screens.join(', '))}.</p>
      <p class="quiet">Libellés : ${line.labels.map((label) => `<code>${escape(label)}</code>`).join(', ')}</p>
      <div class="history"><section><h4>Historique du code</h4>${commits(line.history.code, 'Pas de classe de l’interface pour retrouver son historique.')}</section></div>`;
    case 'code': {
      const introduced = line.history.value.at(-1);
      return `<p>${line.colour ? `<span class="swatch" style="background: ${escape(line.colour)}"></span> ` : ''}<code>${escape(line.value)}</code>, règle ${escape(line.rule)}, dans ${line.files.map((file) => `<code>${escape(file)}</code>`).join(', ')}.</p>
        <p class="quiet">${escape(line.occurrences[0].message)}</p>
        <div class="history"><section><h4>Historique de la valeur</h4>${introduced ? `<p>Introduite par :</p>${commits([introduced])}<p>Changements, du plus récent :</p>` : ''}${commits(line.history.value.slice(0, 4))}</section></div>`;
    }
    case 'mesure': return `<p><code>${escape(line.file)}</code> disait :</p><pre>${escape(line.removed.join('\n'))}</pre>
      <p>Retiré par :</p>${commits([line.commit])}`;
    case 'bord': return `<div class="borders">${line.values.map(({ value, where }) => `<figure><div class="field" style="border-color: ${escape(value)}">Adresse e-mail</div>
        <figcaption><code>${escape(value)}</code> : ${escape(where.join(' ; '))}</figcaption></figure>`).join('')}</div>
      <div class="pictures">${line.images.map((image) => imageView(image, { caption: 'Capture' })).join('')}</div>`;
    case 'telephone': return `<div class="pictures">${imageView(line.image, { caption: 'À 390 px' })}</div>`;
    case 'autre': return `<p class="quiet">${escape(line.message)}</p><p class="quiet">Écrans : ${escape(line.screens.join(', '))}</p>`;
    default: return '';
  }
}

function lineView(line, number, part) {
  const count = line.occurrences ? `<span class="count">${plural(line.occurrences.length, 'écart')}</span>` : '';
  const attribute = line.kind === 'code' ? 'data-code' : 'data-ecart';
  return `<article class="line" id="ligne-${number}" data-id="${escape(line.id)}" data-part="${escape(part.title)}" data-title="${escape(line.title)}"${verdicts[line.kind] ? '' : ' data-info'}>
    <header><h3>${escape(line.title)}</h3>${count}</header>
    ${bodyOf(line)}
    ${verdictView(line, number)}
    ${line.occurrences ? occurrencesView(line.occurrences, attribute) : ''}
  </article>`;
}

export const style = `
:root { color-scheme: light; --texte: #0F1115; --gris: #5B6270; --filet: #D9DEE5; --fond: #F7F8FA; --nuit: #263E6C; }
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 -apple-system, system-ui, sans-serif; color: var(--texte); background: var(--fond); }
main { max-width: 1180px; margin: 0 auto; padding: 24px 24px 96px; }
h1 { font-size: 26px; margin: 0 0 4px; }
h2 { font-size: 21px; margin: 48px 0 4px; }
h3 { font-size: 16px; margin: 0; }
h4 { font-size: 13px; margin: 0 0 4px; color: var(--gris); text-transform: uppercase; letter-spacing: .04em; }
code, pre { font: 13px/1.4 ui-monospace, Menlo, monospace; }
pre { white-space: pre-wrap; background: white; border: 1px solid var(--filet); padding: 8px 12px; border-radius: 8px; }
.quiet { color: var(--gris); }
.rule { background: white; border: 2px solid var(--nuit); border-radius: 12px; padding: 12px 16px; margin: 16px 0; }
.toolbar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; background: var(--fond); padding: 12px 0; border-bottom: 1px solid var(--filet); }
.toolbar button { font: inherit; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--gris); background: white; cursor: pointer; }
.toolbar .status { color: #B9453B; }
nav ul { padding-left: 20px; }
.line { background: white; border: 1px solid var(--filet); border-radius: 12px; padding: 16px; margin: 12px 0; }
.line[data-decided] { border-color: #8FB59A; }
body.hide-decided .line[data-decided], body.hide-decided .line[data-info] { display: none; }
.line > header { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
.count { color: var(--gris); font-size: 13px; white-space: nowrap; }
.pictures { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
figure { margin: 0; }
figcaption { font-size: 12px; color: var(--gris); margin-top: 4px; max-width: 520px; }
.crop { display: block; position: relative; background-repeat: no-repeat; border: 1px solid var(--filet); border-radius: 6px; }
.mark { position: absolute; outline: 2px solid #D4574E; outline-offset: 1px; border-radius: 2px; }
.capture img { display: block; border: 1px solid var(--filet); border-radius: 6px; }
.specimens { display: flex; gap: 16px; align-items: flex-end; padding: 16px; background: var(--fond); border-radius: 8px; }
.specimen { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; border: 1px dashed #C4CAD3; overflow: hidden; white-space: nowrap; max-width: 420px; }
.values, .history { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin: 12px 0; }
.values ul, .history ul { margin: 0; padding-left: 18px; }
table { border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 2px 8px 2px 0; vertical-align: top; }
.classement { margin: 8px 0; }
.swatch { display: inline-block; width: 18px; height: 18px; border-radius: 4px; vertical-align: -4px; border: 1px solid var(--filet); }
.borders { display: flex; gap: 24px; flex-wrap: wrap; margin-bottom: 12px; }
.field { width: 260px; height: 40px; border: 1px solid; border-radius: 10px; padding: 0 12px; display: flex; align-items: center; color: var(--gris); background: white; }
.verdict { border: 1px solid var(--filet); border-radius: 8px; margin: 12px 0 0; padding: 8px 12px 12px; display: grid; gap: 4px; }
.verdict legend { font-weight: 600; padding: 0 4px; }
.verdict .note, .verdict .detail { display: grid; gap: 2px; margin-top: 6px; font-size: 13px; color: var(--gris); }
.verdict textarea, .verdict input[type="text"] { font: inherit; color: var(--texte); padding: 6px 8px; border: 1px solid #757D89; border-radius: 6px; }
.verdict .clear { justify-self: start; font: inherit; font-size: 13px; background: none; border: 0; padding: 4px 0; text-decoration: underline; cursor: pointer; color: var(--gris); }
.occurrences { margin-top: 8px; font-size: 13px; }
.occurrences ul { max-height: 320px; overflow: auto; margin: 4px 0 0; }
.missing { color: #B9453B; }
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; } }
`;

// A value written into the script as JSON: no « </script> » in a text can close it.
export const inScript = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

// The script of the page: it keeps each verdict as it is given, puts the kept ones back on opening, counts the
// lines decided, and exports or takes back the verdicts. `storage` is the key the verdicts are kept under.
export const script = (storage, generated) => `
(() => {
  const key = ${inScript(storage)};
  const generated = ${inScript(generated)};
  const lines = [...document.querySelectorAll('.line[data-id]:not([data-info])')];
  const byId = new Map(lines.map((line) => [line.dataset.id, line]));
  const status = document.querySelector('.status');
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem(key) || '{}') || {}; }
  catch { status.textContent = 'Les verdicts gardés n’ont pas pu être relus.'; }

  const read = (line) => ({
    verdict: line.querySelector('input[type="radio"]:checked')?.value ?? '',
    detail: line.querySelector('input[name="detail"]')?.value.trim() ?? '',
    note: line.querySelector('textarea[name="note"]').value.trim(),
  });
  const show = (line, given = {}) => {
    for (const radio of line.querySelectorAll('input[type="radio"]')) radio.checked = radio.value === given.verdict;
    const detail = line.querySelector('input[name="detail"]');
    if (detail) detail.value = given.detail ?? '';
    line.querySelector('textarea[name="note"]').value = given.note ?? '';
    line.toggleAttribute('data-decided', Boolean(given.verdict));
  };
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(kept)); status.textContent = ''; }
    catch { status.textContent = 'Ce navigateur ne garde pas les verdicts : exportez-les avant de fermer la page.'; }
  };
  const count = () => {
    for (const part of document.querySelectorAll('[data-part-count]')) {
      const own = lines.filter((line) => line.dataset.part === part.dataset.partCount);
      part.textContent = own.filter((line) => line.hasAttribute('data-decided')).length + ' / ' + own.length;
    }
    const decided = lines.filter((line) => line.hasAttribute('data-decided')).length;
    document.querySelector('.decided').textContent = decided + (decided > 1 ? ' lignes tranchées' : ' ligne tranchée') + ' sur ' + lines.length;
  };
  const changed = (line) => {
    const given = read(line);
    if (given.verdict || given.detail || given.note) kept[line.dataset.id] = given; else delete kept[line.dataset.id];
    line.toggleAttribute('data-decided', Boolean(given.verdict));
    save();
    count();
  };
  for (const line of lines) {
    show(line, kept[line.dataset.id]);
    line.addEventListener('change', () => changed(line));
    line.addEventListener('input', () => changed(line));
    line.querySelector('.clear')?.addEventListener('click', () => { show(line); changed(line); });
  }
  count();

  // A verdict in full: a compact line writes it in its label's title.
  const label = (line, verdict) => {
    const holder = line.querySelector('input[type="radio"][value="' + CSS.escape(verdict) + '"]')?.closest('label');
    return holder ? holder.title || holder.textContent.trim() : verdict;
  };
  const entries = () => lines.filter((line) => kept[line.dataset.id]).map((line) => ({
    id: line.dataset.id, partie: line.dataset.part, ligne: line.dataset.title, ...kept[line.dataset.id],
    choix: kept[line.dataset.id].verdict ? label(line, kept[line.dataset.id].verdict) : '',
  }));
  const download = (name, text, type) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const day = new Date().toISOString().slice(0, 10);
  document.querySelector('.export-json').addEventListener('click', () => download('verdicts-design-' + day + '.json',
    JSON.stringify({ page: generated, verdicts: entries() }, null, 2) + '\\n', 'application/json'));
  document.querySelector('.export-markdown').addEventListener('click', () => {
    const given = entries();
    const parts = [...new Set(lines.map((line) => line.dataset.part))];
    const text = ['# Liste de travail : compléter DESIGN.md', '',
      'Verdicts de la page de vérification de DESIGN.md (commit ' + generated.commit + ', page produite le ' + generated.date + ').', '',
      ...parts.flatMap((part) => {
        const own = given.filter((entry) => entry.partie === part && entry.verdict);
        const open = lines.filter((line) => line.dataset.part === part && !line.hasAttribute('data-decided')).length;
        return ['## ' + part, '', ...own.map((entry) => '- [ ] **' + entry.ligne + '** : ' + entry.choix
          + (entry.detail ? ' (' + entry.detail + ')' : '') + (entry.note ? '. Note : ' + entry.note : '')),
          ...(open ? ['', '_' + open + ' ligne(s) sans verdict._'] : []), ''];
      })].join('\\n');
    download('liste-de-travail-design-' + day + '.md', text, 'text/markdown');
  });
  document.querySelector('.import').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    try {
      const { verdicts } = JSON.parse(await file.text());
      let taken = 0;
      for (const { id, verdict = '', detail = '', note = '' } of verdicts) {
        const line = byId.get(id);
        if (!line) continue;
        kept[id] = { verdict, detail, note };
        show(line, kept[id]);
        taken += 1;
      }
      save();
      count();
      status.textContent = taken + ' verdict(s) repris de ' + file.name + '.';
    } catch (error) {
      status.textContent = file.name + ' ne se lit pas comme un export de cette page (' + error.message + ').';
    }
    event.target.value = '';
  });
  document.querySelector('.take-back').addEventListener('click', () => document.querySelector('.import').click());
  document.querySelector('.hide').addEventListener('change', (event) => document.body.classList.toggle('hide-decided', event.target.checked));
  // For the compact page: give a line a verdict, as a click on it would.
  window.gaiaVerdicts = { lines, choose: (line, verdict, detail) => {
    const given = { ...read(line), verdict };
    if (detail !== undefined) given.detail = detail;
    show(line, given);
    changed(line);
  } };
})();
`;

// The key the verdicts are kept under in the browser: the same for every page produced, so that a page
// produced again from a new run finds the verdicts given on the last one, line by line.
export const storageKey = 'gaia-verification-design';

// The number of each line on the detailed page, by its id: its anchor is #ligne-<number>.
export function lineNumbers(model) {
  let number = 0;
  return new Map([...model.parts, model.others].flatMap(({ lines }) => lines.map(({ id }) => [id, ++number])));
}

// The faces the specimens use, each { family, weight, style, data } with the WOFF2 file in base64, as CSS.
export const facesOf = (fonts) => fonts.map(({ family, weight, style: fontStyle = 'normal', data }) =>
  `@font-face { font-family: ${JSON.stringify(family)}; font-weight: ${weight}; font-style: ${fontStyle}; src: url(data:font/woff2;base64,${data}) format("woff2"); }`).join('\n');

// The bar that stays at the top of a page: the count of lines decided, the exports, and a filter.
export const toolbar = (hide = 'Masquer les lignes tranchées') => `<div class="toolbar">
  <strong class="decided"></strong>
  <button type="button" class="export-markdown">Exporter la liste de travail (Markdown)</button>
  <button type="button" class="export-json">Enregistrer les verdicts (JSON)</button>
  <button type="button" class="take-back">Reprendre des verdicts (JSON)</button><input type="file" class="import" accept="application/json,.json" hidden>
  <label><input type="checkbox" class="hide"> ${escape(hide)}</label>
  <span class="status" role="status"></span>
</div>`;

// The page, as one HTML text. `fonts` are the faces the specimens use (see facesOf).
export function verificationPage(model, { fonts = [], fiches = [] } = {}) {
  const parts = [...model.parts, model.others];
  const numbers = lineNumbers(model);
  const sections = parts.map((part) => `<section class="part" id="${escape(part.id)}">
    <h2>${escape(part.title)}</h2><p class="quiet">${escape(part.intro)}</p>
    ${part.lines.length ? part.lines.map((line) => lineView(line, numbers.get(line.id), part)).join('\n') : '<p>Aucune ligne.</p>'}
  </section>`).join('\n');
  const { generated, leftOut, counts } = model;
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vérification de DESIGN.md</title>
<style>${facesOf(fonts)}${style}</style>
</head>
<body>
<main>
<h1>Vérification de DESIGN.md</h1>
<p class="quiet">Produite le ${escape(generated.date)}, sur le commit <code>${escape(generated.commit)}</code>, à partir du passage du robot lu dans <code>${escape(generated.run)}</code> (${plural(counts.screen, 'écart')} à l’écran, ${plural(counts.code, 'écart')} de <code>pnpm check:design</code>), des maquettes livrées et de l’historique Git. Version compacte : <code>compact.html</code>, à côté.</p>
<p class="rule"><strong>Règle de décision.</strong> ${escape(model.rule)}</p>
<p class="quiet">Hors de cette page (console fournisseur, #226) : ${plural(leftOut.screen, 'écart')} sur ses écrans, ${plural(leftOut.code, 'écart')} dans son code.</p>
${toolbar()}
<nav><ul>${parts.map((part) => `<li><a href="#${escape(part.id)}">${escape(part.title)}</a> : ${verdicts[part.lines[0]?.kind]
  ? `<span data-part-count="${escape(part.title)}"></span> tranchées` : plural(part.lines.length, 'ligne')}</li>`).join('')}</ul></nav>
${sections}
<datalist id="fiches">${fiches.map((name) => `<option value="${escape(name)}">`).join('')}</datalist>
</main>
<script>${script(storageKey, generated)}</script>
</body>
</html>
`;
}
