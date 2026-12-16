# Agent Run Inspector Team (Orca plugin)

Shows your Orca bots in Orca's right sidebar and status bar, from a running [Agent Run Inspector](../README.md) (ARI): the Team view's swimlanes shrunk to the sidebar. One row per bot, time left to right on one continuous strip (as in the Team view), now at its right end. Each request is a box on the row of the bot it went to, labelled with its work's name (every box of one piece of work reads the same; the sender is the dot at its start), as wide as its 8 px words, at most 120 px in a 320 px panel and wider with the panel, up to the Team view's 170 px, whether it is answered or open: its width says nothing of how long it took. Answered, it is grey (" · 3m" when it took a minute or more); open, it is tinted in that bot's colour with a border (dashed for a question), a tick inside its right end and its age (" · 4h", in the warn colour from an hour; when the name is cut, the age goes first). The name column is as wide as the longest bot name. The layout is the Team view's own (`lane-layout.js`); only the window, the font and the box sizes differ. A row too crowded for its two lanes folds the rest into "+N", which a tap lists in the sheet; 6 minutes or more with no message fold to a narrow "⋯8m" band. A tap on a box picks its work: its boxes are numbered ①②… and joined, the rest dim, and the sheet lists its steps over the tapped box's card (a step's row swaps the card). The asker's row says "waiting on …" while now is in view; a tap on it picks that work and scrolls to its box. Other messages (a status, a reply that answers nothing) are not drawn; the Team view in ARI shows them as dots. Scroll sideways (a trackpad, a mouse drag, ‹ ›, or ← → on the lanes) for earlier time; "Now →" or End comes back. The header says what is in view ("13:52–now · live", "13:52–14:52"). Earlier hours come from ARI an hour at a time as you near the left end, at most 3 are kept, and the left end says "Loading…", "Couldn't load · Retry" or, at ARI's first record, "Start". With two teams or more each team's name stands over its rows, which leave it out ("Lead" under DEMO); the open list is grouped the same way.

Under the summary, three tiles show this computer's load as ARI Home measures it: CPU, MEM and LOAD, each with its number ("23%", "61%", "8.2") and a grey graph of the last 15 minutes. From a 1-minute load of 20, only the LOAD tile (its label, number and graph) turns the warn colour, and its graph shows a dashed line at 20. The tiles shrink with the panel; below about 200 px MEM goes. A tap (or Enter) opens a sheet over the panel: CPU, memory and load over the last 15 minutes on one time axis, one pointer shared by all three (move over them, or ← → on them), the load graph's dashed line at 20, and the bots, "Bots · 1 working · 1 waiting · 4 idle", each with its state (the tool it is in, "waiting on Dev", or idle); a bot opens its detail. × or Esc closes it. ARI before 0.33.7 has no such data for the plugin: the tiles are not shown.

A tap on a box (or Enter on it) opens a sheet under the lanes: who asked whom, how it stands, the start of its message and of its answer, and "Open in Agent Run Inspector ↗", which opens the run it arrived in, in your browser. The requests still open are listed under the lanes, two lines each (ARI 0.33.9+): the work's name and its age, then where it stands now, "Reviewer · waiting: merge · via Dev" (working, waiting on a bot, waiting on you, unread), read by ARI from the handoffs, the receiver's work item and its run. A request whose receiver went quiet for 30 minutes without a reply folds under "Likely done N" at the bottom. A row opens the same sheet and scrolls to its box. A bot's name opens its detail (what it is on, its work items, its last hour), and a work item its own.

At the right end the strip follows now, laid out again every 5 s, and an open box's tick pulses while its bot's agent runs. Scrolled back, nothing moves under the pointer; reduced motion and a hidden panel don't move either. Orca closes the panel's page when another sidebar tab is shown.

Needs ARI 0.27.0 or later running as a service (`ari service install`, macOS).

## What it can reach

Orca's approval screen lists only `storage:own` (the last team, shown while ARI is off, and the paired version whose "Update available" line you dismissed with ×; nothing else, no browser storage). The plugin also runs a Node worker, and that worker does these things outside Orca:

