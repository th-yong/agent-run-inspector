// This machine's load for the Home screen: CPU, memory, load average. Nothing about it leaves the machine.
// Sampled only when asked (GET /api/system), so no timer runs while nobody looks.
import os from 'node:os';
import { execFile } from 'node:child_process';

const cpuTimes = (cpus) => cpus.reduce((a, c) => {
  const t = c.times;
  a.idle += t.idle;
  a.total += t.user + t.nice + t.sys + t.idle + t.irq;
  return a;
}, { idle: 0, total: 0 });

// macOS counts cached files as used memory (os.freemem() is near zero on a busy Mac); the kernel's own
// "free" level is what Activity Monitor's memory pressure reflects.
const darwinUsed = () => new Promise((resolve) => {
  execFile('sysctl', ['-n', 'kern.memorystatus_level'], { timeout: 1000 }, (err, out) => {
    const free = Number(String(out).trim());
    resolve(err || !Number.isFinite(free) ? null : Math.min(1, Math.max(0, 1 - free / 100)));
  });
});

/** Returns sample() -> { cpu (0..1, since the last sample; null on the first), cores, load: [1, 5, 15 min], mem: { total, used (0..1) } }. */
export function createSystemSampler({ cpus = () => os.cpus(), platform = process.platform, memUsed } = {}) {
  let prev = null;
  const used = memUsed ?? (platform === 'darwin' ? darwinUsed : async () => 1 - os.freemem() / os.totalmem());
  return async function sample() {
    const list = cpus();
    const now = cpuTimes(list);
    const cpu = prev && now.total > prev.total ? Math.min(1, Math.max(0, 1 - (now.idle - prev.idle) / (now.total - prev.total))) : null;
    prev = now;
    return { cpu, cores: list.length, load: os.loadavg(), mem: { total: os.totalmem(), used: await used() } };
  };
}
