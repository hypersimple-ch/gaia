import { spawn } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { GOOGLE_OAUTH_SECRET_KEYS } from '@gaia/provisioning/broker-origin';

const secretRE = /^[\x21-\x7e]{16,512}$/;
const maxOutput = 16 * 1024;

export type Deployment = { origin: string; provisionSecret: string };

export class ProvisionFailure extends Error {
  readonly status: 'subnet_exhausted' | 'provision_failed';
  constructor(status: 'subnet_exhausted' | 'provision_failed') {
    super(status);
    this.status = status;
  }
}

export class InvalidDeploymentError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export type Provisioner = {
  provision(slug: string): Promise<Deployment>;
  inspect(slug: string, expectedOrigin?: string): Promise<Deployment>;
  validate(slug: string, origin: unknown, secret: unknown): Deployment;
};

type CommandOutput = { origin?: unknown; provisionSecret?: unknown; error?: unknown } | null;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise\u00a0: ${name}`);
  return value;
}

export function tenantOriginPolicy(suffixInput?: string) {
  const suffix = suffixInput ?? requiredEnv('GAIA_TENANT_ORIGIN_SUFFIX');
  const sample = URL.parse(`https://gaia-example.${suffix}`);
  if (!sample || sample.origin !== `https://gaia-example.${suffix}` || !/^[a-z0-9.-]+(?::[1-9]\d{0,4})?$/.test(suffix)) {
    throw new Error('GAIA_TENANT_ORIGIN_SUFFIX doit être un suffixe DNS canonique, avec un port non standard si nécessaire.');
  }
  const allowDynamicPort = suffix === 'localhost' || /^wt-[0-9a-f]{12}\.localhost$/.test(suffix);
  return (slug: string, input: unknown, secret: unknown): Deployment => {
    if (typeof input !== 'string' || !URL.canParse(input) || typeof secret !== 'string' || !secretRE.test(secret)) {
      throw new InvalidDeploymentError('Origine HTTPS ou secret de provisionnement invalide.');
    }
    const origin = new URL(input);
    const expected = new URL(`https://${slug}.${suffix}`);
    if (
      input !== origin.origin ||
      origin.protocol !== 'https:' ||
      origin.hostname !== expected.hostname ||
      (!allowDynamicPort && origin.port !== expected.port)
    ) {
      throw new InvalidDeploymentError('L’origine HTTPS doit correspondre exactement à l’identifiant et au domaine attendus.');
    }
    return { origin: origin.origin, provisionSecret: secret };
  };
}

function deploymentCommand() {
  const command = requiredEnv('GAIA_PROVISION_COMMAND');
  if (!isAbsolute(command) || !statSync(command).isFile()) {
    throw new Error('GAIA_PROVISION_COMMAND doit désigner un fichier exécutable absolu.');
  }
  accessSync(command, constants.X_OK);
  const env = { ...process.env };
  for (const key of GOOGLE_OAUTH_SECRET_KEYS) delete env[key];
  const providerOrigin = process.env.GAIA_PROVIDER_ORIGIN;
  if (!env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN && providerOrigin?.startsWith('https://')) {
    env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN = providerOrigin;
  }
  for (const key of Object.keys(env)) if (key.startsWith('GAIA_PROVIDER_')) delete env[key];
  return (slug: string, operation: 'provision' | 'inspect') => {
    const { promise, resolve, reject } = Promise.withResolvers<CommandOutput>();
    const inspect = operation === 'inspect';
    const signal = AbortSignal.timeout(inspect ? 40_000 : 25 * 60 * 1000);
    const child = spawn(command, inspect ? ['inspect', slug] : [], {
      env,
      shell: false,
      stdio: ['pipe', 'pipe', 'ignore'],
      signal,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    let escalation: NodeJS.Timeout | undefined;
    const timedOut = () => {
      child.stdout.destroy();
      // Give deployment wrappers a chance to terminate their subprocesses before escalation.
      escalation = setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
      reject(new Error('Déploiement non confirmé avant le délai maximal.'));
    };
    signal.addEventListener('abort', timedOut, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxOutput) {
        failed = true;
        child.kill('SIGKILL');
      } else {
        chunks.push(chunk);
      }
    });
    child.on('error', () => { failed = true; });
    child.stdin.on('error', () => { failed = true; });
    child.once('close', (code) => {
      signal.removeEventListener('abort', timedOut);
      clearTimeout(escalation);
      try {
        if (failed) throw new Error('Déploiement non confirmé.');
        const result: CommandOutput = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
        if (code === 1 && !inspect && (result?.error === 'subnet_exhausted' || result?.error === 'provision_failed')) {
          throw new ProvisionFailure(result.error);
        }
        if (code !== 0) throw new Error('Déploiement non confirmé.');
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(inspect ? undefined : JSON.stringify({ slug }));
    return promise;
  };
}

export function createCliProvisioner(): Provisioner {
  const command = deploymentCommand();
  const validate = tenantOriginPolicy();
  return {
    validate,
    async provision(slug: string) {
      const result = await command(slug, 'provision');
      return validate(slug, result?.origin, result?.provisionSecret);
    },
    async inspect(slug: string, expectedOrigin?: string) {
      const result = await command(slug, 'inspect');
      const target = validate(slug, result?.origin, result?.provisionSecret);
      if (expectedOrigin !== undefined && target.origin !== expectedOrigin) {
        throw new Error('L’origine a changé.');
      }
      return target;
    },
  };
}

export function createInMemoryProvisioner(
  initial: Record<string, Deployment> = {},
  options: {
    onProvision?: (slug: string) => Deployment | Promise<Deployment>;
    onInspect?: (slug: string) => Deployment | Promise<Deployment>;
    suffix?: string;
  } = {},
): Provisioner & { deployments: Map<string, Deployment>; register(slug: string, deployment: Deployment): void } {
  const deployments = new Map<string, Deployment>(Object.entries(initial));
  const validate = tenantOriginPolicy(options.suffix ?? 'localhost');
  return {
    deployments,
    register(slug: string, deployment: Deployment) {
      deployments.set(slug, deployment);
    },
    validate,
    async provision(slug: string) {
      const created = options.onProvision
        ? await options.onProvision(slug)
        : deployments.get(slug) ?? (() => { throw new ProvisionFailure('provision_failed'); })();
      const valid = validate(slug, created.origin, created.provisionSecret);
      deployments.set(slug, valid);
      return valid;
    },
    async inspect(slug: string, expectedOrigin?: string) {
      const found = options.onInspect
        ? await options.onInspect(slug)
        : deployments.get(slug) ?? (() => { throw new Error('Déploiement introuvable.'); })();
      const target = validate(slug, found.origin, found.provisionSecret);
      if (expectedOrigin !== undefined && target.origin !== expectedOrigin) {
        throw new Error('L’origine a changé.');
      }
      return target;
    },
  };
}
