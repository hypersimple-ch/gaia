import { execFileSync } from 'node:child_process';

// DOCKER_CONTEXT takes precedence over DOCKER_HOST, just as in the Docker CLI.
export function requireLocalDocker(env) {
  const endpoint = (!env.DOCKER_CONTEXT && env.DOCKER_HOST) || execFileSync('docker', [
    'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}',
  ], { env, encoding: 'utf8', timeout: 10_000 }).trim();
  if (!endpoint.startsWith('unix://') && !endpoint.startsWith('npipe://')) {
    throw Error(`Docker local requis : ${endpoint}`);
  }
  // Keep the validated socket for the entire lifecycle, including cleanup,
  // even if the active CLI context changes while a preview is running.
  delete env.DOCKER_CONTEXT;
  env.DOCKER_HOST = endpoint;
}
