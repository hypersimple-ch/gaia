import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { parseEnv } from 'node:util';

const path = process.env.AUTH_QUALIFICATION_ENV;
if (!path || !isAbsolute(path)) throw new Error('Set AUTH_QUALIFICATION_ENV to an absolute external .env path.');
const external = realpathSync(path);
const repo = resolve(import.meta.dirname, '../..');
if (external === repo || external.startsWith(repo + sep)) throw new Error('Credentials must stay outside the worktree.');
const values = parseEnv(readFileSync(external, 'utf8'));
// The external file, never inherited shell values, is authoritative for credentials/config.
for (const key of Object.keys(process.env)) {
  if (/^(GOOGLE_|QUAL_|DATABASE_|AUTH_SECRET_)/.test(key)) delete process.env[key];
}
Object.assign(process.env, values);
await import('./server.mjs');
