export const HELP = `Usage: ari [options]
       ari roots <list|add|remove> [--codex] [dir]
       ari service <install|uninstall> [--port <n>]
       ari open
       ari hosts [add <name> | rename <name> <new> | remove <name>]

Local, read-only inspector for Claude Code and Codex CLI agent runs.

Options:
  --port <n>            Port to listen on (default: random free port)
  --open[=<where>]      Open the address: auto (default; Orca tab inside Orca,
                        else default browser), orca, browser or none
  --no-open             Only print the address (same as --open=none)
  --root <dir>          Extra Claude Code projects folder (repeatable)
  --codex-root <dir>    Extra Codex sessions folder (repeatable)
  --source <name>       claude | codex | all (default: all)
  --since <age>         Only runs newer than this, e.g. 24h, 7d, 30d
  --redact[=strict]     Hide message bodies (strict: hide more)
  --prices <file>       Price table that overrides the built-in one
  --session <id>        Open this session directly
  --no-update-check     Do not check npm for a newer version (once an hour)
  -v, --version         Print the version
  -h, --help            Show this help

Commands:
  roots list            Show the log folders in use
  roots add <dir>       Remember a Claude Code folder (--codex for Codex)
  roots remove <dir>    Forget a remembered folder
  service install       macOS: keep the inspector running from login on a fixed
                        port (default 7317) with a lasting sign-in, and build
                        Agent Run Inspector.app (Dock, menu bar item, opens at
                        login); run again after an upgrade to restart it
  service uninstall     Stop it and remove it (and the app and its Dock icon)
  --no-dock             With service install: do not add the app to the Dock
  open                  Open the running service in the browser (signs in again)
  hosts                 List remote computers, and Orca SSH targets not added yet
  hosts add <name>      See a remote computer's logs too: an Orca SSH target's
                        name, a ~/.ssh/config alias or user@host[:port]
                        (copies its logs to this computer over ssh)
  hosts rename <name> <new>   Change the name shown for it
  hosts remove <name>   Stop and delete its copied logs
`;

