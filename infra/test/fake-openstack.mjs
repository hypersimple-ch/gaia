import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(8);
const [api, , arg] = args;
const operation = args.slice(0, api === 'floating' ? 3 : 2).join(' ');
const file = process.env.GAIA_TEST_CLOUD;
const cloud = JSON.parse(readFileSync(file, 'utf8'));
const time = Date.now();
cloud.calls.push({ args, time });
const output = (data, status = 0) => {
  writeFileSync(file, JSON.stringify(cloud));
  if (data !== undefined) writeFileSync(1, `${JSON.stringify(data)}\n`);
  process.exit(status);
};
if (cloud.fail?.includes(operation)) output(undefined, 1);

switch (operation) {
  case 'zone show': {
    const pending = cloud.zonePolls === null || cloud.zonePolls > 0;
    if (pending && cloud.zonePolls !== null) cloud.zonePolls -= 1;
    if (!pending) cloud.dnsPropagatedAt ??= time;
    output({ name: `${process.env.GAIA_CH_ZONE}.`, project_id: process.env.GAIA_CH_PROJECT_ID,
      status: pending ? 'PENDING' : 'ACTIVE', action: pending ? 'UPDATE' : 'NONE', ttl: 120 });
    break;
  }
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
  case 'recordset delete':
    if (!cloud.records.some((row) => row.id === args[3])) output(undefined, 1);
    cloud.records[0].action = 'DELETE';
    output();
    break;
  case 'server list': {
    const name = args[args.indexOf('--name') + 1];
    const rows = args.includes('--name') ? cloud.servers.filter(({ Name }) => new RegExp(name).test(Name)) : cloud.servers;
    output(rows.map(({ ID, Name }) => ({ ID, Name })));
    break;
  }
  case 'server show': {
    const server = cloud.servers.find(({ ID }) => ID === arg);
    if (!server) output(undefined, 1);
    output({ properties: { gaia_slug: server.slug } });
    break;
  }
  case 'server delete': {
    const id = arg === '--wait' ? args[3] : arg;
    if (!cloud.servers.some(({ ID }) => ID === id)) output(undefined, 1);
    if (!cloud.keepServer) cloud.servers = cloud.servers.filter(({ ID }) => ID !== id);
    output();
    break;
  }
  case 'floating ip list':
    output(cloud.ips);
    break;
  case 'floating ip show': {
    const row = cloud.ips.find(({ ID }) => ID === args[3]);
    if (!row) output(undefined, 1);
    output({ id: row.ID });
    break;
  }
  case 'floating ip delete':
    if (!cloud.ips.some(({ ID }) => ID === args[3])) output(undefined, 1);
    cloud.ips = cloud.ips.filter(({ ID }) => ID !== args[3]);
    output();
    break;
  default:
    output(undefined, 1);
}
