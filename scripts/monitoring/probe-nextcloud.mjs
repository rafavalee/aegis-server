import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';

const databasePath = process.argv[2] ?? 'observations.sqlite';
async function probeNextcloud() {
  const target = process.argv[3] ?? 'http://127.0.0.1:8080/status.php';
  const observedAt = new Date().toISOString();
  const startedAt = performance.now();
  let httpStatus = null;
  let state = 'down';
  let reason = 'request_failed';

  try {
    const response = await fetch(target, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    httpStatus = response.status;
    if (!response.ok) {
      reason = 'http_error';
    } else {
      reason = 'invalid_status';
      const report = await response.json();
      if (report?.installed === false) {
        reason = 'not_installed';
      } else if (report?.maintenance === true) {
        reason = 'maintenance';
      } else if (report?.needsDbUpgrade === true) {
        reason = 'database_upgrade_required';
      } else if (report?.installed === true &&
                 report.maintenance === false &&
                 report.needsDbUpgrade === false) {
        state = 'up';
        reason = 'ready';
      }
    }
  } catch (error) {
    if (error.name === 'TimeoutError') reason = 'timeout';
  }

  const durationMs = Math.round(performance.now() - startedAt);
  return { service: 'nextcloud', observedAt, state, reason, httpStatus, durationMs };
}

function mariaDbObservation() {
  const [reason, observedAt, elapsed] = process.argv.slice(4);
  const states = {
    ready: 'up',
    container_not_running: 'down',
    query_failed: 'down',
    observer_error: 'unknown',
  };
  const durationMs = Number(elapsed);
  if (!Object.hasOwn(states, reason) || !observedAt ||
      !Number.isSafeInteger(durationMs) || durationMs < 0) {
    throw new Error('Invalid MariaDB observation');
  }
  return { service: 'mariadb', observedAt, state: states[reason], reason, httpStatus: null, durationMs };
}

const { service, observedAt, state, reason, httpStatus, durationMs } =
  process.argv[3] === '--record-mariadb' ? mariaDbObservation() : await probeNextcloud();

const db = new DatabaseSync(databasePath);
try {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS observations (
      id INTEGER PRIMARY KEY,
      service TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      state TEXT NOT NULL,
      reason TEXT NOT NULL,
      http_status INTEGER,
      duration_ms INTEGER NOT NULL
    );
  `);
  const result = db.prepare(`
    INSERT INTO observations (service, observed_at, state, reason, http_status, duration_ms)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(service, observedAt, state, reason, httpStatus, durationMs);
  console.log(JSON.stringify({
    id: result.lastInsertRowid, service, observedAt, state, reason, httpStatus, durationMs,
  }));
} finally {
  db.close();
}
