---
name: design-ticket
description: Diagnose a Gaia design error or visual/UX improvement idea and file a GitHub ticket for @Gilbert-Collette. Use when reporting a UI/design bug or proposing a design improvement in apps/web, apps/provider, or packages/ui.
---

# Design Ticket (@Gilbert-Collette)

Turn a design error or visual/UX improvement idea into a grounded diagnosis, a concrete proposal aligned with Gaia's design system, and a GitHub ticket for the design owner (`Gilbert-Collette`). Keep this workflow read-only on application code and `DESIGN.md`: the deliverable is the ticket.

## Steps

### 1. Locate the issue or opportunity

Work from whatever the user provided (description, screenshot, URL/route, component name, or `pnpm check:design*` output).

- Read `GLOSSARY.md` and relevant `docs/adr/` entries (per `docs/agents/domain.md`) to use Gaia's domain vocabulary and respect settled decisions.
- Locate the exact UI surface:
  - App or package: `apps/web`, `apps/provider`, or `packages/ui` (`@gaia/ui`).
  - Screen/route, component(s), stylesheets/tokens, and affected states/viewports (`390 px`, `1366 px`, hover, focus, pending, empty, error, forced colors, reduced motion).
- Check `DESIGN.md` for the governing tokens, component spec, and rules (consult `.impeccable/design-full.md` when design intent or patterns help).
- Check `design-ecarts-connus.json` and open issues (`gh issue list --state open`) to see whether the finding is already known or tracked.
- If a screenshot was supplied or a local preview is reachable via Chrome DevTools MCP, inspect the rendered layout and computed styles to confirm what appears on screen.

**Done when:** you can name the screen(s), component(s)/file(s), state(s)/viewport(s), the matching `DESIGN.md` entry (or its absence), and any existing issue or known finding.

### 2. Explain what is not working

- Classify the report as either a **design error** (mismatch with `DESIGN.md`, contrast/a11y failure, broken `390 px` layout, forced-colors/focus defect, cross-screen inconsistency) or a **design improvement / idea** (matches current specs, but hurts clarity, hierarchy, ergonomics, or visual cohesion).
- Explain concretely what appears today, why it fails or falls short, and how it affects the user — referencing `DESIGN.md`, accessibility, or Gaia conventions (`@gaia/ui` reuse, `GaiaInfoButton` for explanatory text in `apps/provider`).
- If a key detail is unclear (which screen, state, or symptom bothered the user), ask one brief clarifying question before drafting the proposal.

**Done when:** the visual/UX problem is stated in observable terms grounded in the located code and `DESIGN.md`.

### 3. Propose an improvement

- Propose a concrete direction within Gaia's visual language:
  - Reuse or extend `@gaia/ui` components and `DESIGN.md` tokens first; in `apps/provider`, place explanatory copy behind `GaiaInfoButton`.
  - Specify visual and interaction details clearly (layout, hierarchy, tokens, states, `390 px` and `1366 px`, keyboard/focus, reduced motion) so Gilbert can evaluate the idea directly.
  - When there is a real design trade-off, give one recommended direction and one brief alternative.
- State the change scope explicitly:
  - Code-only fix to match `DESIGN.md`, or a design evolution requiring Gilbert's approval on `DESIGN.md`.
  - Affected screens/states and any coverage update needed in `scripts/check-design/screens.mjs` or `scripts/check-design/console-screens.mjs`.
  - Any conflict with an existing ADR in `docs/adr/`.

**Done when:** Gilbert can approve, adjust, or decline the proposal without guessing what is being suggested.

### 4. Confirm and create the GitHub ticket

- Present the diagnosis, proposed improvement, and drafted French ticket (using `GLOSSARY.md` terms) to the user for confirmation. Skip confirmation only if the user explicitly asked to publish immediately.
- Once confirmed, follow `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md`:
  1. Verify `gh repo view --json nameWithOwner` targets `hypersimple-ch/gaia`.
  2. Create the issue assigned to `Gilbert-Collette` with the `needs-triage` label and `@Gilbert-Collette` mentioned in the body:
     ```bash
     gh issue create \
       --title "<titre clair en français>" \
       --assignee Gilbert-Collette \
       --label needs-triage \
       --body "<corps>"
     ```
  3. Return the created issue number and URL to the user.

**Done when:** the issue is published in `hypersimple-ch/gaia`, assigned to `Gilbert-Collette`, mentions `@Gilbert-Collette`, has `needs-triage`, and its URL is shared with the user.

## Ticket template

Write the title and body in French using `GLOSSARY.md` vocabulary. Omit line numbers and brittle code snippets; keep file/component paths for localization.

```markdown
@Gilbert-Collette

## Localisation

- **Surface** : <`apps/web` / `apps/provider` / `@gaia/ui` — écran ou parcours>
- **État / largeur** : <ex. 390 px, 1366 px, survol, vide, erreur, couleurs forcées>
- **Code** : `<chemins de fichiers / composants>`
- **Référence `DESIGN.md`** : <fiche composant, token ou règle concernée — ou « absent de `DESIGN.md` »>
- **Suivi existant** : <écart connu dans `design-ecarts-connus.json`, ticket lié `#…`, ou « aucun »>

## Ce qui ne va pas

<**Erreur de design** ou **Idée d'amélioration**. Description concrète et observable du problème actuel et de son impact pour l'utilisateur.>

## Proposition d'amélioration

<Piste recommandée (et brève alternative si arbitrage utile), alignée sur `DESIGN.md` et `@gaia/ui`.>

- **Impact `DESIGN.md`** : <aucun (correction de code) / ajout ou modification de fiche à valider par le responsable du design>
- **Écrans / états impactés** : <liste + impact éventuel sur `scripts/check-design/screens.mjs` ou `console-screens.mjs`>

## Décision attendue

- [ ] <Arbitrage précis demandé à @Gilbert-Collette : ex. valider la piste, décider d'une évolution de `DESIGN.md`, préciser la section « Interface » avant implémentation>
```
