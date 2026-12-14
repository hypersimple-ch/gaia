#!/usr/bin/env bash
# Local only: temporary supplier inventory, CA, two isolated Compose projects and headless Chrome.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
mode=${1:-}
if [[ $# -gt 1 || ( -n "$mode" && "$mode" != --cli ) ]]; then
  echo "Usage : pnpm replay ou pnpm replay:cli" >&2
  exit 2
fi
fixture="$root/scripts/recette-tenants.json"
fixture_slugs=$(node - "$fixture" <<'EOF'
const { readFileSync } = require('node:fs');
const tenants = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (!Array.isArray(tenants) || tenants.length !== 2) throw Error('Deux espaces de recette attendus.');
const slugs = tenants.map(tenant => tenant.slug);
if (slugs.some(slug => typeof slug !== 'string' || !/^recette-[a-z0-9-]+$/.test(slug))
    || slugs[0] === slugs[1]) throw Error('Identifiants distincts réservés à la recette attendus.');
console.log(slugs.join(' '));
EOF
)
read -r -a slugs <<<"$fixture_slugs"
NEXT_TELEMETRY_DISABLED=1 pnpm --filter @gaia/provider build
work=$(mktemp -d)
export GAIA_LOCAL_STATE_DIR="$work/tenants" GAIA_PROVIDER_STATE_DIR="$work/provider"
export GAIA_REPLAY_PROVISION="$root/infra/provision-local.mjs" GAIA_TENANT_ORIGIN_SUFFIX=localhost
export GAIA_PROVIDER_HOST=127.0.0.1 PORT=${GAIA_REPLAY_PORT:-43129}
export GAIA_PROVIDER_ORIGIN="http://127.0.0.1:$PORT"
export GAIA_PROVIDER_EMAIL=ops/support@example.invalid GAIA_PROVIDER_PASSWORD=' Fictif Recette Gaia + &= Local '
export GAIA_PROVIDER_STATE_KEY=$(openssl rand -hex 32)
provider=''
session=''
playwright_cli() {
  PATH="$root/node_modules/.bin:$PATH" pnpm exec playwright cli -s="$session" "$@"
}
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$session" ]] && ! playwright_cli close >/dev/null 2>&1; then
    echo 'Impossible de fermer la session Playwright CLI.' >&2
    if ((status == 0)); then status=1; fi
  fi
  if [[ -n "$provider" ]]; then kill "$provider" 2>/dev/null || true; wait "$provider" 2>/dev/null || true; fi
  local failed=0 slug
  for slug in "${slugs[@]}"; do "$GAIA_REPLAY_PROVISION" reset "$slug" || failed=1; done
  if ((failed)); then
    echo "Nettoyage incomplet : $work" >&2
    if ((status == 0)); then status=1; fi
    exit "$status"
  fi
  rm -rf -- "$work"
  if ((status == 0)) && [[ $mode == --cli ]]; then
    if [[ ${GAIA_REPLAY_CREDITS_ONLY:-} == 1 ]]; then
      echo 'OK (Playwright CLI) : ajustements de l’enveloppe partagée, limites individuelles, journal.'
    else
      echo 'OK (Playwright CLI) : deux espaces indépendants, invitations, droits, crédits et journal administratif.'
    fi
  fi
  exit "$status"
}
cd "$work"
trap cleanup EXIT
trap 'exit 130' INT TERM
NODE_EXTRA_CA_CERTS=$("$GAIA_REPLAY_PROVISION" ca)
if [[ $mode == --cli ]]; then
  export GAIA_PROVISION_COMMAND="$GAIA_REPLAY_PROVISION"
  node --input-type=module - "$root/scripts/recette-cli.mjs" "$fixture" >run-code.js <<'EOF'
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { default: replay, createWorkspaceInvitation } = await import(pathToFileURL(process.argv[2]).href);
const { deploymentRefusal } = await import(new URL('./recette-refusal.mjs', pathToFileURL(process.argv[2])));
const tenants = JSON.parse(readFileSync(process.argv[3], 'utf8'));
// Allow both provisioning waits (25 min 30 s each) and the browser steps.
console.log(`async page => {
  let timer;
  try {
    return await Promise.race([
      (${replay.toString()})(page, ${JSON.stringify(tenants)}, (${deploymentRefusal.toString()}), (${createWorkspaceInvitation.toString()})),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Délai maximal de la recette Playwright CLI dépassé.')), 55 * 60_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}`);
EOF
else
  export GAIA_PROVISION_COMMAND="$work/provision"
  export GAIA_REPLAY_LOST_RESULT_SLUG="${slugs[0]}" GAIA_REPLAY_CORRUPT_CREDENTIAL_SLUG="${slugs[1]}"
  export GAIA_REPLAY_REFUSE_INSPECTION_FILE="$work/refuse-next-inspection"
  cat >"$GAIA_PROVISION_COMMAND" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
# Provision real instances, then lose the first result and corrupt the second credential.
if [[ $# == 0 ]]; then
  request=$(cat)
  slug=$(node -e 'process.stdout.write(JSON.parse(require("node:fs").readFileSync(0, "utf8")).slug)' <<<"$request")
  if [[ $slug == "$GAIA_REPLAY_LOST_RESULT_SLUG" || $slug == "$GAIA_REPLAY_CORRUPT_CREDENTIAL_SLUG" ]]; then
    printf '%s\n' provision >>"${0%/*}/$slug-provisions"
    # Fault injection applies only to successful provisioning. Preserve known
    # failures and their original exit status, including the sanitized envelope.
    if result=$("$GAIA_REPLAY_PROVISION" <<<"$request"); then
      if [[ $slug == "$GAIA_REPLAY_LOST_RESULT_SLUG" ]]; then exit 1; fi
      printf '%s\n' "$result" | node -e '
        const { origin } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        process.stdout.write(JSON.stringify({ origin, provisionSecret: "invalid-replay-provision-secret" }));
      '
      exit
    else
      status=$?
      printf '%s\n' "$result"
      exit "$status"
    fi
  fi
  exec "$GAIA_REPLAY_PROVISION" <<<"$request"
fi
# Fail the inspection for the correction attempt, not an earlier settings read.
if [[ ${1:-} == inspect && ${2:-} == "$GAIA_REPLAY_LOST_RESULT_SLUG" && -f "$GAIA_REPLAY_REFUSE_INSPECTION_FILE" ]] &&
   mv -- "$GAIA_REPLAY_REFUSE_INSPECTION_FILE" "${GAIA_REPLAY_REFUSE_INSPECTION_FILE}.consumed"; then
  exit 1
fi
exec "$GAIA_REPLAY_PROVISION" "$@"
EOF
  chmod 700 "$GAIA_PROVISION_COMMAND"
fi
export NODE_EXTRA_CA_CERTS
NODE_ENV=production node "$root/apps/provider/server.mjs" >provider.log 2>&1 & provider=$!
for ((n=0;n<150;n++)); do
  kill -0 "$provider" 2>/dev/null || { cat provider.log >&2; exit 1; }
  if curl -fsS "$GAIA_PROVIDER_ORIGIN/connexion" >/dev/null 2>&1; then break; fi
  sleep .2
done
curl -fsS "$GAIA_PROVIDER_ORIGIN/connexion" >/dev/null || { cat provider.log >&2; exit 1; }
if [[ $mode == --cli ]]; then
  session="gaia-replay-${work##*.}"
  # The fresh CLI session accepts fixture certificates only on localhost.
  printf '%s\n' '{"browser":{"launchOptions":{"args":["--allow-insecure-localhost"]}}}' >browser.json
  playwright_cli open "$GAIA_PROVIDER_ORIGIN/connexion" --browser=chrome --config="$work/browser.json" >/dev/null
  playwright_cli fill 'input[name=email]' "$GAIA_PROVIDER_EMAIL" >/dev/null
  playwright_cli press Enter >/dev/null
  playwright_cli fill 'input[name=password]' "$GAIA_PROVIDER_PASSWORD" >/dev/null
  playwright_cli press Enter >/dev/null
  # Keep fixture credentials in the local seeder, never in serialized browser code.
  playwright_cli --raw run-code --filename="$work/run-code.js" >origins.json
  node --input-type=module - <<'EOF'
import { readFileSync } from 'node:fs';
const result = JSON.parse(readFileSync('origins.json', 'utf8'));
if (typeof result?.refusal === 'string') {
  console.error(result.refusal);
  process.exitCode = 1;
}
EOF
  node "$root/scripts/recette-credit-cycle.mjs"
  node --input-type=module - "$root" >finish-code.js <<'EOF'
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const scripts = pathToFileURL(`${process.argv[2]}/scripts/`);
const { finishReplay } = await import(new URL('recette-cli.mjs', scripts));
const { default: admin } = await import(new URL('recette-administration.mjs', scripts));
const origins = JSON.parse(readFileSync('origins.json', 'utf8'));
if (!Array.isArray(origins) || origins.length !== 2) throw Error('Origines de recette absentes.');
const administration = process.env.GAIA_REPLAY_CREDITS_ONLY === '1' ? 'undefined' : `(${admin})`;
console.log(`page => (${finishReplay})(page, ${JSON.stringify(origins)}, ${JSON.stringify(process.env.GAIA_PROVIDER_ORIGIN)}, ${administration})`);
EOF
  if ! result=$(playwright_cli --raw run-code --filename="$work/finish-code.js") ||
    [[ "$result" != '"GAIA_RECETTE_CLI_OK"' ]]; then
    printf '%s\n' "$result" | sed -E 's/#token=[[:alnum:]_.-]+/#token=[masqué]/g' >&2
    echo 'Échec de la recette Playwright CLI.' >&2
    exit 1
  fi
  exit 0
fi
node "$root/scripts/recette.mjs"
for slug in "${slugs[@]}"; do
  if [[ $(<"$slug-provisions") != provision ]]; then
    echo "Nombre de déploiements inattendu : $slug" >&2
    exit 1
  fi
done
echo 'OK : reprise sans redéploiement, isolation des espaces, invitations, droits, journal, apparences et accès clavier.'
