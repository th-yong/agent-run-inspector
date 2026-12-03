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
// Empty or cut output (a slow sysctl on a loaded machine) is no reading, not 0% free: Number('') is 0, which read as
// "MEM 100%".
export const memFromLevel = (out) => (/^\s*\d+\s*$/.test(String(out ?? '')) ? Math.min(1, Math.max(0, 1 - Number(out) / 100)) : null);
const darwinUsed = () => new Promise((resolve) => {
  execFile('sysctl', ['-n', 'kern.memorystatus_level'], { timeout: 1000 }, (err, out) => resolve(err ? null : memFromLevel(out)));
});

export const HISTORY_MS = 15 * 60 * 1000;
export const MIN_GAP_MS = 1500; // several pages asking at once share one sample: CPU over even steps

/** Returns sample(since) -> { cpu (0..1, since the last sample; null on the first), cores, load: [1, 5, 15 min],
 *  mem: { total, used (0..1) }, history: [{ t, cpu, mem, load }] newer than `since` (the last 15 minutes at most:
 *  a page that comes back gets the graph it left). */
export function createSystemSampler({ cpus = () => os.cpus(), platform = process.platform, memUsed, clock = Date.now } = {}) {
  let prev = null;
  let last = null; // the latest sample (a promise while it is being taken)
  const hist = [];
  const used = memUsed ?? (platform === 'darwin' ? darwinUsed : async () => 1 - os.freemem() / os.totalmem());
  const withHistory = async (p, since) => ({ ...(await p), history: hist.filter((h) => h.t > since) });
  return function sample(since = 0) {
    if (last && clock() - last.at < MIN_GAP_MS) return withHistory(last.p, since);
    last = { at: clock(), p: take() };
    return withHistory(last.p, since);
  };
  async function take() {
    const list = cpus();
    const now = cpuTimes(list);
    const cpu = prev && now.total > prev.total ? Math.min(1, Math.max(0, 1 - (now.idle - prev.idle) / (now.total - prev.total))) : null;
    prev = now;
    const load = os.loadavg();
    const mem = { total: os.totalmem(), used: await used() };
    const t = clock();
    if (cpu !== null) hist.push({ t, cpu, mem: mem.used, load: load[0] });
    while (hist.length && hist[0].t < t - HISTORY_MS) hist.shift();
    return { t, cpu, cores: list.length, load, mem };
  }
}
