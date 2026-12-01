---
name: start-dev
description: Start and verify Gaia’s unified local development stack.
disable-model-invocation: true
---

Run from the **current worktree root**. Leave one supervised `pnpm dev` running for the provider console and tenant runtimes.

1. **Initialize this checkout.** Install missing dependencies with `pnpm install --frozen-lockfile`, then run `pnpm local:init`. Keep any existing `.env` untouched; linked worktrees ignore it and use their own private profile. Never copy another checkout’s `.env` or replace its inventory key.

2. **Start one supervisor.** Run `GAIA_DEV_VIEW=plain pnpm dev` for a managed background service. On exit `75`, reuse a session only if the launcher identified its owner for this checkout. If it reports a competing launch or an unverifiable owner, report that diagnostic and leave the processes alone. Use `pnpm dev --restart` only when replacement is explicitly requested.

3. **Verify what is running.** Request the provider login page. For each tenant reported ready, verify `/connexion` and `/api/branding` at its HTTPS origin with its local CA. With no active tenant, report the console URL for provisioning the first one. Report links and any failures separately; never print secrets.
