// Service mode (macOS): a LaunchAgent keeps the server running on a fixed port from login.
// The token lives in a 0600 file the server reads itself; it never goes into the plist
// (world-readable), the process arguments (visible in ps) or the log.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { configPath } from './config.js';
import { newToken } from './server/auth.js';

export const LABEL = 'io.github.th-yong.agent-run-inspector';
export const DEFAULT_PORT = 7317;
export const COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // seconds
const PASS_ENV = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME'];

const home = (env) => env.HOME || homedir();
export const serviceFile = (env) => join(dirname(configPath(env)), 'service.json');
export const plistFile = (env) => join(home(env), 'Library', 'LaunchAgents', `${LABEL}.plist`);
export const logFile = (env) => join(home(env), 'Library', 'Logs', 'agent-run-inspector.log');
/** Node's diagnostic report (JS stack, heap) when the service dies of a fatal error, e.g. out of memory. */
export const reportDir = (env) => join(home(env), 'Library', 'Logs', 'ari-reports');
export const appDir = (env) => join(home(env), 'Applications', 'Agent Run Inspector.app');
const APP_SRC = fileURLToPath(new URL('./macos/app.js', import.meta.url));
const APP_ICON = fileURLToPath(new URL('./macos/AppIcon.icns', import.meta.url));
export const APP_ID = `${LABEL}.app`;
export const LOGIN_LABEL = `${LABEL}.login`;
export const loginPlistFile = (env) => join(home(env), 'Library', 'LaunchAgents', `${LOGIN_LABEL}.plist`);