export const MSG = {
  hostsUsage: 'Usage: ari hosts [add <name> | rename <name> <new> | remove <name>]',
  hostsNone: 'No remote computers. Add one with: ari hosts add <name>',
  hostLine: (h) => `${h.name}  ${h.where ?? '(target not found)'}  ${[h.roots.claude && 'Claude Code', h.roots.codex && 'Codex'].filter(Boolean).join(', ') || 'no logs'}`,
  hostCandidatesHead: 'Orca SSH targets with projects (add with: ari hosts add <name>):',
  hostCandidate: (t, where) => `  ${t.label}  ${where}  ${t.projects} project${t.projects === 1 ? '' : 's'}`,
  hostUnknown: (n) => `Error: "${n}" is not an Orca SSH target, and not a valid ssh alias or user@host[:port]`,
  hostNotFound: (n) => `No remote computer named "${n}". See: ari hosts`,
  hostConnecting: (w) => `Connecting to ${w}...`,
  hostAdded: (name, roots) => `Added ${name}: ${roots}. Its logs show up in the inspector within a few seconds (it copies them to this computer).`,
  hostSame: (name) => `That computer is already added as "${name}".`,
  hostNoLogs: (name) => `${name} has no Claude Code or Codex logs (~/.claude/projects, ~/.codex/sessions). Not added.`,
  hostNoRsync: (name) => `${name} has no rsync. Install it there (e.g. apt install rsync), then run this again.`,
  hostRenamed: (a, b) => `Renamed ${a} to ${b}.`,
  hostRemoved: (name) => `Removed ${name} and its copied logs.`,
  hostBadName: 'Error: a name is 1-60 characters',
  hostFailed: (kind, dest, err, cmd = `ssh ${dest}`) => ({
    'host-key-unknown': `This computer has not connected to ${dest} before. Run "${cmd}" once in a terminal and confirm its fingerprint, then try again.`,
    'host-key-changed': `${dest}'s host key has CHANGED since you last connected. That can mean someone is intercepting the connection. Check with the server's owner before fixing ~/.ssh/known_hosts.`,
    auth: `ssh could not sign in to ${dest} without asking. If your key has a passphrase, store it in the keychain once: ssh-add --apple-use-keychain ~/.ssh/<key>, and so it still works after a restart, add "UseKeychain yes" and "AddKeysToAgent yes" under "Host *" in ~/.ssh/config. Otherwise check that your key is in the server's ~/.ssh/authorized_keys.`,
    unreachable: `Could not reach ${dest} (network, VPN or the server is off).`,
    'no-local-tool': 'ssh or rsync is missing on this computer.',
    'control-path': 'The ssh connection socket path is too long. Set XDG_CONFIG_HOME to a shorter folder.',
  }[kind] ?? `ssh to ${dest} failed:\n${err}`),
  unknownOption: (m) => `Error: ${m}`,
  badValue: (flag, hint) => `Error: invalid value for ${flag} (${hint})`,
  conflictOpen: 'Error: --open and --no-open cannot be used together',
  updateAvailable: (cur, next) => `Update available: ${cur} -> ${next}. Run "npm i -g agent-run-inspector" (then "ari service install" if you use the Mac app), or "npx agent-run-inspector".`,
  untitledSession: 'Untitled session',
  toolFailed: 'Tool call failed',
  agentFailed: 'Agent call failed',
  orcaBranchHelper: 'Branch name',
  mainAgent: 'Main agent',
  badPrices: (m) => `Error: ${m}`,
  unknownCommand: (c) => `Error: unknown command "${c}"`,
  appBuilt: (p) => `App: ${p} (Dock, Launchpad, Spotlight; its menu bar item shows running runs)`,
  appFailed: 'Could not build the app; open the address in Chrome or Edge and choose Install instead.',
  dockAdded: 'Added to the Dock (skip with --no-dock).',
  dockRemoved: 'Removed from the Dock.',
  serviceUsage: 'Usage: ari service <install|uninstall> [--port <n>]',
  serviceNone: 'No service is installed. Run "ari service install" first.',
  serviceRemoved: 'Service stopped and removed.',
  serviceFailed: (m) => `Error: launchctl failed: ${m}`,
  star: 'If it helps, a GitHub star helps it back: https://github.com/th-yong/agent-run-inspector',
  serviceInstalled: (url, log) => `Service running at ${url} (starts at login). Log: ${log}\nOpen it any time with "ari open".`,
  serviceStarted: (url) => `Service listening on ${url}`,
  rootsUsage: 'Usage: ari roots <list|add|remove> [--codex] [dir]',
  rootsNeedDir: 'Error: a folder is required',
  notADirectory: (p) => `Error: not a directory: ${p}`,
  rootAdded: (p) => `Added: ${p}`,
  rootExists: (p) => `Already listed: ${p}`,
  rootRemoved: (p) => `Removed: ${p}`,
  rootNotFound: (p) => `Not in the list: ${p}`,
  rootsNone: 'No log folders found. Add one with: ari roots add <dir>',
  rootLine: (kind, p, how) => `${kind.padEnd(7)} ${p}  (${how})`,
  badConfig: (p) => `Error: cannot read config file ${p}`,
  noRoots: 'No run logs found. Pass --root <dir>, or run: ari roots add <dir>',
  unknownFormat: 'Unknown format',
  codexSession: 'Codex session',
  hidden: '(hidden)',
  remote: 'Remote',
  charsHidden: (n) => `(${n.toLocaleString('en-US')} chars hidden)`,
  noWebUi: 'The web UI is not part of this build. The JSON API is available under /api/.',
  portInUse: (p) => `Error: port ${p} is already in use. Try another with --port, or omit it to pick a free one.`,
  portDenied: (p) => `Error: no permission to listen on port ${p}. Try another with --port.`
};
