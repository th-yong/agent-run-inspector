English | [한국어](README.ko.md)

# agent-run-inspector

[![CI](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/th-yong/agent-run-inspector)](LICENSE)
[![npm](https://img.shields.io/npm/v/agent-run-inspector)](https://www.npmjs.com/package/agent-run-inspector)
[![Node](https://img.shields.io/node/v/agent-run-inspector)](package.json)

A local, read-only inspector for Claude Code and Codex CLI agent runs, Orca bots included: see who called whom, what each call cost and where it failed, live, in your browser.

![Demo, made-up data: Home's Work view with this machine's load, a live run and six Orca bots with their work items; a work item's card, its Activity, the bot's graph with a running worker and one call's details, the Timeline; the Team view scrolled back to earlier hours and back to now, one work picked with its steps; the Orca sidebar plugin doing the same](docs/demo.webp)

## Get started

It reads the run logs Claude Code and Codex CLI already write to disk. Nothing is installed into the agents (no hooks, no proxy). You need Node 22 or newer (`node -v`). On a Mac without it: `brew install node` ([Homebrew](https://brew.sh)) or the installer from [nodejs.org](https://nodejs.org). If `npm i -g` fails with `EACCES`, use Homebrew's Node or [nvm](https://github.com/nvm-sh/nvm) rather than `sudo`.

### On a Mac: use it as an app

```sh
npm i -g agent-run-inspector
ari service install
```

**Agent Run Inspector** opens in its own window, stays in your Dock and menu bar, and starts with your Mac. Details: [The Mac app](#the-mac-app).

### Anywhere: try it once

```sh
npx agent-run-inspector
```

It opens the inspector in your browser and runs until you press Ctrl+C.

### Updating

The Mac app offers updates itself ("Update to …" in the menu bar panel, the right-click menu and the page header). By hand, install the package again and then rebuild the service and the app on the new code:

```sh
npm i -g agent-run-inspector@latest
ari service install --no-open
```

The second command is required after every npm update: until it runs, the service and the app keep the old version (the app then offers "Rebuild App"). `--no-open` restarts them without opening the window.

## What you see

- **Home**: this machine's CPU, memory and load, and how many agents are at work, each with a 15-minute graph. Below, the **Live flow** of every running session (its main agent and the agents working for it, joined by lines that move while they work) and an event stream of the newest calls. **Work | Team** switches the live flow between sessions and [bot-to-bot work](#team-view).

  ![Home: CPU, memory, load and agents at work with 15-minute graphs; the run "Add rate limiting to the login API" as a live flow with backend-dev and test-writer working and planner done; an event stream of their calls](docs/home.png)

- **Session list**: running sessions on top, then recent ones. Filter by tool and period, search by title or project, and sort sessions into **groups** ("+ New group", then drag or right-click; kept in `~/.config/agent-run-inspector/groups.json`). Agent-team teammates and [Orca workers](#orca-bots) are folded into the run that started them.
- **Graph**: one card per agent, from the orchestrator down, with its latest calls, status, cost, time and call count. Click a card to total that agent.
- **Timeline**: every agent and call on one time axis, with turns and context compactions. Open a call for its details.
- **Totals**: time, cost, tokens, model calls, tool calls and errors for the whole run or the selected agent.
- **Live**: new log lines show up within about a second, with no reload. Each poll parses only the runs whose files changed, so a machine with dozens of running sessions stays quiet, and Home asks for its numbers only while it is on screen.

## Orca bots

Orca bots are long-lived Claude Code sessions that start workers in their own worktrees and hand work to other bots. The inspector shows a bot and its workers as one run:

- **Bot badge**: a bot's session (run from `~/.orca/bots/<name>`) gets a gold **Bot** badge and the bot's name in the session list; its top graph card reads "Bot · <name>".
- **Workers under their bot**: each worker started with `orca orchestration worker-start` is a card under the bot, named by `--name` with its `--task-title`, with its own calls, cost and status. The run's time, cost and tokens include the workers.
- **Messages between bots**: on Home's Work view a bot's card shows what it received in the last hour (senders, "×4 · 1h", "1 pending" for an unanswered handoff or question); click it for the messages by sender. Each message is also a row in the event stream and a mark on the receiving run's timeline. `--redact` hides the subjects.
- **Activity**: a run whose workers did Orca work items gets an Activity tab, like the item's Activity in Orca, read from Orca's `bot-items.sqlite` (never written).

![An Orca bot named shop-api with three workers: rate-limit and api-docs are done, login-tests is running a test; a second bot, pull-request-review, is in the session list](docs/orca-bots.png)

A link to Home with `?bot=<name>` opens the Work view with that bot's card scrolled into view and focused, once per page load; an unknown name changes nothing.

![Home's Work view opened with ?bot=Dev: the Dev bot's card has the focus ring, two requests pending from Planner and Reviewer, made-up data](docs/screenshots/readme-work-bot-dark.png)

### Team view

**Team** shows bot-to-bot work on one timeline you scroll sideways, now at the right end, one row per bot, grouped by team.

- **Bars named by work**: each request (a handoff, or a question marked "? ") is a box on the row of the bot asked, starting at the sender's dot and labelled with its work's name, so every step of one job reads the same on every row. A request joins a work when its sender sent it while handling one of that work's messages, when it has the same "[project] #N", when it answers it as "Re: …", or when one sender sent it to several bots at once. Every box is as wide as its words (at most 170 px), open or answered. Open, it is tinted in the bot's colour with a border, a tick at its right end and its age (" · 4h", in the warn colour from an hour); answered, it is grey (" · 3m" when it took a minute or more). A crowded row folds the rest into "+N", and 6 minutes or more with no message fold to a narrow "⋯14m" band. Other messages are faint dots.
- **Pick a work**: click a bar or its chip above the lanes (or press Enter on it). Its boxes are numbered ①②… and joined, the rest dim, and its steps are listed under the lanes, ending "✓ Back to Lead, done 13:59", beside the clicked box's card. The same bar or chip again, Esc or a click on empty lane space clears it.
- **Hover cards**: point at a bar (or Tab to it) for its card: who asked whom, how it stands (Working, Waiting, Done), the subject, the start of the message and of the answer, and when it was sent and answered.
- **Earlier time**: scroll sideways, drag the lanes, ‹ › or ← → ("13:52–14:52 · past"); End or "Back to now →" returns, and only the right end is live. Earlier hours are read an hour at a time as you near the left end, and at most 3 hours are kept.

A request closes with a reply naming it or a "Re: <subject>" status back; unanswered ones expire after 24 hours. Click a bot's name for its Work card.

![Team view, made-up data: one row per bot over the last hour, requests as boxes named by their work; one work is picked, its boxes numbered and joined, and its steps listed under the lanes](docs/screenshots/readme-team-dark.png)

### Orca sidebar plugin

The plugin in [`plugin/`](plugin/README.md) puts the Team view in Orca's right sidebar and status bar ("3 working · ○2 pending"): one continuous timeline with now at the right, one row per bot; scroll sideways (‹ ›, a drag) for earlier hours. Open requests are boxes as wide as their words, like answered ones. Tap a box to pick its work and see its steps and card in a sheet; a bot's name opens what it is on.

It needs Agent Run Inspector running as the service. When it isn't running or isn't installed, the panel shows an **Install ARI** card with the two commands it would run (`npm i -g agent-run-inspector`, then `ari service install --no-open`). Nothing runs until you press it; it never uses `sudo`, and Copy gives you the commands to run yourself.

<img src="docs/screenshots/plugin-60m-320-dark.png" width="320" alt="Orca sidebar plugin, made-up data: a demo team on one timeline, one row per bot, open requests as tinted boxes and listed below"> <img src="docs/screenshots/plugin-install-idle-dark.png" width="320" alt="The plugin's Install ARI card: Agent Run Inspector isn't running, with the two commands it runs and Copy">

The plugin is submitted to Orca's community catalog: [orca.dev/plugins/th-yong/agent-run-inspector](https://orca.dev/plugins/th-yong/agent-run-inspector). Once it is listed there, install it from Orca's plugin catalog. Until then, load it from a clone of this repository as described in [`plugin/README.md`](plugin/README.md#develop).

## Options

| Option | What it does |
|---|---|
| `--port <n>` | Port to listen on (default: random free port) |
| `--open[=<where>]` | Open the address: `auto` (default; an Orca tab inside Orca, else the default browser), `orca`, `browser` or `none` |
| `--no-open` | Only print the address (same as `--open=none`) |
| `--root <dir>` | Extra Claude Code projects folder (repeatable) |
| `--codex-root <dir>` | Extra Codex sessions folder (repeatable) |
| `--source <name>` | `claude`, `codex` or `all` (default: `all`) |
| `--since <age>` | Only runs newer than this, e.g. `24h`, `7d`, `30d` |
| `--redact[=strict]` | Hide message bodies (`strict`: hide more) |
| `--prices <file>` | Price table that overrides the built-in one |
| `--session <id>` | Open this session directly |
| `--no-update-check` | Do not check npm for a newer version |
| `-v, --version` | Print the version |
| `-h, --help` | Show the help |
| `ari roots list` | Show the log folders in use |
| `ari roots add <dir>` | Remember a Claude Code folder (`--codex` for Codex) |
| `ari roots remove <dir>` | Forget a remembered folder |
| `ari service install` | macOS: keep it running from login (see [The Mac app](#the-mac-app)); run again after an update |
| `ari service uninstall` | Stop and remove the service, the app and its Dock icon |
| `--no-dock` | With `service install`: do not add the app to the Dock |
| `ari open` | Open the running service in the browser |
| `ari hosts` | List remote computers, and Orca SSH targets not added yet |
| `ari hosts add <name>` | See a remote computer's logs too (see [Remote computers](#remote-computers-ssh)) |
| `ari hosts rename <name> <new>` | Change the name shown for it |
| `ari hosts remove <name>` | Stop and delete its copied logs |

## Finding your logs

| Tool | Default folder |
|---|---|
| Claude Code | `$CLAUDE_CONFIG_DIR/projects` if set, else `~/.claude/projects` |
| Codex CLI | `$CODEX_HOME/sessions` if set, else `~/.codex/sessions` |

If your logs live elsewhere, add the folder once and it is remembered in `~/.config/agent-run-inspector/config.json`:

```sh
ari roots add ~/some/profile/projects
ari roots add --codex ~/some/codex/sessions
```

### Remote computers (SSH)

If you also run agents on another computer over SSH, add it once and its sessions join the list, marked with that computer's name; Home adds a load line per computer. Orca SSH targets with projects are offered above the session list ("Show its logs" or "Not now"). Or from a terminal:

```sh
ari hosts                       # your remote computers, and Orca SSH targets you have not added
ari hosts add AZURE-GPU-SERVER  # an Orca SSH target's name, a ~/.ssh/config alias or user@host[:port]
```

The inspector copies that computer's logs to `~/.cache/agent-run-inspector/hosts/` with `rsync` over one shared `ssh` connection every two seconds. Nothing is installed there; it needs `ssh` and `rsync`, not Node. ssh must sign in without asking: add a key with a passphrase to the keychain once with `ssh-add --apple-use-keychain ~/.ssh/<key>`, and keep `UseKeychain yes` and `AddKeysToAgent yes` under `Host *` in `~/.ssh/config`.

## The Mac app

`ari service install` sets up three things:

- **A background service** that starts at login on `http://127.0.0.1:7317/` (`--port <n>` to change).
- **Agent Run Inspector.app** in `~/Applications`, added to the Dock (`--no-dock` to skip), with a menu bar item. At login it starts with only the menu bar item. It is built on your Mac with the built-in `osacompile`: nothing to download, no developer signing.
- **A sign-in that lasts a year** for that address, so a bookmark works too. If a tab says "Signed out", run `ari open`.

**Updates**: the app checks the latest GitHub release every hour and, once npm serves it, offers "Update to …"; it installs the new version and reopens (about a minute). If npm was updated without `ari service install`, it offers "Rebuild App" instead. To update by hand, see [Updating](#updating). `ari service uninstall` removes the service, the app, its Dock icon and its login item. The log is `~/Library/Logs/agent-run-inspector.log`.

### The menu bar

<img src="docs/menubar.png" width="400" alt="Menu bar panel with three running sessions by group: Shop API, where test-writer is in a Bash call; Docs site, waiting for you; and an ungrouped one thinking">

The menu bar item counts the sessions running now. Click it for a panel of them, grouped by your groups, each with what it is doing now (a tool call, "Thinking…" or **Waiting for you**), its cost and its sub-agents; click a session to open it in the app window. Right-click for a plain menu: the running sessions, Open, Check for Updates and Quit.

## Security

Run logs can hold customer data and secrets, so nothing leaves your machine except what you see on screen.

- The server listens on `127.0.0.1` only. Each run makes a random token that becomes an HttpOnly, SameSite=Strict cookie; requests without it get 401. Host and Origin headers are checked.
- The service keeps one token in `~/.config/agent-run-inspector/service.json` (readable by you only), never in the LaunchAgent file, the process arguments or the log. The Orca plugin sends it as `Authorization: Bearer <token>`, which opens only `GET /api/team`, `GET /api/meta` and `GET /api/system`, and only on requests without an Origin header.
- Outside requests are update checks only: GitHub's latest release of this project once an hour, and npm before the app offers a version. Turn the CLI check off with `--no-update-check` or `ARI_NO_UPDATE_CHECK=1`. No CDN, web fonts or telemetry.
- Updates install only when you press Update (or run the commands yourself); the log is `~/Library/Logs/agent-run-inspector-update.log`.
- Remote computers are the one exception: their logs come *to* this machine over your own ssh. Only fixed commands run there (`find`, `rsync`).
- Read-only: log files are never written or deleted. Files are found by opaque ids and must stay inside the known log folders.
- Found a security problem? See [SECURITY.md](SECURITY.md).

### Redaction

`--redact` hides message bodies, tool input values, tasks, commands and error text, keeping only lengths and key names. `--redact=strict` also hides session titles, project names, branches and folder paths, for screen sharing.

## Cost

Costs are estimates, not bills. Each model call is priced from the built-in `prices.json` (USD per 1M tokens, dated, with a source URL per model); a call on an unknown model shows tokens only and the total is marked partial. For a Claude Code run, the total Claude Code itself recorded replaces the sum, except when teammate or Orca worker sessions are part of the run. Override or add models with `--prices <file>`.

## Supported scope

Claude Code (main sessions, sub-agents, agent-team teammates, Orca bots and their workers) and Codex CLI (rollout files from 0.40 to 0.166). Not included: controlling agents, hooks or proxies, remote access or accounts, other tools such as Cursor or Gemini CLI, full-text search, exporting, and alerts.

### Known limits

- Codex sub-agents are linked to their parent by timing, so the link is an estimate when several start at once.
- A Claude Code teammate is joined to its lead only when its log folder is the lead's own or one below it; otherwise it is a session of its own.
- Every run in its own working folder (for example one Orca worktree each) is listed as its own session.
- Codex workers and a bot's wake-ups are not drawn as separate runs yet.

## Development

```sh
git clone https://github.com/th-yong/agent-run-inspector.git
cd agent-run-inspector
node bin/cli.js        # or: npm link, then run ari
npm test && npm run lint
```

`node scripts/preview-team.js` serves Home's Team and Work views on made-up data, for screenshots and review.

## Third-party assets

Brand icons come from simple-icons 15.22.0 (CC0-1.0), inlined without a dependency, and only mark which provider or service a call belongs to. Brand names and logos are trademarks of their owners; this project is not affiliated with or endorsed by them. Logos whose owners' guidelines do not allow this use are not drawn; a neutral symbol stands in. Credits, trademark notices and the per-brand guideline review are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

The code is under the [MIT License](LICENSE). The license does not cover the third-party brand names and logos.

---

If this saved you some digging, a ⭐ on [GitHub](https://github.com/th-yong/agent-run-inspector) is the whole fee.
