export const serviceNames = ['backend', 'web', 'postgres', 'gateway'];
export const containerId = /^[a-f0-9]{64}$/;
export const dockerObservationFormat = '[{{json (.Label "com.docker.compose.project")}},{{json (.Label "com.docker.compose.service")}},{{json .ID}},{{json .State}},{{json .Status}}]';

export function observeContainers(tenants, output) {
  const projects = new Set(tenants.values());
  const containers = new Map();
  for (const line of output.split('\n')) {
    if (!line) continue;
    const [project, service, id, state, status] = JSON.parse(line);
    if (!projects.has(project) || !serviceNames.includes(service) || !containerId.test(id)
      || typeof state !== 'string' || typeof status !== 'string') continue;
    const key = `${project} ${service}`;
    const previous = containers.get(key);
    // Docker lists the newest container first. Prefer a running one to a leftover stopped container.
    if (!previous || (previous.state !== 'running' && state === 'running')) {
      containers.set(key, { id, state, status });
    }
  }
  return containers;
}

export function statusSnapshot(phase, tenants, containers) {
  return {
    phase,
    dockerAvailable: containers === undefined ? null : containers !== null,
    tenants: [...tenants].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([slug, project]) => ({
      slug, project,
      services: Object.fromEntries(serviceNames.map((name) => [name, containers?.get(`${project} ${name}`) ?? null])),
    })),
  };
}

export function containerLabel(dockerAvailable, container) {
  if (dockerAvailable === false) return 'État inconnu — Docker indisponible';
  if (dockerAvailable === null) return 'En attente de Docker';
  switch (container?.state) {
    case undefined: return 'Absent';
    case 'running': {
      const health = /\((?:health: ([^)]+)|(healthy|unhealthy|starting))\)$/.exec(container.status);
      if (!health) return 'Actif';
      switch (health[1] ?? health[2]) {
        case 'healthy': return 'Actif · sain';
        case 'unhealthy': return 'Actif · non sain';
        case 'starting': return 'Actif · contrôle en cours';
        default: return 'Actif · santé inconnue';
      }
    }
    case 'exited': return 'Arrêté';
    case 'paused': return 'En pause';
    case 'restarting': return 'Redémarre';
    case 'created': return 'Créé';
    case 'dead': return 'Défaillant';
    case 'removing': return 'Suppression';
    default: return 'État inconnu';
  }
}
