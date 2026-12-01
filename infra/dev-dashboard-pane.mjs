import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { followSessionLog, logText } from './dev-dashboard-log.mjs';
import { containerId, containerLabel, serviceNames } from './dev-dashboard-state.mjs';
import { isLocalProject, readState } from './provision-common.mjs';

const headings = ['Backend', 'Frontend', 'PostgreSQL', 'Proxy HTTPS (Caddy)'];
const phases = {
  'base-image': 'Construction de l’image locale',
  'dev-image': 'Construction de l’image de développement',
  watch: 'Surveillance des espaces',
  shutdown: 'Restauration des espaces et arrêt',
};
const colors = {
  'Actif · sain': 32, 'Actif · non sain': 31, 'Actif · contrôle en cours': 33, 'Actif · santé inconnue': 33,
  Arrêté: 33, Défaillant: 31, Redémarre: 33, 'En pause': 33,
};
const oneLine = (value) => logText()(Buffer.from(value ?? '')).replace(/\s+/g, ' ').trim();
const paint = (value, width = value.length) => {
  const tone = !process.env.NO_COLOR && Object.hasOwn(colors, value) && colors[value];
  return `${tone ? `\x1b[${tone}m${value}\x1b[0m` : value}${' '.repeat(width - value.length)}`;
};

function overview(directory) {
  const file = join(directory, 'status.json');
  const context = readState(join(directory, 'context.json'));
  let status;
  let history = '';
  let previous;

  function render() {
    const columns = process.stdout.columns || 80;
    const lines = [[oneLine(context?.checkout), oneLine(context?.origin)].filter(Boolean).join(' · '),
      phases[status?.phase] ?? 'Démarrage du superviseur'];
    const message = oneLine(history.trimEnd().split('\n').at(-1));
    if (message) lines.push(message.length > columns ? `${message.slice(0, columns - 1)}…` : message);
    lines.push('');
    if (status?.tenants.length === 0) {
      lines.push('Aucun espace local');
    } else if (status) {
      const rows = status.tenants.map(({ slug, services }) => [oneLine(slug),
        ...serviceNames.map((service) => containerLabel(status.dockerAvailable, services[service]))]);
      const headers = ['Espace', ...headings];
      const widths = headers.map((text) => text.length);
      for (const row of rows) {
        for (let i = 0; i < row.length; i++) widths[i] = Math.max(widths[i], row[i].length);
      }
      if (widths.reduce((total, width) => total + width, 8) <= columns) {
        lines.push(headers.map((text, i) => text.padEnd(widths[i])).join('  '));
        for (const row of rows) lines.push(row.map((text, i) => paint(text, widths[i])).join('  '));
      } else {
        for (const [slug, ...states] of rows) {
          lines.push(slug, ...states.map((text, i) => `  ${headings[i]} : ${paint(text)}`));
        }
      }
    }
    const output = lines.join('\n').trimEnd();
    if (output === previous) return;
    previous = output;
    process.stdout.write(`\x1b[H\x1b[2J${output}`);
  }

  const watcher = watch(directory, (_event, name) => {
    if (!name || name === 'status.json') {
      status = readState(file);
      render();
    }
  });
  status = readState(file);
  const stopLog = followSessionLog(join(directory, 'events.log'), (text) => {
    history = (history + text).slice(-1024);
    render();
  });
  process.stdout.on('resize', render);
  render();
  return () => {
    watcher.close();
    stopLog();
    process.stdout.off('resize', render);
  };
}

function containerLogs(directory, project, service) {
  if (!project || !['backend', 'web'].includes(service)) throw new Error('Panneau de conteneur invalide.');
  const file = join(directory, 'status.json');
  let target, key, reader, lastId;
  let disposed = false;
  const source = service === 'web' ? 'Frontend' : 'Backend';
  const say = (line) => process.stdout.write(`[${source}] ${line}\n`);

  function connect() {
    const { container, available } = target;
    const label = containerLabel(available, container);
    if (available !== true || container?.state !== 'running' || !containerId.test(container.id)) {
      say(`En attente — ${label}`);
      return;
    }
    const { id } = container;
    if (lastId && lastId !== id) say(`── Conteneur remplacé : ${lastId.slice(0, 12)} → ${id.slice(0, 12)} ──`);
    say(`En attente des journaux de ${id.slice(0, 12)}…`);
    const current = target;
    const child = spawn('docker', ['logs', '--tail', lastId === id ? '0' : '100', '--follow', id],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    lastId = id;
    reader = child;
    for (const stream of [child.stdout, child.stderr]) {
      const sanitize = logText();
      let pending = '';
      stream.on('data', (chunk) => {
        if (disposed || target !== current) return;
        const lines = (pending + sanitize(chunk)).split('\n');
        pending = lines.pop();
        for (const line of lines) say(line);
        // Bound buffering for tools that emit progress without a newline.
        if (pending.length >= 16_384) { say(pending); pending = ''; }
      });
      stream.on('end', () => { if (pending && !disposed && target === current) say(pending); });
    }
    child.on('error', (error) => {
      if (!disposed && target === current) say(oneLine(error.message));
    });
    child.once('close', () => {
      reader = undefined;
      if (disposed) return;
      if (target !== current) connect();
      else say(`Suivi terminé — ${label}. En attente du prochain état du conteneur.`);
    });
  }

  function update() {
    const snapshot = readState(file);
    const tenant = snapshot?.tenants.find((item) => item.project === project && isLocalProject(item.slug, project));
    const container = tenant?.services[service] ?? null;
    const available = snapshot?.dockerAvailable ?? null;
    const next = `${available}:${container?.id ?? ''}:${container?.state ?? ''}`;
    if (next === key) return;
    key = next;
    target = { container, available };
    if (reader) reader.kill('SIGTERM'); // Its close handler starts the replacement.
    else connect();
  }

  const watcher = watch(directory, (_event, name) => { if (!name || name === 'status.json') update(); });
  update();
  return () => {
    disposed = true;
    watcher.close();
    reader?.kill('SIGTERM');
  };
}

const [directory, view, project] = process.argv.slice(2);
let dispose;
// Credentials live only in this transient pane, never in logs or layout files.
function showCredentials() {
  const socket = createConnection(join(directory, 'login.sock'));
  let data = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => { data += chunk; });
  const unavailable = () => process.stdout.write('Identifiants indisponibles.\n');
  socket.on('error', unavailable);
  socket.on('end', () => {
    try {
      const { email, password } = JSON.parse(data);
      if (!email || !password) return unavailable();
      const safe = (value) => logText()(Buffer.from(value)).replace(/[\n\t]/g, ' ');
      process.stdout.write(`E-mail : ${safe(email)}\n\nMot de passe :\n${safe(password)}\n`);
    } catch { unavailable(); }
  });
  process.stdout.write('Échap : masquer et revenir aux journaux\n\n');
  process.stdin.setRawMode(true);
  process.stdin.on('data', (key) => { if (key.toString() === '\x1b') stop(); });
  return () => {
    socket.destroy();
    process.stdin.setRawMode(false);
    process.stdin.pause();
  };
}
switch (view) {
  case 'credentials':
    dispose = showCredentials();
    break;
  case 'tenant': {
    const backend = containerLogs(directory, project, 'backend');
    const frontend = containerLogs(directory, project, 'web');
    dispose = () => { backend(); frontend(); };
    break;
  }
  case 'overview':
    dispose = overview(directory);
    break;
  case 'provider':
    process.stdout.write('En attente des journaux de la console fournisseur…\n');
    dispose = followSessionLog(join(directory, 'provider.log'), (text) => process.stdout.write(text));
    break;
  case 'events':
    process.stdout.write('En attente du superviseur…\n');
    dispose = followSessionLog(join(directory, 'events.log'), (text) => process.stdout.write(text));
    break;
  case 'footer': {
    process.stdout.write('← → : onglets   c : identifiants   Ctrl-C : arrêter');
    process.stdin.resume();
    dispose = () => process.stdin.pause();
    break;
  }
  default: throw new Error('Vue de développement inconnue.');
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, stop);
function stop() {
  dispose();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(signal, stop);
}