/** Opens the app at login, hidden (-g -j) and with --background: only its menu bar item shows. */
export function buildLoginPlist(app) {
  const args = ['/usr/bin/open', '-g', '-j', app, '--args', '--background'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LOGIN_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join('\n')}
  </array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`;
}

/** Registers the login item for the app (replacing an older one). Not started now: install opens the app itself. */
export async function installLoginItem({ env, app, uid = process.getuid?.(), run }) {
  writeFileSync(loginPlistFile(env), buildLoginPlist(app));
  await run('launchctl', ['bootout', `gui/${uid}/${LOGIN_LABEL}`]).catch(() => {});
  // bootstrap runs RunAtLoad right away; the app is already open by then, so open -g only keeps it in place
  await run('launchctl', ['bootstrap', `gui/${uid}`, loginPlistFile(env)]).catch(() => {});
}

/** { port, token } or null when no service was installed. */
export function loadService(env) {
  try {
    const s = JSON.parse(readFileSync(serviceFile(env), 'utf8'));
    return Number.isInteger(s.port) && typeof s.token === 'string' && s.token ? { port: s.port, token: s.token } : null;
  } catch {
    return null;
  }
}

/** Keeps an existing token (so installed apps stay signed in) and sets the port. */
export function saveService(env, port) {
  const s = { port, token: loadService(env)?.token ?? newToken() };
  const file = serviceFile(env);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(s), { mode: 0o600 });
  chmodSync(file, 0o600); // writeFileSync keeps the mode of an existing file
  return s;
}

/**
 * The `node` on PATH when it is this same binary (e.g. /opt/homebrew/bin/node), else `execPath`:
 * a versioned path like .../Cellar/node/25.1.0/bin/node breaks on the next Node upgrade.
 */
export function stableNode(env, execPath = process.execPath) {
  const real = (p) => { try { return realpathSync(p); } catch { return null; } };
  for (const d of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const p = join(d, 'node');
    if (real(p) && real(p) === real(execPath)) return p;
  }
  return execPath;
}

export const serviceUrl = (s) => `http://127.0.0.1:${s.port}/?t=${s.token}`;

const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function buildPlist({ node, cli, env }) {
  const vars = PASS_ENV.filter((k) => env[k]).map((k) => `    <key>${k}</key><string>${xml(env[k])}</string>`);
  // macOS's allocator keeps freed large blocks (file reads) resident for reuse, hundreds of MB after a big
  // session is parsed; with this it returns them to the system
  vars.push('    <key>MallocLargeCache</key><string>0</string>');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>--report-on-fatalerror</string>
    <string>--report-directory=${xml(reportDir(env))}</string>
    <string>${xml(cli)}</string>
    <string>--service</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>Crashed</key><true/></dict>
  <key>StandardOutPath</key><string>${xml(logFile(env))}</string>
  <key>StandardErrorPath</key><string>${xml(logFile(env))}</string>
  <key>EnvironmentVariables</key>
  <dict>
${vars.join('\n')}
  </dict>
</dict>
</plist>
`;
}

export class ServiceError extends Error {}
const BOOTSTRAP_TRIES = 5;

/**
 * Writes the token file and the LaunchAgent, then (re)starts it. Running it again restarts the
 * service on the current code, e.g. after an upgrade.
 * @param {{ env: object, port: number, node: string, cli: string, platform?: string, uid?: number,
 *   run: (file: string, args: string[]) => Promise<unknown> }} o
 */
export async function installService({ env, port, node, cli, platform = process.platform, uid = process.getuid?.(), run, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (platform !== 'darwin') throw new ServiceError('service: only macOS is supported for now');
  if (/[\\/]_npx[\\/]/.test(cli)) throw new ServiceError("service: install the package first (npm i -g agent-run-inspector); the npx cache is pruned");
  const s = saveService(env, port);
  mkdirSync(dirname(plistFile(env)), { recursive: true });
  mkdirSync(dirname(logFile(env)), { recursive: true });
  // a report holds the command line and the environment: only you read it
  mkdirSync(reportDir(env), { recursive: true, mode: 0o700 });
  chmodSync(reportDir(env), 0o700); // mkdir keeps an existing directory's mode
  writeFileSync(plistFile(env), buildPlist({ node, cli, env }));
  const target = `gui/${uid}/${LABEL}`;
  // bootout returns before the old instance is gone; bootstrap then fails with "5: Input/output error". Each try
  // boots out again (not loaded yet is fine), waits until launchctl no longer knows the label, then bootstraps.
  const loaded = () => run('launchctl', ['print', target]).then(() => true, () => false);
  for (let i = 1; ; i++) {
    await run('launchctl', ['bootout', target]).catch(() => {});
    for (let j = 0; j < 20 && (await loaded()); j++) await wait(500);
    try {
      await run('launchctl', ['bootstrap', `gui/${uid}`, plistFile(env)]);
      return s;
    } catch (e) {
      if (i >= BOOTSTRAP_TRIES) throw e; // "ari service update" then goes back to the old version
      await wait(i * 1000);
    }
  }
}

/**
 * Builds ~/Applications/Agent Run Inspector.app with osacompile (built into macOS; no compiler or
 * signing account): a window that signs in from service.json at each launch, with the app icon.
 * Returns the app path, or throws; the service works without it.
 */
export async function buildApp({ env, run, version }) {
  const app = appDir(env);
  const plist = join(app, 'Contents', 'Info.plist');
  // a running copy keeps the old code and version until it is quit; "is running" does not launch it
  await run('osascript', ['-e', `if application id "${APP_ID}" is running then tell application id "${APP_ID}" to quit`]).catch(() => {});
  // a busy applet can ignore quit; -a: the app is an ancestor when its own Update runs this
  await run('pkill', ['-a', '-f', `${app}/Contents/MacOS/applet`]).catch(() => {});
  rmSync(app, { recursive: true, force: true });
  mkdirSync(dirname(app), { recursive: true });
  await run('osacompile', ['-l', 'JavaScript', '-s', '-x', '-o', app, APP_SRC]); // -s stay open, -x run-only
  await run('plutil', ['-replace', 'ARIServiceFile', '-string', serviceFile(env), plist]);
  await run('plutil', ['-replace', 'CFBundleIdentifier', '-string', APP_ID, plist]);
  await run('plutil', ['-replace', 'ARINodeBin', '-string', dirname(stableNode(env)), plist]); // npm and ari for "Update"
  if (version) { // shown in Finder's Get Info and the app's About box
    await run('plutil', ['-replace', 'CFBundleShortVersionString', '-string', version, plist]);
    await run('plutil', ['-replace', 'CFBundleVersion', '-string', version, plist]);
  }
  copyFileSync(APP_ICON, join(app, 'Contents', 'Resources', 'applet.icns'));
  // macOS 27's osacompile adds Assets.car + CFBundleIconName (the stock script icon), which win over applet.icns
  rmSync(join(app, 'Contents', 'Resources', 'Assets.car'), { force: true });
  await run('plutil', ['-remove', 'CFBundleIconName', plist]).catch(() => {}); // absent on older macOS
  await run('codesign', ['--force', '--sign', '-', app]); // ad-hoc: the edits above broke osacompile's signature
  return app;
}

/** Stops the LaunchAgent and removes it, the token file and the app. Returns false if nothing was installed. */
export async function uninstallService({ env, platform = process.platform, uid = process.getuid?.(), run }) {
  if (platform !== 'darwin') throw new ServiceError('service: only macOS is supported for now');
  const had = existsSync(plistFile(env)) || existsSync(serviceFile(env)) || existsSync(appDir(env));
  await run('launchctl', ['bootout', `gui/${uid}/${LABEL}`]).catch(() => {});
  rmSync(plistFile(env), { force: true });
  rmSync(serviceFile(env), { force: true });
  await run('launchctl', ['bootout', `gui/${uid}/${LOGIN_LABEL}`]).catch(() => {});
  rmSync(loginPlistFile(env), { force: true });
  if (existsSync(appDir(env))) await run('osascript', ['-e', `if application id "${APP_ID}" is running then tell application id "${APP_ID}" to quit`]).catch(() => {});
  rmSync(appDir(env), { recursive: true, force: true });
  return had;
}
