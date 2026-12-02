import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { dependencies, replay } from './experiment.mjs';

export function analisarEnsaio(directory) {

  const database = new DatabaseSync(join(directory, 'observations.sqlite'), { readOnly: true });
  let observations;
  try {
    observations = database.prepare('SELECT * FROM observations ORDER BY id').all();
  } finally {
    database.close();
  }

  const confirmed = [];
  const current = new Map();
  for (const row of observations) {
    const previous = current.get(row.service);
    const observed = { state: row.state, count: previous?.state === row.state ? previous.count + 1 : 1 };
    current.set(row.service, observed);
    if (row.state === 'unknown' || observed.count !== 2) continue;

    confirmed.push({
      id: row.id,
      service: row.service,
      state: row.state,
      at: Date.parse(row.observed_at) + row.duration_ms,
      signal: row.service === 'nextcloud' && row.http_status === 500 ? 'dependency' : 'local',
    });
  }
  confirmed.sort((a, b) => a.at - b.at || a.id - b.id);

  const actions = new Map(readFileSync(join(directory, 'actions.tsv'), 'utf8')
    .trim().split(/\r?\n/).map(line => {
      const [timestamp, action] = line.split('\t');
      return [action, Date.parse(timestamp)];
    }));
  const stopped = actions.get('stop_completed');
  const started = actions.get('start_completed');
  if (!Number.isFinite(stopped) || !Number.isFinite(started) || started < stopped) {
    throw new Error('O ensaio deve conter os instantes de paragem e arranque.');
  }

  const result = replay(confirmed, dependencies, 5000);
  const delays = Object.fromEntries(['mariadb', 'nextcloud'].map(service => {
    const serviceStopped = service === 'nextcloud' ? actions.get('nextcloud_stop_completed') ?? stopped : stopped;
    const serviceStarted = service === 'nextcloud' ? actions.get('nextcloud_start_completed') ?? started : started;
    const firstFailure = confirmed.find(event =>
      event.service === service && event.state === 'down' && event.at >= serviceStopped && event.at < serviceStarted);
    const recovery = confirmed.find(event =>
      event.service === service && event.state === 'up' && event.at >= serviceStarted);
    return [service, {
      detectionMs: firstFailure ? firstFailure.at - stopped : null,
      recoveryMs: recovery ? recovery.at - started : null,
    }];
  }));
  return {
    observations: observations.length,
    timeline: observations,
    confirmationThreshold: 2,
    correlationWindowMs: 5000,
    delays,
    ...result,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (!process.argv[2]) throw new Error('Uso: node analisar-ensaio.mjs PASTA_DO_ENSAIO');
  const { timeline, ...report } = analisarEnsaio(process.argv[2]);
  console.log(JSON.stringify(report, null, 2));
}
