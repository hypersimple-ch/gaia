## Engineering rules

- **UI components.** Reuse or extend `@gaia/ui` first. Put new presentation components in `packages/ui` by default, even for a first use. Keep page composition, data fetching and business rules in the app; a component stays local only when its behavior is specific to that page.
- **Info & explanatory text.** In the provider console (`apps/provider`), keep visible text to the strict minimum: explanatory or contextual paragraphs go behind `GaiaInfoButton` from `@gaia/ui` (icon button revealing the text in a floating overlay on hover, focus, or click/tap); real states, empty states, validation messages and short field hints stay visible. In the application (`apps/web`), decide case by case: its explanatory sentences stay visible.
- **DESIGN.md.** Change `DESIGN.md` only when a human asks for it. Never add an exception to it on your own, even to make a design check pass. List every `DESIGN.md` change in the pull request description.
- **Screens.** Whoever changes a screen updates, in the same pull request, the code, its component entries in `DESIGN.md` and the screen list of the rendered design check (`scripts/check-design/screens.mjs`, `console-screens.mjs`). The "Interface" section of a ticket repeats this rule.
- **Interface tickets.** A ticket that touches the interface has an "Interface" section (screen sheet: states, exact texts, keyboard, focus, 390 px). Read it before coding; if it is missing, say so before starting.
- **Design ratchet.** CI refuses a pull request that adds a design finding: any finding of `pnpm check:design`, which runs with `--strict` since it has no known findings left; for the rendered check, one `main` does not know (`pnpm check:design:ratchet`). `design-ecarts-connus.json` only ever gets shorter: whoever fixes a finding removes its entry in the same pull request (`--prune`); never add an entry, fix the finding instead. One exception: a new screen or a new state shows existing components with the findings `main` already knows on another screen. Add those inherited findings with `--inherit`, never by hand, and list them in the pull request description.
- **Fast local design check.** During local iteration, target only the touched screen(s) (`--ecran=<name>`, repeatable) or provider console (`--console`, skips Docker) with `--no-captures --json=/tmp/...`, and judge with `pnpm check:design:ratchet --screen=/tmp/... --ecran=<name>`. Independent renders already run in parallel with bounded default concurrency (`min(4, CPUs)`, overridable with `--concurrency=<n>`). Before delivery, run a single full pass (`pnpm check:design:screen --json=/tmp/...` then `pnpm check:design:ratchet --screen=/tmp/...`) without chaining `--shard=n/m` sequentially; if running shards in parallel, give each shard its own `--captures=<dir>` (or `--no-captures`).
- **Design review.** A developer whose feature is finished but whose design still needs adjusting requests the design owner as a reviewer of the pull request. No mandatory code owner on GitHub: the author of a pull request cannot approve it themselves, so the design owner's own pull requests would stay blocked.
- **Development data.** Current development data is disposable. For breaking data changes, prefer reset and reseed over legacy-data handlers. Keep fresh installs working. Decide and document a data-preservation policy before admitting any client data.

## Agent skills

### Issue tracker

Track issues and specs in GitHub Issues. Before issue operations, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five canonical triage labels. Before triaging, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout. Before exploring domain concepts or decisions, read `docs/agents/domain.md`.
