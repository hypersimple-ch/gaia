---
name: stop-dev
description: Stop this worktree’s Gaia development services so start-dev can run again.
disable-model-invocation: true
---

Run from the current worktree root. Stop the development processes, not the tenant infrastructure.

1. **Identify the owners.** Resolve the root with `git rev-parse --show-toplevel`. Inspect `o2ctl services list`, process arguments and ancestry (`ps`), working directories (`/proc/<pid>/cwd`) and listeners (`ss -ltnp`). Include manually launched instances and alternate ports. Match the actual Node processes launched by this checkout: the frontend supervisor runs `infra/provision-local.mjs dev-web` without a slug; the development console runs `apps/provider/server.mjs` with `NODE_ENV=development`. Resolve relative script arguments against the process cwd. Record their PIDs, children, host listeners and any active tenant workers. A service name, port, tenant URL or shared `.env` path alone does not prove ownership. Leave ambiguous and foreign processes alone.
2. **Stop gracefully.** Recheck each PID’s identity immediately before signalling it. Send `SIGTERM` to the frontend supervisor itself, whether managed or manual. Wait for it and its workers to finish: they stop standalone Next.js and restore each active tenant’s original web image. Then terminate the verified console server with `SIGTERM`. Let their pnpm wrappers and supervised services exit. If only a standalone Next.js dev process remains, stop its launcher only after verifying the checkout’s `apps/web` cwd and Next dev command. Do not kill by port, use broad process-group signals, delete locks, or stop tenant containers. If cleanup stalls, report the remaining process and error instead of forcing termination.
3. **Verify stopped.** Repeat discovery. The identified development processes and their host listeners must be gone; an active tenant gateway may still serve HTTPS from its restored web container. Check restoration for any tenant worker recorded in step 1. Report stopped, already stopped, or what remains. Leave the checkout stopped until `/skill:start-dev` is invoked.
