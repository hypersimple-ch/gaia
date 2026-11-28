#!/usr/bin/env bash
# Local only: temporary supplier inventory, CA, two isolated Compose projects and headless Chrome.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
NEXT_TELEMETRY_DISABLED=1 pnpm --filter @gaia/provider-next build
work=$(mktemp -d)
export GAIA_LOCAL_STATE_DIR="$work/tenants" GAIA_PROVIDER_STATE_DIR="$work/provider"
export GAIA_REPLAY_PROVISION="$root/infra/provision-local.mjs" GAIA_TENANT_ORIGIN_SUFFIX=localhost
export GAIA_PROVISION_COMMAND="$work/provision"
export GAIA_PROVIDER_HOST=127.0.0.1 PORT=${GAIA_REPLAY_PORT:-43129}
export GAIA_PROVIDER_ORIGIN="http://127.0.0.1:$PORT"
export GAIA_PROVIDER_EMAIL=ops/support@example.invalid GAIA_PROVIDER_PASSWORD=' Fictif Recette Gaia + &= Local '
export GAIA_PROVIDER_STATE_KEY=$(openssl rand -hex 32)
provider=''
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$provider" ]]; then kill "$provider" 2>/dev/null || true; wait "$provider" 2>/dev/null || true; fi
  local failed=0
  for slug in recette-alpe recette-jura; do "$GAIA_REPLAY_PROVISION" reset "$slug" || failed=1; done
  if ((failed)); then echo "Nettoyage incomplet : $work" >&2; exit 1; fi
  rm -rf -- "$work"
  exit "$status"
}
cd "$work"
trap cleanup EXIT
trap 'exit 130' INT TERM
NODE_EXTRA_CA_CERTS=$("$GAIA_REPLAY_PROVISION" ca)
cat >"$GAIA_PROVISION_COMMAND" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
# Provision real instances, then lose the Alps result and corrupt the Jura credential.
if [[ $# == 0 ]]; then
  request=$(cat)
  slug=$(node -e 'process.stdout.write(JSON.parse(require("node:fs").readFileSync(0, "utf8")).slug)' <<<"$request")
  printf '%s\n' provision >>"${0%/*}/${slug#recette-}-provisions"
  if [[ $slug == recette-alpe ]]; then
    "$GAIA_REPLAY_PROVISION" <<<"$request" >/dev/null
    exit 1
  fi
  if [[ $slug == recette-jura ]]; then
    "$GAIA_REPLAY_PROVISION" <<<"$request" | node -e '
      const { origin } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
      process.stdout.write(JSON.stringify({ origin, provisionSecret: "invalid-replay-provision-secret" }));
    '
    exit
  fi
  exec "$GAIA_REPLAY_PROVISION" <<<"$request"
fi
# The first inspection through the controller also exercises a correction retry.
if [[ ${1:-} == inspect && ${2:-} == recette-alpe ]] &&
   (set -o noclobber; : >"${0%/*}/inspect-refused") 2>/dev/null; then
  exit 1
fi
exec "$GAIA_REPLAY_PROVISION" "$@"
EOF
chmod 700 "$GAIA_PROVISION_COMMAND"
export NODE_EXTRA_CA_CERTS
NODE_ENV=production node "$root/apps/provider-next/server.mjs" >provider.log 2>&1 & provider=$!
for ((n=0;n<150;n++)); do
  kill -0 "$provider" 2>/dev/null || { cat provider.log >&2; exit 1; }
  if curl -fsS "$GAIA_PROVIDER_ORIGIN/connexion" >/dev/null 2>&1; then break; fi
  sleep .2
done
curl -fsS "$GAIA_PROVIDER_ORIGIN/connexion" >/dev/null || { cat provider.log >&2; exit 1; }
node "$root/scripts/recette.mjs"
for workspace in alpe jura; do
  if [[ $(<"$workspace-provisions") != provision ]]; then
    echo "Nombre de déploiements inattendu : recette-$workspace" >&2
    exit 1
  fi
done
echo 'OK : reprise sans redéploiement, invitations et sessions isolées, apparences et accès clavier.'
