---
name: stop-dev
description: Stop this worktree’s Gaia development services so start-dev can run again.
disable-model-invocation: true
---

Run from the current worktree root. Let the supervisor stop its own tenants and preserve their volumes.

1. **Identify the outer launch.** Match `infra/provision-local.mjs dev-tenant` with no argument or only `--restart` to this checkout’s real script path and cwd. Use `o2ctl services list`, `ps` and `/proc/<pid>/cwd`. A service name or port alone does not establish ownership.
2. **Stop gracefully.** Use `Ctrl-C` in the dashboard’s normal mode or send `SIGTERM` to the verified outer process. Wait for tenant restoration, pause and viewer cleanup. If cleanup fails or stalls, report what remains; do not kill containers or delete locks.
3. **Verify stopped.** Confirm the supervisor, provider listener and workers are gone and the previously serving tenant URLs refuse connections. Leave the resume record and volumes intact.
