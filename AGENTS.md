## Engineering rules

- **Maintainability.** Keep module boundaries clear. Reuse components for shared behavior; keep one-off implementations simple.
- **Development data.** Current development data is disposable. For breaking data changes, prefer reset and reseed over legacy-data handlers. Keep fresh installs working. Decide and document a data-preservation policy before admitting any client data.

## Agent skills

### Issue tracker

Track issues and specs in GitHub Issues. Before issue operations, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five canonical triage labels. Before triaging, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout. Before exploring domain concepts or decisions, read `docs/agents/domain.md`.
