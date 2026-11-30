import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tenants = join(root, '.gaia-local', 'tenants');
const provider = join(root, '.gaia-local', 'provider');
const command = join(root, 'infra', 'provision-local.mjs');
const settings = {
  GAIA_PROVIDER_HOST: '127.0.0.1', PORT: '3100', GAIA_PROVIDER_ORIGIN: 'http://localhost:3100',
  GAIA_PROVIDER_EMAIL: 'admin@example.invalid', GAIA_PROVIDER_PASSWORD: '', GAIA_PROVIDER_STATE_KEY: '',
  GAIA_PROVIDER_STATE_DIR: provider, GAIA_LOCAL_STATE_DIR: tenants,
  GAIA_PROVISION_COMMAND: command, GAIA_TENANT_ORIGIN_SUFFIX: 'localhost', NODE_EXTRA_CA_CERTS: join(tenants, 'ca.crt'),
};
function writeEnv(name, values) {
  const content = Object.entries(values).map(([key, value]) => `${key}="${value}"\n`).join('');
  writeFileSync(join(root, name), content, { flag: 'wx', mode: 0o600 });
}

if (!existsSync(join(root, '.env.example'))) writeEnv('.env.example', settings);
if (!existsSync(join(root, '.env'))) {
  if (existsSync(join(provider, 'provider.sqlite'))) {
    throw new Error('Inventaire existant : restaurer le .env avec sa clé d’origine au lieu de générer une nouvelle clé.');
  }
  const ca = execFileSync(command, ['ca'], { env: { ...process.env, GAIA_LOCAL_STATE_DIR: tenants }, encoding: 'utf8' }).trim();
  writeEnv('.env', { ...settings, NODE_EXTRA_CA_CERTS: ca, GAIA_PROVIDER_PASSWORD: randomBytes(32).toString('base64url'), GAIA_PROVIDER_STATE_KEY: randomBytes(32).toString('hex') });
}
console.log('Configuration locale prête. Lancer pnpm console pour développer sans build préalable. Redémarrer la console après une modification du .env ou du serveur Node.');
