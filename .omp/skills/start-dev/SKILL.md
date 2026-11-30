---
name: start-dev
description: Start the Gaia console and web frontend for local inspection.
disable-model-invocation: true
---

Run this workflow now from the **current worktree root**. Start the console and frontend as separate supervised, long-lived services; leave them running after replying.

1. **Prepare `.env`.** Keep an existing file untouched. If missing, find the worktree checked out on `main` via Git and copy its `.env` without printing it or overwriting a file created concurrently. Run in Bash:

   ```bash
   if [[ ! -e .env && ! -L .env ]]; then
     main=
     worktree=
     while IFS= read -r -d '' field; do
       case "$field" in
         'worktree '*) worktree=${field#worktree } ;;
         'branch refs/heads/main') main=$worktree; break ;;
       esac
     done < <(git worktree list --porcelain -z)
     if [[ -n $main && -f $main/.env ]]; then
       (umask 077; cp -n -- "$main/.env" .env)
     fi
   fi
   ```

   If there is no source `.env`, use the local setup in [README.md](../../../README.md). If the copy fails, report the error; don't generate replacement credentials. Install dependencies with `pnpm install --frozen-lockfile` if missing. Copied absolute paths still point at the same state; respect existing locks and tenant dev workers.

2. **Start both services from this worktree.** Check listener and process ownership before starting; reuse healthy instances from this worktree only. A running instance from another checkout does not show this worktree's changes.
   - **Console:** Start `pnpm console` directly, no build. Restart this console after `.env`, custom Node server, or runtime initialization changes; page, component, and style edits reload live.
   - **Frontend:** Start `pnpm dev` unless this worktree's dev supervisor is already running. Use the `Rechargement à chaud` tenant HTTPS URLs it reports, or the standalone Next.js URL it reports when there is no active tenant. Standalone pages require `BACKEND_URL`. If unset, use a single reachable local development tenant from the configured local state: verify `GET /api/branding` with its CA first, then pass its origin as `BACKEND_URL` and its CA path as `NODE_EXTRA_CA_CERTS` to the frontend command. If no backend is available or the choice is ambiguous, report the missing configuration instead of claiming the frontend works.
   - **Conflicts:** Report foreign port owners and leave them running. For a loopback console port conflict, choose a free port and override `PORT` and the matching loopback `GAIA_PROVIDER_ORIGIN` for the command only. For a standalone Next.js port conflict, set `PORT` to a free port for `pnpm dev`. Keep tenant HTTPS origins unchanged; never take over another worker's tenant. A conflict in one service does not skip startup of the other.

3. **Verify both.** Make an HTTP(S) GET to the console and each reported frontend URL; follow redirects and check the resulting status. Report the working links, or the failed service and its startup error. Keep healthy services running.
