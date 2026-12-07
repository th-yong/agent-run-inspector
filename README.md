English | [한국어](README.ko.md)

# agent-run-inspector

[![CI](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/th-yong/agent-run-inspector)](LICENSE)
[![npm](https://img.shields.io/npm/v/agent-run-inspector)](https://www.npmjs.com/package/agent-run-inspector)
[![Node](https://img.shields.io/node/v/agent-run-inspector)](package.json)

A local, read-only inspector for Claude Code and Codex CLI agent runs, Orca bots included: see who called whom, what each call cost and where it failed, live, in your browser.

![Demo: Home shows this machine's load and the run "Add rate limiting to the login API" as a live flow: the orchestrator, then a planner, a backend developer and a test writer working, with their calls scrolling in the event stream; opening the run shows the agent graph as the reviewer finishes and a pull request is opened](docs/demo.webp)

## Get started

It reads the run logs Claude Code and Codex CLI already write to disk. Nothing is installed into the agents (no hooks, no proxy). You need Node 22 or newer (check with `node -v`). On a Mac without it, install it with `brew install node` ([Homebrew](https://brew.sh)) or the installer from [nodejs.org](https://nodejs.org). If `npm i -g` fails with `EACCES`, your Node came from the nodejs.org installer: use Homebrew's Node or [nvm](https://github.com/nvm-sh/nvm) rather than `sudo`.

### On a Mac: use it as an app

```sh
npm i -g agent-run-inspector
ari service install
```

That's all. **Agent Run Inspector** opens in its own window and stays in your Dock, and it starts with your Mac, so you never need the terminal again. It also puts a menu bar item up that counts running runs. Details: [The Mac app](#the-mac-app).

### Anywhere: try it once

```sh
npx agent-run-inspector
```

It opens the inspector in your browser and runs until you press Ctrl+C.

## What you see

- **Home** (the first screen, also the app name at the top left): this machine's CPU, memory and load, and how many agents are at work, each with a graph of the last 15 minutes (point at it for a value). Below, a live flow of every running session: its main agent, the agents working for it (what each is doing now) and the latest finished ones, joined by lines that move while they work; sessions that finished earlier today follow, dimmed. Beside it, an event stream of the newest calls that keeps scrolling. Home asks for these numbers only while it is on screen.

  ![Home: CPU, memory, load and agents at work with 15-minute graphs; the run "Add rate limiting to the login API" as a live flow with backend-dev and test-writer working and planner done; an event stream of their calls](docs/home.png)

  **Work | Team** beside Live flow switches between that session flow and bot-to-bot communication. Team is a timeline of the last hour with one row per bot, grouped by team in role order (with two teams or more, each under its name). Each request (handoff or question) is a bar on the row of the bot doing it, from when it was sent, labelled with its work's name ("? " first for a question) after the sender's dot: every bar of one piece of work reads the same, on every row. A request joins a work when its sender sent it while handling one of that work's messages (read from the sender's own log), or when it has the same "[project] #N"; otherwise it is a work of its own. While open it is filled in that bot's colour, runs to now with its age, and its tip pulses for a few seconds when it first shows; the asker's row says "waiting on Dev, QA" with a dotted line. Answered, it turns grey. Two bars fit on a row; a third that overlaps goes over the second, and an answered bar's words it would cross are left out whole (its card has them). Every other message (a status, a reply that answers nothing) is a faint dot on the sender's row, and a bot that received 10 or more reports in the hour says "↙ N reports". A request closes with a reply naming it, or a status from the receiver back whose subject is exactly "Re: <subject>", or when a newer request from the same sender to the same bot about the same "[tag] #N" is answered; unanswered ones expire after 24 hours. **Earlier time**: drag the lanes right, scroll sideways, or press ‹ › to move an hour at a time ("14:20–15:20 · past, frozen"); "Back to now →" returns. Only the hour you land on is read and drawn, and a past hour stays still. **Point at a bar** (or Tab to it) for its card: who asked whom, the kind, how it stands (Working, Waiting, Done), the subject and the start of the message, when it was sent and answered, and the start of the answer. **Pick a work** with a click or Enter on a bar or with its chip over the lanes: its bars get ①②… in send order and elbow lines between them, the rest dim, and its steps are told under the lanes, ending "✓ Back to Lead, done 13:59". The clicked bar's card sits beside the steps (under them in a narrow window), not over the lanes; click a step for its card. The same bar or chip again, Esc or a click on empty lane space clears it. In a past hour a time outside it says "· before this hour" or "· after this hour". Click a bot's name for its Work card, or its timeline when it has no card. Motion stops on a hidden tab and is reduced with the system's reduced-motion setting. The selected view is remembered locally. Team keys use the first word of a multiword bot name, otherwise the first two hyphen-separated pieces of its bot folder; the largest known team goes first. Old sender names stay separate under Other senders.

  ![Team view: one row per bot over the last hour, each request a labelled bar on the bot asked, made-up data](docs/screenshots/team-density-dark.png)
- **Session list**: running sessions on top, then recent ones (fold them with a click). Filter by tool (Claude Code, Codex CLI) and period (Today by default), or search by title or project. **Groups**: make one with "+ New group", then drag sessions onto it or right-click a session; pick a group to see only its sessions. Groups are kept in `~/.config/agent-run-inspector/groups.json`. Agent-team teammates and [Orca workers](#orca-bots) are folded into the run that started them instead of being listed on their own.
- **Graph**: one card per agent, from the orchestrator down. Each card shows its latest calls, status, cost, time and call count. Click a card to total that agent; "Hide finished agents" keeps only the ones still working.
- **Timeline**: every agent and call on one time axis, with turns and context compactions. Open a call to see its details.
- **Totals**: time, cost, tokens, model calls, tool calls and errors for the whole run or the selected agent.
- **Live**: new lines in the logs show up within about a second, with no reload.

## Orca bots

Orca bots are long-lived Claude Code sessions that start workers in their own worktrees and hand work to other bots. The inspector shows a bot and its workers as one run:

- **Bot badge**: a bot's session (run from `~/.orca/bots/<name>`) is marked with a gold **Bot** badge in the session list and named after the bot, and its top card in the graph reads "Bot · <name>" (the Bot tag, the bot's own colour dot, its name) instead of Orchestrator.
- **Workers under their bot**: each worker started with `orca orchestration worker-start` is a card under the bot, named by `--name` (or its workspace folder) with its `--task-title` as the task, and shows its own calls, cost and status. Its session is not listed on its own.
- **One total**: the run's time, cost and tokens include the workers. The bot keeps running while a worker does.
- **Messages between bots**: when bots on Home's live flow sent each other an `orca orchestration send` (handoff, question, status), the receiving bot's card gets a received row (↙) about the last hour: the senders' avatars, the busiest sender and "×4 · 1h", and "1 pending" (a hollow ring) for a handoff or question it has not answered yet (24 hours at most). With nothing in the last hour the row fades (only pending) or goes. Hover it for the pending and last-hour messages and the total; the card's second line reads "2 running · active 5m ago". Click it (or Tab to it and press Enter) for the messages by sender, each request with its reply when that bot's run is on screen too; Esc closes it. No lines are drawn until you point at, focus or open a bot card: then its two busiest lines show in the margin on the left (solid handoff, dashed question, dotted status; hover one for its counts) and unrelated cards fade. Each bot has its own colour, a dot before its name on the live flow, in the event stream and in the session list. Each message is also a row in the event stream ("← Lead", its kind and subject; a reply's "↑ request" scrolls to the request) and a mark on the receiving run's timeline. Read from the receiving bot's own session; a bot renamed since shows under the name it had then. `--redact` hides the subjects.
- **Activity**: a run whose workers did Orca work items gets an Activity tab next to Graph and Timeline, like the item's Activity in Orca: worker started and finished, added, moved to In progress, the bot's messages with their files (by name), linked pull requests, marked done. With a worker selected in the graph, only its items; ↗ goes back to that worker. Read from Orca's `bot-items.sqlite` with the `sqlite3` command, never written; `--redact` hides the messages.

![An Orca bot named shop-api with three workers: rate-limit and api-docs are done, login-tests is running a test; a second bot, pull-request-review, is in the session list](docs/orca-bots.png)

A worker is joined to its bot by the task id in `worker-start`'s result, so a session that only quotes the ids links nothing. Any session that starts workers this way, not only a bot, gets them folded in. Not drawn yet: Codex workers and a bot's wake-ups as separate runs.

## Options

| Option | What it does |
|---|---|
| `--port <n>` | Port to listen on (default: random free port) |
| `--open[=<where>]` | Open the address: `auto` (default; Orca tab inside Orca, else default browser), `orca`, `browser` or `none` |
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
| `ari service install` | macOS: keep it running from login (see below) |
| `ari service uninstall` | Stop and remove the service |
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

If your logs live elsewhere, for example in a per-profile folder of another app, add the folder once and it is remembered in `~/.config/agent-run-inspector/config.json`:

```sh
ari roots add ~/some/profile/projects
ari roots add --codex ~/some/codex/sessions
```

### Remote computers (SSH)

If you also run agents on another computer over SSH, add it once and its sessions join the list, each marked with that computer's name, with a Computer filter above the list; Home adds a load line per computer. If you work there through Orca, the app finds it for you: a line above the session list offers each Orca SSH target that has projects ("Show its logs" or "Not now", asked once). Or from a terminal:

```sh
ari hosts                       # your remote computers, and Orca SSH targets you have not added
ari hosts add AZURE-GPU-SERVER  # an Orca SSH target's name, a ~/.ssh/config alias or user@host[:port]
```

The inspector copies that computer's Claude Code and Codex logs to `~/.cache/agent-run-inspector/hosts/` with `rsync` over one shared `ssh` connection, every two seconds (the first time, the last 30 days or `--since`). Nothing is installed or written there; it needs `ssh` and `rsync`, not Node. ssh must sign in without asking: a key with a passphrase goes into the keychain once with `ssh-add --apple-use-keychain ~/.ssh/<key>`, and `UseKeychain yes` plus `AddKeysToAgent yes` under `Host *` in `~/.ssh/config` keep it working after a restart. A running inspector (the Mac app too) picks up `hosts add` and `hosts remove` within a few seconds. `ari hosts rename` changes the shown name; `ari hosts remove` deletes the copies.

## Opening inside Orca

Inside Orca the address opens as a new Orca browser tab (`orca tab create`). If that fails, or outside Orca, it falls back to the default browser. `--open=none` or `--no-open` only prints the address.

With the service running, the Orca plugin in [`plugin/`](plugin/README.md) shows the team in Orca's right sidebar and status bar: the Team view's bars for the last 15 minutes (earlier ones by paging), a sheet for each request, the requests still open, and a detail screen for each bot and work item.

## The Mac app

`ari service install` sets up three things:

- **A background service** that starts at login on `http://127.0.0.1:7317/` (`--port <n>` to change), so the inspector is always ready.
- **Agent Run Inspector.app** in `~/Applications`, added to the Dock (`--no-dock` to skip): its own window and Launchpad entry, signed in at every launch. It also puts an item in the menu bar (see [The menu bar](#the-menu-bar)). At login the app starts with only the menu bar item, and the window opens from the menu or the Dock. It is built on your Mac with the built-in `osacompile`, so there is nothing to download and no developer signing. If that fails, open the address in Chrome or Edge and choose Install instead.
- **A sign-in that lasts a year** for that address, so a bookmark works too. If a browser tab says "Signed out", run `ari open`.

**Updates**: the app checks the latest GitHub release every hour. When there is a newer one and npm already serves it, the menu bar panel shows an "Update to …" button and the right-click menu an "Update to …" item (otherwise "Check for Updates…"); the page header shows an "Update …" badge too, which works the same in the app window. Click one and the app installs the new version and reopens (about a minute; a failed install is tried twice more, 30 seconds apart). If that fails, it shows the commands to run: install the package again and run `ari service install` again, which restarts the service and the app on the new code. `ari service uninstall` removes the service, the app, its Dock icon and its login item. The log is `~/Library/Logs/agent-run-inspector.log`; if the service ever dies of a fatal error (out of memory), Node writes a report with its JavaScript stack to `~/Library/Logs/ari-reports/`.

### The menu bar

<img src="docs/menubar.png" width="400" alt="Menu bar panel with three running sessions by group: Shop API, where test-writer is in a Bash call; Docs site, waiting for you; and an ungrouped one thinking">

The app's mark sits in the menu bar with the number of sessions running now, so you can follow long runs while you work in other apps. The picture shows the three states a session can be in: in a tool call, waiting for you, and thinking.

- **Click** for a panel of the running sessions, grouped by your [groups](#what-you-see). The top line shows how many are running and what they have cost so far.
- Each session shows its title, project, time, cost, tokens and failed calls. A highlighted line says what it is doing now: the tool and how long it has been in it, "Thinking…" between calls, or **Waiting for you** when it asks you something. When a run has sub-agents, they are listed with a dot each (orange: working, grey: done) and how many are done.
- **Click a session** to open it in the app window. "Open Agent Run Inspector" at the bottom opens the window as it was.
- **Right-click** for a plain menu: the running sessions, Open, Check for Updates and Quit.
- The panel closes when you click anywhere else, and it does not bring the app window in front of what you are working on.
- On a Mac with a notch, the item can be hidden when the menu bar is full. Hold ⌘ and drag menu bar items to make room, or quit an app whose item you don't need.


## Security

Run logs can hold customer data and secrets, so nothing leaves your machine except what you see on screen.

- The server listens on `127.0.0.1` only.
- Each run makes a random token. The first address carries it once, then it becomes an HttpOnly, SameSite=Strict cookie and disappears from the address bar. Requests without the cookie get 401, except the web app manifest and its icons (browsers fetch them without cookies; they hold nothing about your logs). Host and Origin headers are checked.
- The service (`ari service install`) instead keeps one token in `~/.config/agent-run-inspector/service.json` (readable by you only), and its cookie lasts a year. The token is never in the LaunchAgent file, the process arguments or the log. `ari service uninstall` deletes it; installing again keeps it.
- The Orca plugin in [`plugin/`](plugin/README.md) sends the same token as `Authorization: Bearer <token>` (read from `service.json`). The header opens only `GET /api/team` and `GET /api/meta`, and only on requests without an Origin header, so a web page cannot use it; everything else still needs the cookie.
- Home's CPU, memory and load are read on this machine (Node's `os` module; on macOS, `sysctl kern.memorystatus_level` for memory) and stay on it.
- Outside requests are update checks only. The CLI asks GitHub (`api.github.com`, the latest release of this project) once an hour and prints a line in the terminal if there is a newer version. The Mac app asks the same every hour, and before it offers a newer version it checks that npm (`registry.npmjs.org`) has that version's package. Neither sends anything about you or your logs. Turn the CLI check off with `--no-update-check` or `ARI_NO_UPDATE_CHECK=1` (also off when `CI` or `NO_UPDATE_NOTIFIER` is set). Scripts and icons ship in the package and text uses the system's own fonts: no CDN, web fonts or telemetry.
- Updates install only when you press Update in the Mac app: it runs `npm i -g agent-run-inspector` (the newest release, not unreleased work) and `ari service install`, and writes what happened to `~/Library/Logs/agent-run-inspector-update.log`.
- Found a security problem? See [SECURITY.md](SECURITY.md).
- Remote computers (`ari hosts add`) are the one exception to "nothing leaves": their logs come *to* this machine over your own ssh, into `~/.cache/agent-run-inspector/hosts/`. The copies are the full logs; `--redact` hides them on screen only. ssh never asks for a password (BatchMode), and only fixed commands run there (`find`, `rsync`).
- Read-only: log files are never written or deleted. The screen never sends a file path; files are found by opaque ids and must stay inside the known log folders.

### Redaction

`--redact` (basic) hides message bodies, tool input values, tasks, commands and error text, and keeps only lengths and key names. `--redact=strict` also hides session titles, project names, branches and folder paths, for screen sharing. Use it when someone else sees your screen: a screen share, a recording or a screenshot.

## Cost

Costs are estimates, not bills. Each model call is priced from the built-in `prices.json` (USD per 1M tokens, with an `asOf` date of 2026-11-13 and a source URL per model: the Anthropic and OpenAI public pricing pages); a call on an unknown model shows tokens only and the total is marked partial. For a Claude Code run, the session total that Claude Code itself recorded ("Reported") replaces the sum when it is there, except when teammate or Orca worker sessions are part of the run, since that total leaves them out. Override or add models with `--prices <file>`, which is merged field by field over the built-in table.

## Supported scope

Claude Code (main sessions, sub-agents, agent-team teammates, Orca bots and their workers) and Codex CLI (rollout files from 0.40 to 0.166). Not included: controlling agents, hooks or proxies, remote access or accounts, other tools such as Cursor or Gemini CLI, full-text search, exporting, and alerts.

### Known limits

- Codex sub-agents are linked to their parent by timing, so the link is an estimate when several start at once.
- Sub-agents of sub-agents are rare in the logs we have seen and are drawn as plain cards on the next row.
- A Claude Code teammate is joined to its lead only when its log folder is the lead's own or one below it (for example a `.claude/worktrees/...` worktree of the lead's project). Otherwise it is listed as a session of its own. Sub-agents started by a teammate are not drawn yet.
- Every run in its own working folder (for example one Orca worktree each) is listed as its own session.
- Cost needs a known model; unknown models show tokens only.

## Development

```sh
git clone https://github.com/th-yong/agent-run-inspector.git
cd agent-run-inspector
node bin/cli.js        # or: npm link, then run ari
npm test && npm run lint
```

Without the app, `ari` prints `http://127.0.0.1:<port>/?t=<token>` and opens it; the token signs the browser in for that run only.

## Third-party assets

Brand icons come from simple-icons 15.22.0 (CC0-1.0), inlined without a dependency, and only mark which provider or service a call belongs to. Brand names and logos are trademarks of their owners; this project is not affiliated with or endorsed by them. Logos keep their owners' colors. Logos whose owners' guidelines do not allow this use (OpenAI, Google, Figma, Slack, Python, Docker, PostgreSQL, Linear, Vercel, Atlassian) are not drawn; a neutral symbol stands in. Credits (Git logo by Jason Long, CC BY 3.0; Yarn logo, CC BY 4.0), trademark notices and the per-brand guideline review are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

The code is under the [MIT License](LICENSE). The license does not cover the third-party brand names and logos.

---

If this saved you some digging, a ⭐ on [GitHub](https://github.com/th-yong/agent-run-inspector) is the whole fee.
