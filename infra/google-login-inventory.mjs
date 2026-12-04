import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

function validOrigin(slug, origin, suffix) {
  const expected = URL.parse(`https://${slug}.${suffix}`);
  const actual = typeof origin === 'string' && URL.parse(origin);
  const dynamicPort = suffix === 'localhost' || /^wt-[0-9a-f]{12}\.localhost$/.test(suffix);
  return /^[a-z][a-z0-9]{0,29}(-[a-z0-9]+)*$/.test(slug) && slug.length <= 30 && expected && actual &&
    actual.origin === origin && actual.protocol === 'https:' && actual.hostname === expected.hostname &&
    (dynamicPort || actual.port === expected.port);
}

async function observe(workspace, suffix, request) {
  const { slug, origin } = workspace;
  const record = { slug, origin, observedAt: new Date().toISOString(), effectiveGoogle: null, settingToPreserve: null, reason: null };
  if (!validOrigin(slug, origin, suffix)) return { ...record, reason: 'missing-or-invalid-origin' };
  try {
    const response = await request(`${origin}/api/auth/methods`, {
      method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { ...record, reason: `http-${response.status}` };
    }
    const methods = await response.json();
    if (typeof methods?.google !== 'boolean') return { ...record, reason: 'unverified-response' };
    return { ...record, effectiveGoogle: methods.google, settingToPreserve: methods.google };
  } catch {
    return { ...record, reason: 'request-or-response-failed' };
  }
}

export async function readInventory(path, suffix, request = fetch) {
  const sample = URL.parse(`https://gaia-example.${suffix}`);
  if (!suffix || !sample || sample.origin !== `https://gaia-example.${suffix}` || !/^[a-z0-9.-]+(?::[1-9]\d{0,4})?$/.test(suffix)) {
    throw new Error('GAIA_TENANT_ORIGIN_SUFFIX doit désigner le suffixe canonique des espaces.');
  }
  if (!isAbsolute(path)) throw new Error('Un chemin absolu vers la base fournisseur est requis.');
  const database = new DatabaseSync(path, { readOnly: true });
  let workspaces;
  try {
    workspaces = database.prepare('SELECT slug, origin FROM workspace ORDER BY slug').all();
  } finally {
    database.close();
  }
  const records = [];
  for (const workspace of workspaces) records.push(await observe(workspace, suffix, request));
  return { cutoverBlocked: records.some(record => record.settingToPreserve === null), records };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage : node infra/google-login-inventory.mjs /chemin/absolu/provider.sqlite');
    const report = await readInventory(process.argv[2], process.env.GAIA_TENANT_ORIGIN_SUFFIX);
    console.log(JSON.stringify(report, null, 2));
    if (report.cutoverBlocked) process.exitCode = 1;
  } catch (error) {
    console.error(`Inventaire non confirmé : ${error.message}`);
    process.exitCode = 1;
  }
}
