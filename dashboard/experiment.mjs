import { pathToFileURL } from 'node:url';

export function replay(observations, dependencies, windowMs, graceMs = 60000) {
  const independent = [];
  const correlated = [];
  const active = new Map();

  for (const event of observations) {
    const open = active.get(event.service);
    // Falha que sobrevive à recuperação da causa: assinalada, sem alterar o agrupamento.
    if (event.state === 'down' && open && open.incident.root !== event.service &&
        event.at - open.incident.causeRecoveredAt > graceMs) open.incident.unexplained = true;
    if (event.state === 'up') {
      if (open?.incident.root === event.service) open.incident.causeRecoveredAt = event.at;
      active.delete(event.service);
      continue;
    }
    if (event.state !== 'down' || active.has(event.service)) continue;

    independent.push({ root: event.service, events: [event] });
    const candidates = (dependencies[event.service] ?? [])
      .map(service => active.get(service))
      .filter(candidate => candidate &&
        candidate.incident.root === candidate.event.service &&
        event.at - candidate.event.at >= 0 &&
        event.at - candidate.event.at <= windowMs);

    const cause = event.signal === 'dependency' && candidates.length === 1
      ? candidates[0].incident
      : null;
    const incident = cause ?? { root: event.service, events: [] };
    incident.events.push(event);
    if (!cause) correlated.push(incident);
    active.set(event.service, { event, incident });
  }
  return { independent, correlated };
}

export const dependencies = { nextcloud: ['mariadb', 'redis'] };
export const demo = [
  { service: 'mariadb', state: 'down', signal: 'local', at: 1000 },
  { service: 'nextcloud', state: 'down', signal: 'dependency', at: 1350 },
  { service: 'pihole', state: 'down', signal: 'local', at: 1500 },
];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(replay(demo, dependencies, 1000), null, 2));
}
