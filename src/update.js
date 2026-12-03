// "Update" from the Mac app: `ari service update <version> --from <current> [--url <path>]`, started by the app
// (src/macos/app.js). Installs exactly that version, restarts the service on it and waits until the service
// answers with it; on any failure it goes back to the version it came from. Then it reopens the app on the screen
// it showed, with a notice (relaunch.json, read by the app at launch).
// It closes the app with pkill -a: run from the app's own Update, the app is this process's ancestor, and macOS
// pkill skips ancestors by default (man pkill). It checks that the app is gone and that the reopened one started.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const PKG = 'agent-run-inspector';
export const VERSION_RE = /^\d+\.\d+\.\d+$/;
export const RELAUNCH_MAX_AGE_MS = 10 * 60 * 1000; // the app ignores an older relaunch.json
export const EXIT_ROLLED_BACK = 3; // the update failed and was handled (rolled back, the app says so)

export const relaunchFile = (serviceFile) => join(dirname(serviceFile), 'relaunch.json');

/** The screen to come back to: path, query and hash of a page of this app, never the sign-in token. */
export function safePath(u) {
  if (typeof u !== 'string' || !u.startsWith('/') || u.startsWith('//')) return null;
  let url;
  try { url = new URL(u, 'http://127.0.0.1'); } catch { return null; }
  if (url.origin !== 'http://127.0.0.1') return null;
  url.searchParams.delete('t');
  return url.pathname + url.search + url.hash;
}

/** Polls `fetchVersion` until it returns `want`; false after `timeoutMs`. */
export async function waitForVersion({ want, fetchVersion, sleep, now, timeoutMs = 30000, everyMs = 1000 }) {
  const end = now() + timeoutMs;
  for (;;) {
    let v = null;
    try { v = await fetchVersion(); } catch { /* not up yet */ }
    if (v === want) return true;
    if (now() >= end) return false;
    await sleep(everyMs);
  }
}

/** The version the running service reports (GET /api/meta, signed in with the service token). */
export async function serviceVersion(svc, fetchImpl = fetch) {
  const base = `http://127.0.0.1:${svc.port}`;
  const r = await fetchImpl(`${base}/?t=${encodeURIComponent(svc.token)}`, { redirect: 'manual' });
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
  const m = await fetchImpl(`${base}/api/meta`, { headers: { cookie, accept: 'application/json' } });
  return m.ok ? (await m.json()).version ?? null : null;
}

/**
 * Closes the app (it may be this process's ancestor: pkill -a), waits until it is gone, calls `beforeOpen`, opens
 * it and checks that it started; tries `tries` times. Returns true when the app runs.
 */
export async function relaunchApp({ app, run, sleep, log, beforeOpen = () => {}, tries = 3 }) {
  const applet = `${app}/Contents/MacOS/applet`;
  const running = () => run('pgrep', ['-a', '-f', applet]).then(() => true, () => false); // exit 1: none
  await run('pkill', ['-a', '-f', applet]).catch(() => {});
  for (let i = 0; i < 40 && (await running()); i++) await sleep(250);
  // only now: a copy started meanwhile (the login item, at "ari service install") would read the file and be closed
  beforeOpen();
  for (let n = 1; n <= tries; n++) {
    await run('open', [app]).catch((e) => log(`open failed: ${e.message}`));
    for (let i = 0; i < 20; i++) {
      if (await running()) return true;
      await sleep(500);
    }
    log(`the app did not start (try ${n})`);
  }
  return false;
}

/**
 * The whole update. `run(file, args)` resolves with stdout or rejects; npm and ari are found on PATH.
 * @returns {Promise<{ ok: boolean, version: string, wanted: string }>} `version`: what is installed at the end
 */
export async function runUpdate({ version, from, url, app, run, fetchVersion, writeRelaunch, sleep, now = Date.now, log, tries = 3, retryMs = 30000 }) {
  if (!VERSION_RE.test(version) || !VERSION_RE.test(from)) throw new Error('update: versions must look like 1.2.3');
  const installed = async () => {
    const out = await run('npm', ['ls', '-g', PKG, '--json', '--depth=0']).catch((e) => e.stdout ?? '{}');
    try { return JSON.parse(out).dependencies?.[PKG]?.version ?? null; } catch { return null; }
  };
  const step = async (v, n) => {
    for (let i = 1; ; i++) {
      try {
        // the exact version, with fresh registry data: a bare "npm i -g" right after a release can get the old one
        await run('npm', ['i', '-g', `${PKG}@${v}`, '--prefer-online']);
        break;
      } catch (e) {
        log(`npm install ${v} failed (try ${i}): ${String(e.stderr || e.message).trim()}`);
        if (i >= n) throw e;
        await sleep(retryMs);
      }
    }
    const got = await installed();
    if (got !== v) throw new Error(`npm reports ${got ?? 'nothing'} installed, not ${v}`);
    await run('ari', ['service', 'install', '--no-open']); // the newly installed ari: restarts the service, rebuilds the app
    if (!(await waitForVersion({ want: v, fetchVersion, sleep, now }))) throw new Error(`the service did not answer as ${v} within 30 s`);
  };
  let result;
  try {
    log(`updating ${from} -> ${version}`);
    await step(version, tries);
    result = { ok: true, version, wanted: version };
  } catch (e) {
    log(`update to ${version} failed: ${e.message}; going back to ${from}`);
    try {
      await step(from, 1);
    } catch (e2) {
      log(`going back to ${from} failed too: ${e2.message}`);
    }
    result = { ok: false, version: (await installed()) ?? from, wanted: version };
  }
  const relaunch = { ...result, ...(safePath(url) ? { url: safePath(url) } : {}), at: now() };
  log((await relaunchApp({ app, run, sleep, log, beforeOpen: () => writeRelaunch(relaunch) })) ? 'app reopened' : 'the app did not reopen');
  log(result.ok ? `updated to ${version}` : `still on ${result.version}`);
  return result;
}

/** Writes relaunch.json (owner-only: it holds the screen the user had open). */
export function writeRelaunchFile(file, data) {
  writeFileSync(file, `${JSON.stringify(data)}\n`, { mode: 0o600 });
}
