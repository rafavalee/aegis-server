import { DatabaseSync } from 'node:sqlite';

const monitoredServices = ['nextcloud', 'mariadb'];

export function readLive(path, now = Date.now()) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 500');
    const latest = db.prepare('SELECT * FROM observations WHERE service = ? ORDER BY id DESC LIMIT 1');
    const services = monitoredServices.map(service => {
      const reading = latest.get(service);
      return { service, reading: reading ?? null, stale: !reading || now - Date.parse(reading.observed_at) > 90000 };
    });
    const timeline = db.prepare(
      "SELECT * FROM observations WHERE service IN ('nextcloud','mariadb') ORDER BY id DESC LIMIT 30",
    ).all();
    return { services, timeline, available: true };
  } finally {
    db.close();
  }
}
