import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownToPlainText } from '../src/markdown-plain-text.ts';

test('returns empty string for empty or whitespace-only input', () => {
  assert.equal(markdownToPlainText(''), '');
  assert.equal(markdownToPlainText('   \n\n  '), '');
});

test('strips inline emphasis, strong, nested bold/italic, and strikethrough markers', () => {
  const input = 'Texte **gras**, *italique*, ***les deux***, **gras *imbriqué*** et ~~barré~~.';
  assert.equal(
    markdownToPlainText(input),
    'Texte gras, italique, les deux, gras imbriqué et barré.',
  );
});

test('strips headings, blockquotes, and thematic breaks while preserving paragraph breaks', () => {
  const input = [
    '# Titre principal',
    '',
    'Premier paragraphe.',
    '',
    '## Sous-titre',
    '',
    '> Citation simple',
    '>',
    '> > Citation imbriquée',
    '',
    '---',
    '',
    'Ligne 1\\',
    'Ligne 2',
  ].join('\n');

  assert.equal(
    markdownToPlainText(input),
    [
      'Titre principal',
      'Premier paragraphe.',
      'Sous-titre',
      'Citation simple',
      'Citation imbriquée',
      'Ligne 1\nLigne 2',
    ].join('\n\n'),
  );
});

test('extracts link labels, image alt text, inline code, and fenced code block content without markers', () => {
  const input = [
    'Voir [la documentation](https://example.test/docs "Docs"), [référence][r] et [action](javascript:alert(1)).',
    '',
    'Lien nu https://example.test et image ![Schéma architecture](https://example.test/a.png).',
    '',
    'Commande `pnpm typecheck` puis bloc :',
    '',
    '```ts',
    'export function salut(nom: string) {',
    '  return `Bonjour ${nom}`;',
    '}',
    '```',
    '',
    '[r]: https://example.test/ref',
  ].join('\n');

  assert.equal(
    markdownToPlainText(input),
    [
      'Voir la documentation, référence et action.',
      'Lien nu https://example.test et image Schéma architecture.',
      'Commande pnpm typecheck puis bloc :',
      'export function salut(nom: string) {\n  return `Bonjour ${nom}`;\n}',
    ].join('\n\n'),
  );
});

test('formats unordered, ordered, nested, and task lists cleanly', () => {
  const input = [
    '- Premier **point**',
    '  - Sous-point A',
    '  - Sous-point B',
    '- Deuxième point',
    '',
    '3. Étape trois',
    '4. Étape quatre',
    '   1. Sous-étape',
    '',
    '- [x] Tâche terminée',
    '- [ ] Tâche restante',
  ].join('\n');

  assert.equal(
    markdownToPlainText(input),
    [
      '• Premier point\n  • Sous-point A\n  • Sous-point B\n• Deuxième point',
      '3. Étape trois\n4. Étape quatre\n  1. Sous-étape',
      '[x] Tâche terminée\n[ ] Tâche restante',
    ].join('\n\n'),
  );
});

test('formats GFM tables without Markdown delimiter rows and handles footnotes', () => {
  const input = [
    '| Modèle | Latence | Prix |',
    '| :--- | ---: | :---: |',
    '| **Rapide** | `120 ms` | Inclus[^1] |',
    '| Raisonnement | 850 ms | Inclus |',
    '',
    '[^1]: Selon enveloppe mensuelle.',
  ].join('\n');

  assert.equal(
    markdownToPlainText(input),
    [
      'Modèle | Latence | Prix\nRapide | 120 ms | Inclus[1]\nRaisonnement | 850 ms | Inclus',
      '[1] Selon enveloppe mensuelle.',
    ].join('\n\n'),
  );
});

test('strips raw HTML nodes while keeping literal HTML inside code', () => {
  const input = [
    'Texte <strong>important</strong> <img src="x" onerror="alert(1)"> suite.',
    '',
    '<script>alert(1)</script>',
    '',
    'Code en ligne `<div class="demo">` et bloc :',
    '',
    '```html',
    '<button>Action</button>',
    '```',
  ].join('\n');

  const result = markdownToPlainText(input);
  assert.equal(
    result,
    [
      'Texte important  suite.',
      'Code en ligne <div class="demo"> et bloc :',
      '<button>Action</button>',
    ].join('\n\n'),
  );
  assert.doesNotMatch(result, /Copier le code|Copié/);
});

test('neutralizes br tags into line breaks or spaces in table cells', () => {
  const input = [
    'Ligne A<br>Ligne B',
    '',
    '| Colonne | Détail |',
    '| --- | --- |',
    '| Un | Ligne 1<br/>Ligne 2 |',
  ].join('\n');

  assert.equal(
    markdownToPlainText(input),
    'Ligne A\nLigne B\n\nColonne | Détail\nUn | Ligne 1 Ligne 2',
  );
});
