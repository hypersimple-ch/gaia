## Engineering rules

- **UI components.** Reuse or extend `@gaia/ui` first. Put new presentation components in `packages/ui` by default, even for a first use. Keep page composition, data fetching and business rules in the app; a component stays local only when its behavior is specific to that page.
- **Info & explanatory text.** In the provider console (`apps/provider`), keep visible text to the strict minimum: explanatory or contextual paragraphs go behind `GaiaInfoButton` from `@gaia/ui` (icon button revealing the text in a floating overlay on hover, focus, or click/tap); real states, empty states, validation messages and short field hints stay visible. In the application (`apps/web`), decide case by case: its explanatory sentences stay visible.
- **Development data.** Current development data is disposable. For breaking data changes, prefer reset and reseed over legacy-data handlers. Keep fresh installs working. Decide and document a data-preservation policy before admitting any client data.

## Agent skills

### Issue tracker

Track issues and specs in GitHub Issues. Before issue operations, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five canonical triage labels. Before triaging, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout. Before exploring domain concepts or decisions, read `docs/agents/domain.md`.