1. Reads `~/.config/agent-run-inspector/service.json` (`$XDG_CONFIG_HOME/agent-run-inspector/service.json` when that is set): ARI's port and token. The token stays in the worker's memory. It is never logged, stored, or sent to the panel, except in the one-time sign-in link a press on "Open" hands to your browser.
2. Sends `GET /api/team`, `GET /api/team?from=&to=` (an hour) when you scroll to earlier time, `GET /api/system?since=0` (this computer's CPU, memory and load average over the last 15 minutes, which ARI samples on the request) only while the panel is open and shown (and, to tell an old ARI from a wrong token, `GET /api/meta`) to that port on `127.0.0.1`, with the token as `Authorization: Bearer`. The load is shown in the panel and kept in memory only: never stored, never sent anywhere else.

3. To find npm and ari: looks along its PATH (files only). When neither is there and ARI isn't running, the card's first showing in the panel asks your login shell once (`$SHELL -lc`, a fixed `command -v npm` and `command -v ari`, 5 s at most); "Check again" asks it again. That lookup only reads; npm and ari never run before a press.
4. Only after a press on "Install ARI" or "Try again": runs `npm i -g --ignore-scripts agent-run-inspector@0.33.11` (skipped when `ari` is installed), then `ari service install --no-open --no-dock`, each by absolute path with fixed arguments, no shell and no sudo, at most 3 min and 1 min. The version is exact: this release's ARI, the same repo commit (`ARI_VERSION` in `src/text.ts`; a test fails when it isn't the repo's `package.json` version), never `latest`. ARI has no dependencies and no install scripts, so `--ignore-scripts` changes nothing in it. `--no-dock` leaves your Dock alone (no `com.apple.dock` edit, no `killall Dock`). Their output is redacted (tokens, the sign-in link, your home folder) before the panel shows its last 4 lines.
5. Only after a press on "Copy": runs `/usr/bin/pbcopy` with those commands.

Beyond what those commands do themselves (npm reaches its registry): no other files, no other network, and no install before a press.

## What "Install ARI" leaves on your Mac

The install card says this too, under the commands. These stay when you remove the plugin from Orca; the plugin itself writes none of them, the two commands above do:

- npm's global `agent-run-inspector` package, with its `ari` and `agent-run-inspector` commands.
- Two LaunchAgents, started at each login: `~/Library/LaunchAgents/io.github.th-yong.agent-run-inspector.plist` (the ARI server on `127.0.0.1`) and `~/Library/LaunchAgents/io.github.th-yong.agent-run-inspector.login.plist` (opens the app hidden, in the menu bar).
- `~/Applications/Agent Run Inspector.app`, built on your Mac with `osacompile` and ad-hoc signed.
- `~/.config/agent-run-inspector/service.json` (`$XDG_CONFIG_HOME/agent-run-inspector/` when set): the port and token, mode 0600.
- `~/Library/Logs/agent-run-inspector.log`, and `~/Library/Logs/ari-reports/` for a crash report.

To remove them:

```sh
ari service uninstall                 # stops the server; removes both LaunchAgents, service.json and the app
npm uninstall -g agent-run-inspector  # the ari command
rm -rf ~/Library/Logs/agent-run-inspector.log ~/Library/Logs/ari-reports   # the log, if you want it gone too
```

## States

| ARI | Panel | Status bar |
|---|---|---|
| Running | The team, its requests on one timeline | `3 working · ○2 pending` (`· Needs you` when one does) |
| Not answering (2 s) | "Agent Run Inspector isn't running" with "Install ARI" and the commands it runs, the last team dimmed | `ARI off` |
| No `service.json` | "Agent Run Inspector isn't installed" with "Install ARI" and the commands it runs | `ARI not installed` |
| Token refused twice | "Can't sign in to Agent Run Inspector" | `ARI sign-in` |
| Older than 0.27.0 | "Update Agent Run Inspector to 0.27.0+" | `ARI update` |
| 0.27.0 or newer, older than the paired version (`ARI_VERSION`) | The team, under one quiet line "Update available: 0.30.1 → 0.33.11" (yours → the paired one). "Show" opens the two commands to copy (the same as "Install ARI": `npm i -g --ignore-scripts agent-run-inspector@<ARI_VERSION>`, then `ari service install --no-open --no-dock`); nothing runs them for you. × hides it until the next paired version | As running |

After a press the same card shows the run: the step (1/2, 2/2), a bar and the last 4 output lines; then "✓ Connected" for 1.5 s and the team, or where it failed and why, with "Try again" and Copy (on a permission error Copy comes first: run the commands in your terminal; the plugin never elevates or changes npm's prefix). When neither npm nor ari is found it says so, with the commands, Copy and "Check again".

It asks every 15 s while the panel is open and every 2 min otherwise (for the status bar; no `/api/system` then, and none while the panel's page is hidden); while ARI does not answer, after 10 s, 30 s, then every 60 s. Pressing the status bar item shows or hides the right sidebar (Orca has no command that opens one plugin's panel).

## Develop

```sh
cd plugin
orca plugin validate . --json
orca plugin test . --json     # worker tests start a fake ARI on a random port
orca plugin dev watch .       # loads it into Orca (asks for approval)
```

The panel is an HTML page (`src/panel.html`, `panel.ts`, `panel.css`); what it shows is `src/view.ts`, tested in Node. Its bar layout `src/lane-layout.js` and its strip of hours `src/team-strip.js` are ARI's `web/lane-layout.js` and `web/team-strip.js`, copied: edit those and run `npm run plugin:copy` at the repo root (a test fails when they differ).

The catalog images (`assets/icon.png`, `cover.webp` and the six screenshots) come from `bash scripts/plugin-store/make.sh` at the repo root: the panel on `src/fake.ts` at 3× in Designer's frames (needs `aside`, Pillow and `rsvg-convert`).

`orca plugin test` and `check` run the real worker, which reads your real `service.json` unless you set `XDG_CONFIG_HOME` to another folder first.
