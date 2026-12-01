---
name: stop-dev
description: Stop this worktree’s Gaia development services so start-dev can run again.
disable-model-invocation: true
---

Run from the current worktree root. Stop the development processes, not the tenant infrastructure.

1. **Identify the outer launch.** Match `infra/provision-local.mjs dev-tenant` without a slug or `--dashboard-runtime` to this checkout’s absolute script path and cwd. Use `o2ctl services list`, `ps`, `/proc/<pid>/cwd` and `ss -ltnp` to verify ancestry and listeners. A copied `.env`, service name or port alone does not establish ownership.
2. **Stop gracefully.** Use `Ctrl-C` in the dashboard’s normal mode or send `SIGTERM` to the verified outer process. Wait for it to finish restoring its owned tenants and closing its viewer. Do not kill containers, delete locks, or stop unrelated processes or Zellij sessions. If cleanup stalls, report what remains.
3. **Verify stopped.** Confirm the supervisor, provider listener and its workers are gone. An active tenant should still answer HTTPS on the paired non-watching backend/web images. Leave it running.
