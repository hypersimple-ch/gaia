import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(8);
const [api, , arg] = args;
const threeWordApis = new Set(['floating', 'security', 'ec2', 'console']);
const operation = args.slice(0, threeWordApis.has(api) ? 3 : 2).join(' ');
const file = process.env.GAIA_TEST_CLOUD;
const cloud = JSON.parse(readFileSync(file, 'utf8'));
const time = Date.now();
cloud.calls.push({ args, time });
const output = (data, status = 0, raw = false) => {
  writeFileSync(file, JSON.stringify(cloud));
  if (data !== undefined) writeFileSync(1, raw ? String(data) : `${JSON.stringify(data)}\n`);
  process.exit(status);
};
if (cloud.fail?.includes(operation)) output(undefined, 1);

function flagValue(flag) {
  const idx = args.indexOf(flag);
  return idx === -1 ? undefined : args[idx + 1];
}

switch (operation) {
  case 'zone show': {
    const pending = cloud.zonePolls === null || cloud.zonePolls > 0;
    if (pending && cloud.zonePolls !== null) cloud.zonePolls -= 1;
    if (!pending) cloud.dnsPropagatedAt ??= time;
    output({ name: `${process.env.GAIA_CH_ZONE}.`, project_id: process.env.GAIA_CH_PROJECT_ID,
      status: pending ? 'PENDING' : 'ACTIVE', action: pending ? 'UPDATE' : 'NONE', ttl: 120 });
    break;
  }
  case 'network show':
    output({ id: arg, project_id: process.env.GAIA_CH_PROJECT_ID });
    break;
  case 'security group show':
    output({ id: args[3], project_id: process.env.GAIA_CH_PROJECT_ID });
    break;
  case 'recordset list':
    if (cloud.records[0]?.action === 'DELETE' && cloud.dnsPolls !== null) {
      if (cloud.dnsPolls === 0) {
        cloud.records = [];
        cloud.dnsRemovedAt = time;
      } else {
        cloud.dnsPolls -= 1;
      }
    }
    output(cloud.records);
    break;
  case 'recordset create': {
    const id = randomUUID();
    const ip = flagValue('--record');
    const description = flagValue('--description');
    const ttl = Number(flagValue('--ttl') ?? '60');
    const name = args.filter((a) => !a.startsWith('-')).at(-1);
    const created = { id, name, description, type: 'A', status: 'ACTIVE', action: 'NONE', records: ip, ttl };
    cloud.records.push(created);
    output(created);
    break;
  }
  case 'recordset delete':
    if (!cloud.records.some((row) => row.id === args[3])) output(undefined, 1);
    cloud.records[0].action = 'DELETE';
    output();
    break;
  case 'server create': {
    const id = cloud.nextServerId || randomUUID();
    cloud.nextServerId = undefined;
    const name = args.filter((a) => !a.startsWith('-')).at(-1);
    const prop = flagValue('--property') || '';
    const slug = prop.startsWith('gaia_slug=') ? prop.slice('gaia_slug='.length) : undefined;
    const userDataPath = flagValue('--user-data');
    const userData = userDataPath ? readFileSync(userDataPath, 'utf8') : undefined;
    const portId = randomUUID();
    cloud.createdUserData ??= [];
    cloud.createdUserData.push({ id, name, slug, userData });
    cloud.servers.push({ ID: id, Name: name, slug, status: 'ACTIVE', portId });
    output({ id, name });
    break;
  }
  case 'server list': {
    for (const s of cloud.servers) {
      if (typeof s.deletingLag === 'number' && s.deletingLag > 0) s.deletingLag -= 1;
    }
    cloud.servers = cloud.servers.filter((s) => s.deletingLag !== 0);
    const name = flagValue('--name');
    const rows = name ? cloud.servers.filter(({ Name }) => new RegExp(name).test(Name)) : cloud.servers;
    output(rows.map(({ ID, Name }) => ({ ID, Name })));
    break;
  }
  case 'server show': {
    const server = cloud.servers.find(({ ID }) => ID === arg);
    if (!server) output(undefined, 1);
    output({ id: server.ID, status: server.status || 'ACTIVE', properties: { gaia_slug: server.slug } });
    break;
  }
  case 'server stop': {
    const target = cloud.servers.find(({ ID }) => ID === arg);
    if (!target) output(undefined, 1);
    target.status = 'SHUTOFF';
    output();
    break;
  }
  case 'server delete': {
    const id = arg === '--wait' ? args[3] : arg;
    const target = cloud.servers.find(({ ID }) => ID === id);
    if (!target) output(undefined, 1);
    if (!cloud.keepServer) {
      if (typeof cloud.deleteLag === 'number' && cloud.deleteLag > 0) {
        target.deletingLag = cloud.deleteLag;
      } else {
        cloud.servers = cloud.servers.filter(({ ID }) => ID !== id);
      }
    }
    output();
    break;
  }
  case 'port list': {
    const serverId = flagValue('--server');
    const server = cloud.servers.find(({ ID }) => ID === serverId);
    if (!server) output([]);
    output([{ ID: server.portId || randomUUID() }]);
    break;
  }
  case 'floating ip list':
    output(cloud.ips);
    break;
  case 'floating ip show': {
    const row = cloud.ips.find(({ ID }) => ID === args[3]);
    if (!row) output(undefined, 1);
    output({ id: row.ID, port_id: row.port_id, floating_ip_address: row.floating_ip_address });
    break;
  }
  case 'floating ip create': {
    const id = randomUUID();
    const portId = flagValue('--port');
    const description = flagValue('--description');
    const fip = { ID: id, id, Description: description, port_id: portId, floating_ip_address: '192.0.2.50' };
    cloud.ips.push(fip);
    output(fip);
    break;
  }
  case 'floating ip set': {
    const portId = flagValue('--port');
    const fipId = args.at(-1);
    const row = cloud.ips.find(({ ID }) => ID === fipId);
    if (!row) output(undefined, 1);
    row.port_id = portId;
    output();
    break;
  }
  case 'floating ip delete':
    if (!cloud.ips.some(({ ID }) => ID === args[3])) output(undefined, 1);
    cloud.ips = cloud.ips.filter(({ ID }) => ID !== args[3]);
    output();
    break;
  case 'ec2 credentials list':
    output(cloud.ec2Credentials || []);
    break;
  case 'ec2 credentials create': {
    const cred = {
      access: cloud.createdEc2Access || 'fake-ec2-access',
      secret: cloud.createdEc2Secret || 'fake-ec2-secret',
      tenant_id: process.env.GAIA_CH_PROJECT_ID,
    };
    cloud.ec2Credentials ??= [];
    cloud.ec2Credentials.push(cred);
    output(cred);
    break;
  }
  case 'console log show': {
    const serverId = args[3];
    const logs = cloud.consoleLogs?.[serverId];
    if (Array.isArray(logs)) {
      const next = logs.length > 1 ? logs.shift() : logs[0] ?? '';
      output(`${next}\n`, 0, true);
    }
    output(`${cloud.consoleLog ?? ''}\n`, 0, true);
    break;
  }
  default:
    output(undefined, 1);
}
