import { readFile, statfs } from 'node:fs/promises';
import { Resolver } from 'node:dns/promises';
import { join } from 'node:path';
import { isIP } from 'node:net';

export function cpuCounters(text) {
  const values = /^cpu\s+(.+)$/m.exec(text)?.[1].trim().split(/\s+/).slice(0, 8).map(Number);
  if (!values || values.length < 5 || !values.every(Number.isFinite)) return null;
  return { total: values.reduce((sum, n) => sum + n, 0), idle: values[3] + values[4] };
}

export function cpuUsage(previous, current) {
  if (!previous || !current) return null;
  const elapsed = current.total - previous.total;
  const idle = current.idle - previous.idle;
  return elapsed > 0 && idle >= 0 && idle <= elapsed ? Math.round(100 * (elapsed - idle) / elapsed) : null;
}

export function memoryUsage(text) {
  const total = Number(/^MemTotal:\s+(\d+) kB/m.exec(text)?.[1]);
  const available = Number(/^MemAvailable:\s+(\d+) kB/m.exec(text)?.[1]);
  return total > 0 && available >= 0 && available <= total ? { used: (total - available) * 1024, total: total * 1024 } : null;
}

export async function probeDns(address, resolver = new Resolver({ timeout: 2000, tries: 1 })) {
  if (!isIP(address || '')) return { state: 'unknown', ms: null, detail: 'DNS por configurar' };
  const start = performance.now();
  try {
    resolver.setServers([address]);
    const answers = await resolver.resolve4('pi.hole.');
    if (!answers.length) throw new Error('Sem registo A');
    return { state: 'up', ms: Math.round(performance.now() - start), detail: answers.join(', ') };
  } catch (error) {
    return { state: 'down', ms: null, detail: error.code ?? error.message };
  }
}

export function hostSampler(directory, dnsAddress) {
  let previous = null;
  const text = name => readFile(join(directory, name), 'utf8').catch(() => '');
  return async () => {
    const [cpu, memory, rawTemp, rawUptime, disk, dns] = await Promise.all([
      text('stat'), text('meminfo'), text('temperature'), text('uptime'),
      statfs(join(directory, 'rootfs')).catch(() => null), probeDns(dnsAddress),
    ]);
    const uptime = Number(rawUptime.trim().split(/\s+/)[0]);
    const current = cpuCounters(cpu);
    const cpuPercent = cpuUsage(previous, current);
    previous = current;
    return {
      measuredAt: new Date().toISOString(), cpuPercent, memory: memoryUsage(memory),
      uptimeSeconds: uptime > 0 && Number.isFinite(uptime) ? Math.floor(uptime) : null,
      temperature: rawTemp.trim() && Number.isFinite(Number(rawTemp)) ? Number(rawTemp) / 1000 : null,
      disk: disk && disk.blocks > 0 ? { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize } : null,
      dns,
    };
  };
}

