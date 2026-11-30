---
name: start-dev
description: Start the Gaia console and web frontend for local inspection.
disable-model-invocation: true
---

Run from the repository root. Use separate long-lived services for the console and frontend so both remain available after replying.

1. Check for existing Gaia processes from this checkout. Reuse healthy instances; if another checkout or application owns a required port, report the conflict rather than stopping it.
2. For a fresh console start, run `pnpm console` directly, without a build. Next.js applies page, component, and style edits live. Restart the same console after changes to `.env`, the custom Node server, or runtime initialization. If `.env` is missing, use the setup instructions in `README.md`.
3. Launch `pnpm dev` unless this checkout already has its dev supervisor running. Use the active tenant HTTPS URLs it reports, or the standalone Next.js URL when no tenant is active.
4. Request the console and frontend URLs. Report the working links, or identify the failed service and its startup error. Leave healthy services running.
