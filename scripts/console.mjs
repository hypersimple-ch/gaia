import { execPath, execve, env, loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

loadEnvFile(new URL('../.env', import.meta.url));
// Node reads NODE_EXTRA_CA_CERTS before application code, so start a new process image.
const server = fileURLToPath(new URL('../apps/provider/src/server.ts', import.meta.url));
execve(execPath, [execPath, '--experimental-strip-types', server], env);
