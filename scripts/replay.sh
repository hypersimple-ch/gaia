#!/usr/bin/env bash
# Local only: temporary supplier inventory, CA, two isolated Compose projects and browser profile.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
cli="$root/node_modules/.bin/playwright-cli"
export GAIA_LOCAL_STATE_DIR="$work/tenants" GAIA_PROVIDER_STATE_DIR="$work/provider"
export GAIA_PROVISION_COMMAND="$root/infra/provision-local.mjs" GAIA_TENANT_ORIGIN_SUFFIX=localhost
export GAIA_PROVIDER_HOST=127.0.0.1 PORT=${GAIA_REPLAY_PORT:-43129}
export GAIA_PROVIDER_ORIGIN="http://127.0.0.1:$PORT"
export GAIA_PROVIDER_EMAIL=fournisseur@example.invalid GAIA_PROVIDER_PASSWORD=Fictif-Recette-Gaia-29-Local
export GAIA_PROVIDER_STATE_KEY=$(openssl rand -hex 32)
session="gaia29-$$"
provider=''
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$provider" ]]; then kill "$provider" 2>/dev/null || true; wait "$provider" 2>/dev/null || true; fi
  "$cli" -s="$session" close >/dev/null 2>&1 || true
  local failed=0
  for slug in recette-alpe recette-jura; do "$GAIA_PROVISION_COMMAND" reset "$slug" || failed=1; done
  if ((failed)); then echo "Nettoyage incomplet : $work" >&2; exit 1; fi
  rm -rf -- "$work"
  exit "$status"
}
cd "$work"
trap cleanup EXIT
trap 'exit 130' INT TERM
NODE_EXTRA_CA_CERTS=$("$GAIA_PROVISION_COMMAND" ca)
export NODE_EXTRA_CA_CERTS
# The disposable browser accepts local fixture certificates only on localhost hosts.
echo '{"browser":{"launchOptions":{"args":["--allow-insecure-localhost"]}}}' >browser.json
node --experimental-strip-types "$root/apps/provider/src/server.ts" >provider.log 2>&1 & provider=$!
for ((n=0;n<100;n++)); do
  kill -0 "$provider" 2>/dev/null || { cat provider.log >&2; exit 1; }
  if grep -Fq 'Console fournisseur Gaia disponible.' provider.log; then break; fi
  sleep .2
done
grep -Fq 'Console fournisseur Gaia disponible.' provider.log || { echo 'Délai de démarrage dépassé.' >&2; exit 1; }
"$cli" -s="$session" open "$GAIA_PROVIDER_ORIGIN" --browser=chrome --config="$work/browser.json" >/dev/null
result=$("$cli" -s="$session" --raw run-code --filename="$root/scripts/recette.js") || { printf '%s\n' "$result" >&2; exit 1; }
if [[ "$result" != 'GAIA_RECETTE_OK' && "$result" != '"GAIA_RECETTE_OK"' ]]; then printf '%s\n' "$result" >&2; exit 1; fi
echo 'OK : deux invitations nominatives, deux connexions, apparences et sessions indépendantes.'
