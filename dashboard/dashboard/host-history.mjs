import { DatabaseSync } from 'node:sqlite';

const day = 86400000;
export const historyWindows = { '1h': [3600000, 15000], '24h': [day, 300000], '7d': [7 * day, 1800000] };

export function createHostHistory(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 1000');
  db.exec(`CREATE TABLE IF NOT EXISTS host_samples (
    ts INTEGER PRIMARY KEY, cpu REAL, ram REAL, disk REAL, temperature REAL
  ) STRICT`);
  const insert = db.prepare('INSERT OR IGNORE INTO host_samples VALUES (?, ?, ?, ?, ?)');
  const prune = db.prepare('DELETE FROM host_samples WHERE ts < ?');
  // Médias por hora, guardadas mais de um ano. As leituras completas continuam a durar oito dias.
  db.exec(`CREATE TABLE IF NOT EXISTS host_hours (hour INTEGER PRIMARY KEY, cpu REAL, ram REAL, disk REAL, temperature REAL, n INTEGER NOT NULL) STRICT`);
  const roll = db.prepare(`INSERT OR REPLACE INTO host_hours SELECT ts / 3600000 AS hour, AVG(cpu), AVG(ram), AVG(disk), AVG(temperature), COUNT(*)
    FROM host_samples WHERE ts >= ? AND ts < ? GROUP BY hour`);
  let rolled = Math.floor((db.prepare('SELECT max(hour) AS h FROM host_hours').get().h ?? 0));
  function summarise(ts) {
    const hour = Math.floor(ts / 3600000);
    if (hour - 1 <= rolled) return;
    // Só horas fechadas. A primeira vez aproveita os oito dias que já existem.
    roll.run((rolled + 1) * 3600000, hour * 3600000);
    rolled = hour - 1;
    db.prepare('DELETE FROM host_hours WHERE hour < ?').run(hour - 400 * 24);
  }
  let lastPrune = -Infinity;
  return {
    record(sample) {
      const ts = Date.parse(sample.measuredAt);
      const ram = sample.memory ? sample.memory.used / 1024 ** 3 : null;
      const disk = sample.disk ? sample.disk.free / 1024 ** 3 : null;
      if ([sample.cpuPercent, ram, disk, sample.temperature].some(Number.isFinite)) {
        insert.run(ts, sample.cpuPercent, ram, disk, sample.temperature);
      }
      summarise(ts);
      if (ts - lastPrune >= 3600000) {
        prune.run(ts - 8 * day);
        lastPrune = ts;
      }
    },
    read(window, now = Date.now()) {
      const [duration, bucket] = historyWindows[window];
      const start = Math.floor((now - duration) / bucket) * bucket;
      const rows = db.prepare(`SELECT CAST(ts / ? AS INTEGER) * ? AS time, AVG(cpu) AS cpu, AVG(ram) AS ram,
        AVG(disk) AS disk, AVG(temperature) AS temperature FROM host_samples WHERE ts >= ? AND ts <= ?
        GROUP BY time ORDER BY time`).all(bucket, bucket, now - duration, now);
      const byTime = new Map(rows.map(row => [row.time, row]));
      const points = [];
      for (let time = start; time <= now; time += bucket) {
        points.push(byTime.get(time) ?? { time, cpu: null, ram: null, disk: null, temperature: null });
      }
      return { points, bucket, captured: rows.length };
    },
    hours(days, now = Date.now()) {
      return db.prepare('SELECT hour, cpu, ram, disk, temperature, n FROM host_hours WHERE hour >= ? ORDER BY hour').all(Math.floor(now / 3600000) - days * 24);
    },
    close() { db.close(); },
  };
}

