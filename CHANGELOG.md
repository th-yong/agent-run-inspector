# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.33.16] - 2026-12-16

### Fixed

- Dark session rows and Work cards show the official white OpenAI mark without a background. Local sessions reserve the same icon space so their details line up with other rows.
- Orca workspace names refresh asynchronously without blocking the event loop while SQLite runs.
- Orca plugin 0.7.16: Install ARI installs `agent-run-inspector@0.33.16` (`ARI_VERSION`).

## [0.33.14] - 2026-12-16

### Fixed

- Claude Code and Codex runs dispatched by Orca show the workspace display name instead of the worker preamble. If the name is unavailable, ARI uses the task brief’s first line, then the original prompt’s first line. Redaction hides worker titles.
- Orca plugin 0.7.14: Install ARI installs `agent-run-inspector@0.33.14` (`ARI_VERSION`).

## [0.33.13] - 2026-12-16

### Changed

- Session rows and Work cards show OpenAI and Google Gemini logos instead of initials. Provider logos and the empty circle for unknown providers now have accessible names. Recognized providers without bundled art still use initials.

- Orca plugin 0.7.13: Install ARI installs `agent-run-inspector@0.33.13` (`ARI_VERSION`).

## [0.33.12] - 2026-12-16

### Changed

- OPEN rows and Team cards show the linked item title, falling back to the first request in the handoff chain and then the current subject. The request details still show the message subject.
- Orca plugin 0.7.12: Install ARI installs `agent-run-inspector@0.33.12` (`ARI_VERSION`).

## [0.33.11] - 2026-12-16

### Fixed

- Session rows and Work cards now show text badges for OpenAI (OA) and Google (G) instead of omitting the provider or showing an empty circle. The badges have accessible provider names. Until the first model arrives, Home uses the session source. An unrecognized model still gets the neutral circle on cards.

- Orca plugin 0.7.11: Install ARI installs `agent-run-inspector@0.33.11` (`ARI_VERSION`).

## [0.33.10] - 2026-12-16

### Fixed

- Finishing an older work item while handling a new request no longer closes that request. The receiver must have touched exactly one of its own items, created no earlier than the start of the turn.
- The header counts the same open requests as OPEN, including a request whose item is done but whose handoff chain is still open.
- Orca plugin 0.7.10 installs `agent-run-inspector@0.33.10`.

## [0.33.9] - 2026-12-16

### Added

- Open requests say where they stand now. ARI reads it once on the server from what it already reads on this Mac (no new network call, no GitHub): `/api/team` and the Team view's requests carry `stage: { kind, bot, label, since, source }`, kind `unread`, `working`, `waiting-bot`, `waiting-owner`, `likely-done` or `done`. The first rule that holds wins:
  1. A reply or the closing rules as before (a requestId reply, an exact "Re:" status, superseded, 24 h).
  2. The chain: a handoff the receiver sent while handling it (the messageId its send printed, else the same receiver and exact subject within ±2 min). The stage is that of the newest open handoff down the chain ("Reviewer · waiting: merge · via Dev"). When every handoff down the chain has closed, rules 3 and 4 decide.
  3. The receiver's own Orca work item that its turn made or touched (`bot item add`, `set`, `done`, `comment`, `link` print `item N · …`; read-only from `bot-items.sqlite`). In progress or Planned reads "working", Waiting reads "waiting: <the start of its note>", Needs you reads "waiting on you". Done or Canceled closes the request (`closeBy: 'item'`), with no reply needed. A turn that touched two or more of the receiver's items, or only other bots' items, links none.
  4. The receiver's turn: "unread" until its agent answers, "working" while that turn runs, "quiet 12m" once it ended, and "Likely done" after 30 minutes quiet with no reply.
- Orca plugin (0.7.9): each open row has two lines. Line 1 is the work's name and its age; line 2 is the glyph, "<bot now> · <stage>", then a dim " · via <previous holder>" or " · from <sender>". Only "working" (run) and "waiting on you" (warn) take colour. Likely-done requests fold under "Likely done N" (▸/▾) at the bottom of OPEN, as faded rows reading "<bot> · quiet 42m, no reply". In the lanes a likely-done box keeps a closed box's size, unfilled, with a dashed edge, and its asker's row no longer says "waiting on …" for it. An older ARI (no `stage`) gets the one-line row as before.
- Team view: a request's card puts "Now at Reviewer · waiting: merge" in place of the status word, with one line of evidence ("since 14:20 · Reviewer item “…” Waiting"). A chain lists its steps, numbered, with the current step the only ink row. The footer says what the stage came from ("stage from: chain + item"). A likely-done box keeps a closed box's size, unfilled, with a dashed edge.

### Changed

- "Install ARI" installs `agent-run-inspector@0.33.9` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.8] - 2026-12-16

### Fixed

- Orca plugin (0.7.8): in the load sheet, the LOAD value turns the warn colour from 20, as the LOAD tile does (the value it reads: now, or at the pointer).
- Orca plugin: a LOAD of 100 or more ("100.0") fits its tile at panel widths of about 204–226 px. The tile numbers are 16 px but never wider than the tile (`min(16px, 32cqi)`), so they shrink a little only where they would be cut; the graphs stay, and MEM still goes only below about 200 px.
- Orca plugin: closing the load sheet with the pointer (× or the scrim) puts focus back on the tiles without the focus ring; closing it with Esc, Enter or Space shows the ring as before.

### Changed

- "Install ARI" installs `agent-run-inspector@0.33.8` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.7] - 2026-12-09

### Added

- Orca plugin (0.7.7): this computer's load in the sidebar. Three tiles under the summary, CPU, MEM and LOAD, in one button: each a 10 px mono label, a 16 px mono number ("23%", "8.2") and a grey graph of the last 15 minutes as wide as the tile. From a 1-minute load of 20 only the LOAD tile turns the warn colour (label, number, graph) and its graph shows a dashed line at 20. The tiles shrink with the panel and keep their graphs; below a panel of about 200 px MEM goes and two tiles remain. A tap or Enter opens a sheet over a 55% scrim: "This computer · last 15 min", CPU, MEM and LOAD (1 min) graphs on one time axis with one shared pointer (pointer or ← →), a dashed line at 20 on LOAD, and "Bots · 1 working · 1 waiting · 4 idle" with each bot's state (working: its agent runs, with the tool it is in; waiting on whom; anything else idle); a bot opens its detail; × or Esc closes it and focus goes back to the tiles. The bot counts are only in the sheet (owner's decision); per-agent process CPU and RAM are not in this version.
- Orca plugin: the worker asks `GET /api/system?since=0` on the same 15 s as `/api/team`, only while a panel holds a watch; a hidden panel page lets go of its watch, so a closed or hidden panel makes no `/api/system` request. An ARI that refuses it (before 0.33.7: 401) or answers in another shape: no line, nothing else changes.

### Changed

- Server: the plugin's `Authorization: Bearer` header now also opens `GET /api/system` (read-only, as `/api/team` and `/api/meta`; any other method still needs the cookie).
- "Install ARI" installs `agent-run-inspector@0.33.7` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.6] - 2026-12-09

### Added

- Orca plugin (0.7.6): when ARI is 0.27.0 or newer but older than the version the plugin pairs with (`ARI_VERSION`), the team still shows, under one quiet line: "Update available: 0.30.1 → 0.33.6" (11 px, muted, no fill or accent, one line at 320 px; when the line would overflow, measured, "available" goes first). "Show" (`aria-expanded`) opens the same commands and Copy as the install card, `npm i -g --ignore-scripts agent-run-inspector@0.33.6` then `ari service install --no-open --no-dock`; no button runs them. × ("Dismiss update notice", 24 px) hides it, leaves focus on the summary, until the paired version changes; the worker keeps that in `storage:own` (key `dismissed`), the panel uses no browser storage. Below 0.27.0 the blocking "Update Agent Run Inspector to 0.27.0+" box is unchanged. Versions are compared as semver (a prerelease before its release; anything else shows no notice).
- Orca plugin: the made-up team (`plugin/src/fake.ts`) reports `ARI_VERSION`, so screenshots show no notice.
- "Install ARI" installs `agent-run-inspector@0.33.6` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.5] - 2026-12-09

### Changed

- Orca plugin (0.7.5): the catalog images, with Designer's follow-ups from 0.33.4. Screenshot 7's line ("Its current step, its work items and what it sent or got in the last hour.") is on one line, and its ← button is shot without a focus ring. Screenshot 4 and the cover say "○2 pending", the two asks the open list shows (the harness's demo counts only; the panel is unchanged). Screenshot 2's "Folded time" note points at the "⋯25m" fold label on the axis. Screenshot 3 starts on a row line, the top of the Dev row. Screenshot 6 shows the new pinned version.
- "Install ARI" installs `agent-run-inspector@0.33.5` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.4] - 2026-12-09

### Changed

- Orca plugin (0.7.4): a new catalog page, from Designer's draft. The plugin has an icon (`assets/icon.png`, 512 px: three boxes on two lanes, closed, open handoff, open question, with a dotted "now" line). The cover (`assets/cover.webp`, 1600×1000) says "Your bots' day, on one timeline." with a legend of the box kinds, and six screenshots (1920×1200) say what each part does: the lanes with notes (waiting on, open question, +N, open handoff, folded time), a tapped box's sheet, the status line and the open list, scrolling back in light at 790 px, the install card in dark and light, and a bot's detail. The panel in them is the harness on made-up data (`plugin/src/fake.ts`), drawn at 3×, not enlarged; `scripts/plugin-store/make.sh` makes them all again.
- Orca plugin: its catalog line is "See which bot is doing what, who asked whom, and what is still waiting, on one timeline in Orca's sidebar." The screenshots no longer carry a `theme`, so both themes see all six; `assets/screenshot-light.webp` is gone (the light panel is screenshot 4).
- "Install ARI" installs `agent-run-inspector@0.33.4` (`ARI_VERSION`, kept equal to `package.json`'s).

## [0.33.3] - 2026-12-09

### Security

- Orca plugin (0.7.3), for the Orca community directory's review (#166): "Install ARI" installs one exact version, this release's, never npm's `latest`: `npm i -g --ignore-scripts agent-run-inspector@0.33.3`. The version is `ARI_VERSION` in `plugin/src/text.ts`; a root test fails when it (or the one in `plugin/README.md`) isn't `package.json`'s, so a release can't forget it. `--ignore-scripts` changes nothing in ARI (no dependencies, no install scripts).
- Orca plugin: its service step is `ari service install --no-open --no-dock`: a press never edits `com.apple.dock` or restarts the Dock.
- Orca plugin: the install card (before a press, after a failure, and without Node) and `plugin/README.md` say what the install leaves outside Orca, kept when the plugin is removed: the two LaunchAgents, `~/Applications/Agent Run Inspector.app`, `~/.config/agent-run-inspector/service.json`, `~/Library/Logs/agent-run-inspector.log` (and `ari-reports/`), and how to remove them (`ari service uninstall`, `npm uninstall -g agent-run-inspector`).

### Changed

- Orca plugin: the card's commands (and the running step's label, now the exact command) wrap at their spaces, under themselves past the "$ ", clear of Copy: at 320 px the longer npm line was cut, scrolling sideways, or split as "agent-" / "inspector".
- Orca plugin: the card's note is in `--mute` (4.6:1 light, 5.7:1 dark; `--dim` was 2.7:1 and 3.5:1), still 11 px, and split into a lead line, one path a line in mono (breaking only after a `/` or a `.`, an extension kept with its name, never at a hyphen), then the two remove commands.
- Orca plugin: `docs/screenshots/plugin-install-{idle,failed,nonode,running}-dark.png` are re-shot; `plugin-install-missing-{dark,light}.png` are new (the card at 2×).

## [0.33.2] - 2026-12-08

### Changed

- Orca plugin (0.7.2): the loaded range's left-end words ("Start", "Loading…", "Couldn't load · Retry") show only while they are whole in view. Scrolled so they would start left of it (the cover at 320 px read "art"), only the line stays. A focused Retry stays alone and whole, pinned at the view's left edge (Enter still works), never with a cut "'t load ·" before it. The same goes for a time or a fold's "⋯41m" cut by the view's left edge (it read "m"). `axisKeep`'s 40 px rule is unchanged.
- Orca plugin: the row lines run from the strip's left edge, through the blank left of "Start" too (790 px left them out there).
- Orca plugin: the cover and light screenshot (`assets/cover.webp`, `assets/screenshot-light.webp`) and `docs/screenshots/plugin-60m-*` are re-shot.

## [0.33.1] - 2026-12-08

### Changed

- Orca plugin (0.7.1): a box's words are measured in their font (canvas `measureText`, cached: 8 px, 500, an open box's 650), as the Team view's are since 0.33.0, instead of 4.5 px a character. A box is as wide as its words really are, and the label boxes that decide which words give way use the same widths. Without a canvas (the Node tests) it is still 4.5 px a character; the 300–800 px width sweep runs both ways, with a fixed per-letter table standing in for the canvas. A box shrunk near now keeps at least 38 px (was 36): 8 px letters measure ~4.9 px, and at 36 a short name like "#157" was cut to "#1…".
- Orca plugin: a "+N" keeps 4 px from a box on its lane (it was 3, and its dashed border read as touching: the cover's Reviewer row, "Load" against "+1"). `lane-layout.js` takes it as an optional `moreGap` (default 3), so the Team view's layout is unchanged (its golden fixture too). The sweep now also checks that no box overlaps another and every "+N" is 4 px from the boxes beside it.
- Orca plugin: a fold's "⋯25m" over the axis keeps the 40 px gap (start to start) from a clock label that times keep from one another; before, at 790 px it nearly touched "16:40". `axisKeep` takes it as an optional third argument (default 0), so the Team view's axis is unchanged.
- Orca plugin: the cover and light screenshot (`assets/cover.webp`, `assets/screenshot-light.webp`) and `docs/screenshots/plugin-60m-*` are re-shot.

## [0.33.0] - 2026-12-08

### Changed

- Orca plugin (0.7.0): the sidebar's Team panel is one continuous timeline too, like the Team view since 0.32.0. Scroll sideways (a trackpad, a mouse drag, ‹ ›, ← → by half a view on the lanes); End or "Now →" returns. Only the right end is live: it follows now, laid out again every 5 s; scrolled back, nothing moves when new requests arrive. The header says the visible range ("13:52–now · live"; scrolled back "13:52–14:52", without the Team view's "· past", for space; the date only on another day). Clock labels fall on round times (5 to 60 minutes, at least 80 px apart), and midnight is a full-height line with the date.
- Orca plugin: earlier hours come from `GET /api/team?from=&to=` (the worker's `team.window`), an hour at a time, once the scroll comes within half a view of the loaded range's left end: one fetch at a time, never the same hour twice at once, at most 3 hours kept (the far one out of view is dropped and fetched again when scrolled back to). Joining an hour keeps what is in view in place. The left end says "Loading…", "Couldn't load · Retry" or "Start" (‹ off). The loaded hours are laid out as one axis with the Team view's own `web/team-strip.js`, now copied byte for byte to `plugin/src/team-strip.js` like `lane-layout.js` (`npm run plugin:copy` copies both, a test checks both). `team-strip.js` no longer imports `bot-calls.js`: it keeps its own hour and 24-hour expiry, which a test keeps equal to `bot-calls.js`'s.
- Orca plugin: the live part keeps every poll since the earliest loaded hour's seam, merged by id (the newest wins), so a request answered after the seam stays drawn after ARI's last hour has slid past it.
- Orca plugin: an open request is a box as wide as its words, at most the panel's clamp (120 px at 320, up to 170), not a bar stretched to now. It is tinted 18% in its bot's colour with a 1 px border (dashed for a question), has a 2×9 px tick inside its right end (pulsing while its bot is at work; still with reduced motion or scrolled back), and its age after the name (" · 4h"), in the warn colour from an hour. When the name is cut, the age goes first. Too near now for its width, it starts earlier rather than being squeezed. "waiting on X" has no dashed line to now; it shows while now is in view, and a tap (or Enter) picks that work and scrolls to its box. An open-list row scrolls to its box too, loading earlier hours until it is in.
- Team view: a box's words are measured in their font (canvas `measureText`, cached) instead of 6.4 px a character, so an open box whose name and age fit in 170 px keeps its age ("? Check focus order · 6m"). `lane-layout.js` takes the measurer as an optional `measure` argument (and `textW`/`fitText` an optional third/fourth one); without it the layout is the same as before (the recorded 0.29.1 golden hours are unchanged). The plugin keeps its 4.5 px-a-character estimate.
- Team view and plugin: "Start of history" ("Start" in the plugin) is in the muted text colour, like "Loading…", not the dimmer one.
- `lane-layout.js`: a request with `win` gets a picked box's rules without a number (never folded into "+N", never shrunk, the closed boxes beside it cut). The plugin sets it on open boxes: on the 320 px strip a word-wide open box near now would otherwise fold into a crowd's "+N". The Team view doesn't set it, so its layout is unchanged.
- `lane-layout.js`: a `win` box never sits under a "+N" (one folded before it moves left of it, the closed boxes it then crosses cut, or into it when left a dot) and never goes over an earlier `win` box (it takes the other lane when that one is clear there). A "+N" never ends past the strip's right end (now): before, at 320 px the panel drew a "+1" made of a box near now back over the "Load" box beside it; now that box joins it. A test sweeps the panel from 300 to 800 px, with zero to two hours loaded, for no "+N" over a box and every open box whole. The Team view's layout is unchanged (its golden fixture).
- Orca plugin: narrowing the panel while live keeps it live (a scroll event before the resize's layout no longer stops following), and a "+N" made of a box near now stays inside the strip.
- Orca plugin: the cover and light screenshot (`assets/cover.webp`, `assets/screenshot-light.webp`) and `docs/screenshots/plugin-60m-*` are re-shot: open requests are boxes now.

## [0.32.0] - 2026-12-08

### Changed

- Team view: one continuous timeline instead of hour pages. Scroll sideways (wheel, trackpad, a mouse drag, ‹ ›, ← → by half a view), and End or "Back to now →" returns. Only the right end is live: it follows now once a second; scrolled back, no timer runs and nothing under the pointer moves when new requests arrive. The header says the visible range: "13:52–now · live", "13:52–14:52 · past", with the date on another day and across midnight. Clock labels fall on round times (5, 10, 15, 30 or 60 minutes, at least 80 px apart), and midnight is a full-height line with the date ("Dec 9").
- Team view: earlier hours still come from `GET /api/team?from=&to=`, an hour at a time. The hour before is asked for once, when the scroll comes within half a view of the loaded range's left end; one fetch at a time, never the same hour twice at once. At most 3 hours are kept; the far one out of view is dropped with its boxes and fetched again when scrolled back to. Only the live hour is refreshed. Joining an hour keeps every box in view where it was (the scroll is corrected by the width added). The loaded range's left end shows "Loading 12:00–13:00…", "Couldn't load 12:00–13:00 · Retry", or "Start of history" (‹ off).
- Team view: the loaded hours are laid out as one axis (`web/team-strip.js`): 6-minute folds, lanes, pushes and "+N" run across an hour's seam, an idle stretch over a seam is one fold, and a request in two hours is drawn once, as the newest hour has it. The axis is a fixed px per minute of activity (the view's width an hour), so an hour joined before keeps the times after it in place. Only boxes within half a view of the visible range are drawn.
- Team view: an open request is a box as wide as its words, at most 170 px, like an answered one, not a bar stretched to now. It is tinted 18% in its bot's colour with a 1 px border (dashed for a question), has a tick inside its right end (pulsing while its bot is at work; still with reduced motion or scrolled back), and its age after the name (" · 4h"), in the warn colour from an hour. When the label is cut, the age goes first. Too near now for its width, it starts earlier (its send time is in its card) rather than being squeezed.
- Team view: "waiting on X" on the asker's row is text only (no dashed line to now), shown while now is in view; clicking it (or Enter) picks that work and scrolls to its open box. An open work's chip scrolls to its box too; for an ask sent before the loaded hours (open for hours), the hours before load one by one until its box is in. A failed hour is asked for again only by Retry, which has a focus ring and keeps focus while the hour loads (on success focus goes to the lanes). Gliding back to now, the header already says live. The chips are the visible range's works, with every open one loaded first.
- `web/lane-layout.js` is unchanged, so the Orca plugin's copy and its layout are too; the plugin follows in its own release.

## [0.31.1] - 2026-12-08

### Changed

- Orca plugin (0.6.1): the cover and light screenshot (`assets/cover.webp`, `assets/screenshot-light.webp`) are re-shot with English made-up work names ("Sidebar", "Load", "Review #150", "Axis labels", "Release check", "? Version label", "#157", "UI"), so every box on them reads whole at 320 px but "Axis labe…" (one letter). Same shot as 0.6.0: the 320 px panel drawn at 5×, 1600×1000, from the pager to Dev's row line. `docs/screenshots/plugin-60m-*` are re-shot on the same names.

## [0.31.0] - 2026-12-08

### Added

- Orca plugin (0.6.0): "Install ARI" in the sidebar. When Agent Run Inspector isn't running or isn't installed, the card over the lanes offers "Install ARI" and shows, under it, the two commands it runs: `npm i -g agent-run-inspector`, then `ari service install --no-open` (only the second when `ari` is already installed). npm and ari never run before the press. The commands are fixed argument arrays run by absolute path, never through a shell and never with sudo. npm and ari are looked for on the worker's PATH (files only); when neither is there, the card's first showing asks the login shell once with a fixed, read-only `command -v` (`$SHELL -lc`, 5 s, for nvm, Volta and Homebrew), so "Node.js and npm weren't found" shows before any press. That lookup runs the user's login profile (`.zprofile`, `.profile`) once, as detection. Each command runs in its own process group: a step past its limit gets SIGTERM for the whole group (npm's children too), then SIGKILL after 3 s, and "Try again" stays locked until none of it is left. Right before installing it asks ARI once more; if ARI answers (a few polls missed), the card goes to connected instead of installing over it.
- Orca plugin: the card has five states in one place. Not running shows "Install ARI" and the commands with Copy. Installing shows the step (1/2, 2/2), a 3 px bar and the last 4 output lines, with the button locked; a panel opened again mid-run shows the same. Failed shows the step, the cause in one line (no permission for global npm installs, npm registry unreachable, a step past its limit of 3 min for npm or 1 min for the service, either command failing, or ARI not answering within 30 s), the last 4 output lines, "Try again" and Copy. Node/npm missing shows the commands with Copy and "Check again", which only looks again. Connected shows "✓ Connected to Agent Run Inspector" for 1.5 s before the team draws.
- Orca plugin: on a permission error it never elevates or changes npm's prefix: Copy comes first and "Try again" is the quiet outline button. Output is redacted before the panel sees it: colour codes, ARI's token and the sign-in link's `t=`, Bearer and npm tokens, and the home folder (`~`). Copy runs `/usr/bin/pbcopy` with the commands.

### Changed

- Orca plugin: "Agent Run Inspector isn't installed" (no `service.json`) is now that card, in place of the centred text and README link.

## [0.30.1] - 2026-12-08

### Fixed

- Home and the Orca plugin's Team panel (GET /api/live, GET /api/team): a poll parses only the runs whose files changed. What a poll reads of each run (its agents, newest calls, tasks, Orca workers, mail and sends) is kept per run until a file of it changes, apart from the 32 parsed runs the server keeps. Before, with more than about 24 runs running, each poll parsed every one of them again, twice, because they did not all fit. The answers are byte for byte the same; a run that is deleted leaves the cache at the next listing, and the cache holds at most 200 runs (past that, the one used least recently is dropped and parsed again when next asked for).
- A parsed run that has been quiet past the 10-minute running window is parsed once more, so it no longer stays "running" in Home and Team while its parse is cached.

## [0.30.0] - 2026-12-08

### Changed

- Orca plugin (0.5.0): the sidebar shows the last hour, the same window as the Team view, instead of 15 minutes. ‹ › and a drag page by an hour ("Last 60 min · live", "15:15–16:15 · past").
- Orca plugin: a bar's work name is 8 px (was 10.5 px), and so is a "+N". A closed box's width now follows the panel's width W: at most round(120 × W / 320) px, from 96 px up to the Team view's 170 px (120 px at 320, 170 px from about 453 px). The push before a box goes into "+N" is round(30 × W / 320) px, from 30 px up to the Team view's 60 px (from about 640 px). Rows are 30 px (was 36). The name column is as wide as the longest bot name and its dot (56–110 px), not a fixed 76 px, and the time gets the rest. A resized panel is drawn again once it rests (120 ms), the same for a live window and an earlier one.
- Orca plugin: the bars use the Team view's layout rules from 0.29.1 too (`lane-layout.js` with `keep` and the picked step's `mark`): no closed box is left only its dot, an open bar keeps its words, and the picked work's boxes get room first. Only the window, the font, the box and drift widths and the shortest box differ, as arguments. The Team view's bars are unchanged; a test compares them with 0.29.1's.
- Orca plugin: its card and page in Orca have a preview image: `cover` in `orca-plugin.json` (`assets/cover.webp`, 1600×1000 WEBP, dark), and `screenshots` with the same shot in dark and light (`theme`). It is the 320 px panel on made-up data, drawn at 5×: the pager, the axis and five whole rows, the crop ending on a row line.

### Fixed

- Orca plugin: after a step picked from a "+N" list, Esc, ×, Enter or a click on its bar clears the pick and focus goes to the "+N" the step folds back into, as in the Team view since 0.29.1. Before, focus fell to the page.
- Orca plugin: a closed box on the upper lane of a bot that waits ("waiting on …") keeps its words. At the 30 px rows the "waiting on" text's box reached into the upper lane, and the box's label was dropped (a 107 px box at 453 px showed only its dot).
- Orca plugin and Team view (`lane-layout.js`): an open bar after a "+N" fits its words to the "+N" as drawn (as wide as its "+N" text), not the 30 px the "+N" held while boxes were placed. With a long bot name at 320 px Dev's open work said nothing; it now says "Team…". The Team view's bars on the recorded 0.29.1 hours are unchanged.
- Orca plugin: an open "+N" list stays open, with focus in it, when the panel is resized: it follows its requests to the "+N" that holds them at the new width. Before, it closed and focus fell to the page.
- Orca plugin: an open bar at now stays inside the panel. It is at least 10 px wide (its sender's dot and a little), ending at the right edge; before, a just-sent request was a 3 px bar whose dot stuck out past the edge. `lane-layout.js` takes this as `openW` (the Team view keeps 3, its output unchanged), and an open bar never starts past `right - openW`.
- Orca plugin: "waiting on …" has no box behind it; a `--bg` stroke behind its letters keeps it readable, and the folded bands show around it. It may take 150 px (was 90) before it is cut ("waiting on Designer" whole at 790 px).

## [0.29.2] - 2026-12-08

### Added

- Home: `?bot=<name>` (the Orca plugin's link) opens on the Work view, scrolls that bot's card into view and focuses it with the focus ring, once per page load (not again on Back from a run). The parameter stays in the address while the view refreshes; later refreshes leave focus alone. An unknown name changes nothing and the page stays at the top. Opening a run from Home drops it.

## [0.29.1] - 2026-12-08

### Fixed

- Team view: at 420 px no closed box is left only its dot. A box shrunk near now keeps 3 characters and "…" (44 px at least); a box at now with both lanes full goes into the row's "+N" instead of over the older box; an open bar or a picked box that would start over a lane's boxes starts after each one's first few characters and any "+N"; a box that would still be left a dot joins the "+N" on its lane (or becomes one); a box pushed toward now that would land back over its lane's "+N" goes into it. An open bar right after a "+N" keeps its words: the "+N" moves left, the box before it keeping a few characters, and open work takes the free lane with more room for its words. Open words left of a bar stop half a character earlier, so they no longer touch the box before them.
- Team view: a "+N" shows every picked step it holds ("+4 ③④", each once, in order), its box as wide as that, and each step's connector ends there. Before, only the first picked step in it showed.
- Team view (server-side grouping, `worksOf`): a "Re:" request with no turn to go by joins the work it answers: the newest earlier request its sender got with the same subject once "Re:" goes, from its receiver first (exact, never a similar subject). The turn it was sent in still wins (a messageId, then the send matched by receiver and subject), and that match now compares subjects with "Re:" aside. Before, a reply sent as a handoff in a later turn was a work and a chip of its own.
- Team view: the picked work's boxes get room first. With a work picked, its closed boxes are not folded into "+N" (unless one would be left only its dot) or shrunk, and the closed boxes beside them are cut instead; a picked open bar's words cut the boxes under them too. At 760 px a picked step's words show whole (up to the 170 px box). Open work still keeps its label: when a picked box (or the "+N" after it) leaves an open bar no room, the picked box keeps only a few characters and the "+N" moves left, so the open label shows cut with "…" instead of a bare dot.
- Team view: a step picked from a "+N" list folds back into it when the pick clears, and focus now goes to that "+N" box (Esc, Enter on the bar, or a click). Before, focus fell to the page.
- The Orca plugin is unchanged: `lane-layout.js` takes these as a `keep` option and a request's `mark`, which only the Team view passes (the plugin's copy stays byte-identical).

## [0.29.0] - 2026-12-07

### Changed

- Team view and Orca plugin (0.4.0): a box's width comes from its words, not how long the request took. A closed request is its sender's dot and its work's name, at most 170 px (plugin 96 px) and cut with "…" past that, with a faint " · 3m" when it took a minute or more; only an open request still runs to now, so a long bar means work still going. A box starts at its send time, on the row's second lane when the first is taken there; with both taken it is pushed right by up to 60 px (plugin 30 px), and past that it goes into one "+N" box on that row. A click or Enter on "+N" lists those requests in the card (plugin: the sheet), and a row there picks its work. Since 0.28.0 most real requests, answered within a minute, were a few pixels wide in an hour and showed as dots.
- Team view and Orca plugin: a stretch of 6 minutes or more with no message folds to a 28 px band with "⋯14m" over it, and the time that has messages gets the width. A clock time stands at the start of each active stretch, "now" at the right end. Every position (boxes, dots, "waiting on", the picked work's connectors, a past window) goes through one function in `lane-layout.js`. An open bar runs through a fold to now.
- Team view: one sender's request with the same subject to several bots within 2 minutes is one work, after the existing joins (sent while handling, the same "[project] #N"). Its chip says how many bots it went to ("부하 기준 다시 변경: 20 · →5"), its boxes share one step number when picked, and the story tells the step on one line ("② 14:31 · Lead → Planner, Designer, Reviewer, Dev, QA"); the plugin's sheet does the same. Before, a broadcast to five bots was five works and five chips.
- Team view and Orca plugin: chips, boxes and the story drop a leading "Re:" and "[project]" and shorten owner/repo#N to #N ("리뷰: owner/repo#156" reads "리뷰 #156"). One function (`cleanTitle`) names works on the server and in both views; the plugin also cleans names from an older ARI. With two projects or more in the window each chip ends with its project, faint. A chip is at most 230 px and its name is cut there, its "→5" kept.

### Fixed

- Orca plugin: the back button's 26 px size no longer applies to each bar's opaque backing (both were `.back`), which left small squares over the row below. Open work always wins: its words may go left of it over closed boxes (not a "+N"), and a closed box under the bar or its words is cut with "…" instead of losing its words. A closed box at now whose lane is full moves to the other lane at its full width; with both full it takes its width and the older box there is cut. A box another one wins over keeps its start and a few characters (cut with …), and the open words and a box at now stop before them, so a box is never under an open bar's words.
- Team view and Orca plugin: a connector passes behind an open bar's words left of it (an opaque backing) and behind a dimmed "+N" (its box stays opaque; only its border and text fade).
- Team view and Orca plugin: after a pick from a "+N" list, focus goes to the request's bar or its "+N" box, so Esc works. Each "+N" row shows its request's own subject, with the work's name after it, faint, when it differs; the picked work's step leads the list in bold with its number. A "+N" holding a step of the picked work stays at full strength with the number ("+4 ③"), and the connector ends there.
- Team view and Orca plugin: the axis keeps "now", then times 40 px apart, then a fold's "⋯8m" only where nothing else is. Team view: under 560 px it takes the plugin's measures (a 96 px name column with the name only, boxes 96 px, 30 px drift). Two chips with one name each add the sender, faint.

## [0.28.2] - 2026-12-07

### Fixed

- Team view and Orca plugin (0.3.2): a picked work's connectors no longer strike through bar text. A line starts on the earlier bar's edge (its right end, or its top or bottom edge when it is still open under the next step) and lands on the later bar's top or bottom edge just inside its left end, never inside a bar and clear of a label written left of the bar. Every bar has an opaque backing, dimmed bars included, and so does "waiting on …", so a line that crosses another row passes behind them. Since 0.28.0 a line could start in the middle of a still-open bar and cross its words.
- Orca plugin: "waiting on …" moves up to the upper lane when a bar on the lower lane sits under it, or is left out when both lanes are taken (the open list says it). Team view: the same check now moves the text below its line for any bar on the lower lane, not only an open one.

## [0.28.1] - 2026-12-07

### Fixed

- Team view and Orca plugin (0.3.1): a picked work's parallel steps (one bot's requests to several bots at once, ③ and ③) hang from one vertical line, not two lines a few pixels apart.
- Team view: on a wide screen the story under the lanes is at most 960 px wide, so a picked work's steps and its card sit side by side instead of the card drifting to the far right.
- Team view: mail that reaches a bot mid-turn (queued while it works) ends the turn there. The bot's later sends in that turn belong to no work rather than to the queued message's work: a missed link is safer than a false one.

## [0.28.0] - 2026-12-07

### Added

- Team view: a bar's text is its work's name, not "Sender: subject". Every bar of one piece of work reads the same on every row ("Sidebar plugin"), so the boxes of one job can be matched by their words; the sender is the dot at the bar's start, and the full "Sender → Receiver · kind · subject · time" is in its screen-reader label and card. A request joins a work when its sender sent it while handling one of that work's messages (read from the sender's own log: the `messageId` its `orca orchestration send` printed, else the same receiver, sender and subject within two minutes, only when that match is one to one), else when it has the same "[project] #N" after "Re:". Otherwise it is a work of its own; a similar subject never joins.
- Team view: pick a work with a click or Enter on a bar (which also shows its card in the story under the lanes: the steps on the left, the card on the right, under them below 760 px; never over the picked bars; a step's row swaps the card to that step and goes bold; hover and focus still float the card by its bar), or with its chip above the lanes (the window's works, open ones first, one row, "+N" for the rest). Its bars get ①②… in send order (one sender's requests to several bots at once share a number) and are joined by elbow lines, every other bar drops to 25%, and its steps are told under the lanes: "Sidebar plugin · done · 24m", one line per step ("① 13:37 · Lead → Dev: … · 17m"), and "✓ Back to Lead, done 13:59". The same bar or chip again, Esc or a click on empty lane space clears it; it stays while paging as long as the work is in the window. Picking asks the server nothing.
- Orca plugin (0.3.0): the same work names and pick. A tap (or Enter) on a bar picks its work; the sheet lists its steps above the tapped bar's card, and a step's row swaps the card to that step (its row in bold). The same bar again, × or Esc clears it. With ARI 0.27 the bars read as before and a tap opens the card alone.
- `GET /api/live?team=1` and `GET /api/team`: each received request may carry `via` (the request its sender was handling); the Team view's `lanes` give each request `work`, `workName` and `step`, and `works` tells each work's steps. Only message ids leave the server; the commands it reads them from do not.

### Changed

- Team view and plugin: "↩ Sender" after a closed bar is gone (the sender's dot and a picked work's steps say it).
- Team view: with two teams or more every team's name is over its rows, the first team's too (as in the plugin); with one team there is none. A row drops its team's name. "waiting on …" names a bot of the same team short and one of another team whole. Plugin: the open list is grouped under the same team headers with short names; a pair across teams names the other team's bot whole.

### Fixed

- Team view: Enter on a work's chip keeps the focus on that chip, so Enter again unpicks it and Esc clears it (the chips are built again on each pick). Plugin: a tapped step row and × keep the focus when the sheet is built again.
- Team view: a story step's subject drops "[project]" and "Re:" ("#N" stays); a bot named with its team ("demo Designer") gets its role's colour; a row's "Waiting on …" names a bot of its own team short.
- Team view and plugin: a bar whose label was left out (no room, or another bar's words) has it as its hover title and first in its screen-reader label, and is still a button.
- Team view and plugin: sender dots less than 6 px apart on one lane are one dot (the later bar draws none), not a smudge.
- Team view and plugin: when "16:00–16:15 · couldn't load" wraps beside Retry, "· couldn't load" moves to line 2 whole instead of leaving " ·" at the end of line 1.

## [0.27.3] - 2026-12-07

### Fixed

- Team view and Orca plugin (0.2.2): an answered bar's "↩ Sender" is no longer cut by the next bar ("↩ Designe"). The next bar on that row starts after the whole label, else takes the other lane; when both lanes are busy and a third bar would still cross an answered bar's words or "↩ Sender", those are left out whole (the card or sheet has them).
- Orca plugin: no stray grey dots between the bars. Other messages (a status, a reply that answers nothing) were faint dots that, at the sidebar's 36 px rows, fell in a row's lower bar lane; the sidebar no longer draws them. The Team view keeps them below its bars.
- Orca plugin and `GET /api/team`: "1 working" no longer stands over no open bar and "OPEN · 0". Working counts open handoffs to a bot whose agent runs, as the bars show them: a superseded request is closed, and an idle bot's open handoff is "to answer" (pending), not working. A bot that runs with no open handoff is not counted. The plugin counts this way with an older ARI too.

## [0.27.2] - 2026-12-07

### Fixed

- Mac app: the update check compares the release against the service that is actually running (GET /api/meta), not the app shell's own version. After npm was updated without "ari service install" (shell 0.25.0, service 0.27.0), the app no longer says "0.27.0 is available / You have 0.25.0". It asks "Rebuild the app for Service 0.27.0?" with "App 0.25.0 · Service 0.27.0" (also when the shell is the newer one) and offers "Rebuild App", which runs "ari service install --no-open" and reopens the app; it says the service is up to date only when GitHub answered. The right-click menu reads "Rebuild App for Service 0.27.0…". When a newer release is out and shell and service differ, the update dialog shows both versions.
- Mac app: a failed update goes back to the running service's version, not the shell's, so it can no longer downgrade the service. With the service not answering, the app says "Can't update right now" instead of offering an update, and the menu reads "Check for Updates…".
- A sub-agent or teammate written in the same millisecond as a list or parse no longer reads as idle: a file's mtime keeps sub-millisecond digits that the clock drops, so it looked a fraction of a millisecond "in the future" and was skipped. This also made `test/turn-ended.test.js` fail in about 1 run in 15.

## [0.27.1] - 2026-12-07

### Fixed

- Orca plugin (0.2.1): a past window that couldn't load has "Retry" next to "16:00–16:15 · couldn't load", as the Team view has. It asks for the same window again; "couldn't load" and Retry stay until it answers. After it worked, focus moves to ‹ (or the window's label) instead of being lost with the hidden button.
- Orca plugin: a bot's name in the 76 px column no longer reads "demo Le…". Every team's name is shown above its rows, the first team's too, and a row drops it ("demo Lead" under DEMO reads "Lead"). The full name stays in its tooltip and screen-reader label; the sheet and the open list still name bots in full.

## [0.27.0] - 2026-12-07

### Added

- The Orca plugin (0.2.0) draws the Team view's bars in Orca's right sidebar: one row per bot under a 76 px name column, the last 15 minutes with now at the right edge, the same bars, words, "↩ Sender", "waiting on …" and faint dots as the Team view (the same layout file, copied), and the tip of an open bar pulses while its bot's agent runs. ‹ ›, dragging the lanes right or a sideways swipe moves 15 minutes at a time; a past window says "16:00–16:15 · past", nothing in it moves, and "Now →" returns. Only the window you land on is asked for and drawn; the one you left is dropped. A tap on a bar (or Enter) opens a sheet under the lanes with the request's whole life (sender → receiver, Handoff or Question, "Working · 12m", "To answer · 12m", "Waiting · 4m" or "Done", the subject, the start of its message, "Sent 16:08 → back 16:20 · 12m", the start of the answer) and "Open in Agent Run Inspector ↗"; another bar swaps it, × or Esc closes it. The sheet uses only what the window already brought. Under the lanes, the open requests (five, then "Show all N") open the same sheet. A bot's name opens its detail (its line, its work items, its last hour), a work item its own; ← or Esc goes back. Needs ARI 0.27.0; an older one shows "Update Agent Run Inspector to 0.27.0+".
- `GET /api/team`: each bot has `sid` (its newest run) and `work` (its work items as its Work card lists them), and each message its `id`.

### Fixed

- Team view: a bar's card no longer says "Working · 14m" for a bot whose agent is not running; it says "To answer · 14m", still, as the bar does since 0.26.1.

## [0.26.1] - 2026-12-07

### Fixed

- A request that a newer one replaced no longer stays open for 24 h. When a bot sends a follow-up to the same bot about the same "[tag] #N" (or "[tag] PR #N", or "[tag] 리뷰: owner/repo#N", so a re-sent review request counts; for example "new head …, test this one") and the follow-up is answered, that answer also closes the older open requests from that sender to that bot with the same tag and number. In `GET /api/team` such a request has `closeBy: "superseded"`. A different number, a different tag, or a subject without a tag never matches, and an answer never closes a request sent after it. A handoff and a question on the same key count as the same topic. The receiver's bar ends, and the sender's "waiting on …" line goes away.
- A bot whose agent is not running no longer reads "Working: …" for a handoff it has not answered. Its line says "To answer: …" and is no longer lit as running, in the Team view too. Only a running agent's line says what it is doing.
- Team view: an open bar for a bot whose agent is not running reads "to answer · 14m" instead of "working 14m" (its title and screen-reader label), and its tip at now doesn't pulse; its fill and border stay.
- Team view: Esc on a card's "Open in run timeline →" closes the card for good. Focus going back to the bar no longer opened it again, which took a second Esc.
- Team view: on a narrow window (360 px), where the team area scrolls sideways, a bar's card stays on screen instead of opening off the left edge.

## [0.26.0] - 2026-12-07

### Added

- Team view: point at a bar, or Tab to it, and a card opens with the request's whole life: sender → receiver, Handoff or Question, how it stands ("Working · 12m", "Waiting · 4m" for an unanswered question, "Done"), the subject, the start of its message, "Sent 16:08 → back 16:20 · 12m" (or "· no reply yet"), and the start of the answer under "↩ Dev replied 16:20", with "Open in run timeline →". It opens after 150 ms and closes 120 ms after the pointer leaves the bar and the card; Enter keeps it open, and Tab then goes to its "Open in run timeline →" (Shift+Tab back to the bar, Tab again on to the next bar); Esc closes it and leaves focus on the bar. Opening the run puts focus in it. The card is up to 320 px wide, never wider than the view less 8 px a side, stays inside the view, and goes above its bar when below would run off the window. One card at a time, its bar outlined. In a past hour it still tells the whole life, a time outside the hour dimmed "· before this hour" / "· after this hour", and nothing pulses. The card uses only what the hour's data already brought: pointing at a bar asks the service for nothing.
- `GET /api/team` and `GET /api/team?from=&to=`: each request in `lanes.requests` has `sid` (the run it arrived in), `body` (its first 200 characters) and `reply: { from, at, excerpt }` when answered, in a past window also when the answer came after it. `--redact` drops the body and excerpt as it does subjects. An answer stays under 256 KiB: past that the oldest requests lose their body first. Bot messages on `/api/live?team=1` (the Team view's poll) carry the same `body` on requests, replies and "Re: " statuses (not on other statuses); the menu bar's and Work's polls go without it. If an answer is still over 256 KiB with every body and excerpt gone, it is sent as is.

### Fixed

- Team view: after Retry loads a past hour, focus moves to ‹ (or the hour's label) instead of being lost with the hidden button.

## [0.25.0] - 2026-12-07

### Changed

- The Team view reads without a legend. Each request (handoff or question) is a bar on the row of the bot doing it, from when it was sent, labelled "Lead: subject" ("? " for a question) with the sender's colour dot. Open, it is filled in that bot's colour (a question's border dashed), runs to now in bold with its age, and its tip pulses a few times when it first shows; a label that doesn't fit an open bar sits to its left. The asker's row says "waiting on Dev, QA" with a dotted line to now. Answered, the bar turns grey and ends with "↩ Lead"; an expired one just stops. Two bars fit on a row, and a third that overlaps goes over the second. Every other message is a faint dot on the sender's row. The vertical arrows, the ✓, the right-hand open-work column, "✓ Sent back to" and the legend are gone.
- Earlier time in the Team view: drag the lanes right, scroll sideways, or press ‹ › to move an hour at a time. A past hour says "14:20–15:20 · past, frozen", its axis in clock times, and nothing in it moves or redraws; "Back to now →" returns. Only the hour you land on is read and drawn, one request at a time (fast swipes ask only for the last one), and the one you left is dropped. An hour that fails to load says "Couldn't load this hour".

### Added

- `GET /api/team?from=&to=` (epoch ms, up to 6 hours): the Team view's swimlanes for that window, as it stood at its end (a request answered later is still open in it), and `first`, the oldest time a bot run starts. It reads only the bot runs written since the window's start, no more than the session cache has room for beside Home's live set, so paging never pushes out what the next Home poll reads. `GET /api/team` without them also has the live hour's `lanes`.

## [0.24.0] - 2026-12-03

### Changed

- Home's Team view is now a swimlane timeline instead of the hexagon. One row per bot (another team below a divider), the last hour left to right with now at the right edge. A request (handoff or question) is a vertical arrow from sender to receiver at the time it was sent, styled by kind. Every other message is a short tick on the sender's row; ticks from one bot to another within 2 minutes merge into one "×N", and pointing at a tick lists its subjects (up to 5). A bot that received 10 or more reports in the hour says "↙ N reports · last 1h". At most 40 arrows (then the oldest answered requests become ticks) and 120 ticks (then 5-minute groups). A request still open keeps a work bar on the receiver's row (handoff) and a dashed rail on the sender's row running to now, and is written out at the right: "▸ Doing for Dev: …", "▸ Asked by Lead: …", "Waiting on Reviewer: …" with its age, two per row then "+N more". Pointing at or focusing a line lights up that request alone. When the answer comes, the bar stops there with a ✓, the rail goes, the request turns quiet (a faint arrow, a thin bar; pointing at it brings it back), and "✓ Sent back to …" shows for a moment. Line 2 of each row is the Work card's line (one function). Clicking a bot opens its Work card or its timeline. The node and edge detail panel is gone.
- The timeline repaints once a second (it moves about 0.3 px a second) and stops on a hidden tab or under the Work view. A new arrow draws in with a ring at the receiver; an open handoff's bar tip pulses and a highlight runs into it for about 10 seconds, then rests. With reduced motion it repaints every 5 s with no motion.
- A status from the receiver back to the sender whose subject is exactly "Re: <the request's subject>" now answers that request, as a reply does. A similar subject never does. This also clears "Waiting on" and "Working" lines on the Work view and in the Orca plugin.

### Fixed

- A bot's older card under "Earlier today" says when that run ended again; the bot's current line is on its newest card only.
- A Work card's item titles end in "…" when cut, with the full title on hover.
- When Orca's work-item board can't be read, the last items stay for up to a minute even if a new worker appeared or the minute turned in the meantime (v0.22.1 kept them only while nothing changed).

## [0.23.3] - 2026-12-03

### Fixed

- With the Orca plugin's panel open, the service used about a third of a CPU core. Bots write to their logs all the time, so `GET /api/team` was computed again (a Home-sized read) on nearly every 5-second request. It is now computed at most every 15 s, and the plugin asks every 15 s while its panel is open (still every 2 min when closed). The panel's relative times keep ticking on their own.

## [0.23.2] - 2026-12-03

### Added

- macOS service: a fatal error (such as running out of memory) leaves a Node diagnostic report in `~/Library/Logs/ari-reports` (readable only by you: a report holds the command line and environment), and the service's start line in its log has the time, version and pid, so a crash in the log can be matched to its report.

### Changed

- The service log says why Orca's work items couldn't be read live, cause first and without the database path: "Orca work items: DB busy or closed, read the file on disk without its WAL (sqlite: unable to open database file)", or "DB unreadable, kept the last answer (sqlite: …; on disk: …)". A timeout reads "timed out" and a silent failure its exit code: the line never carries the command, the path or the SQL.

## [0.23.1] - 2026-12-03

### Changed

- Orca plugin: when Agent Run Inspector is too old, the panel says so in a quiet grey box with the version you have ("Team view needs 0.23.0 · you have 0.22.1") instead of an accent-coloured notice. "Can't sign in" adds what to do: run `ari service install` again.

## [0.23.0] - 2026-12-03

### Added

- An Orca plugin (`plugin/`) shows the team in Orca's right sidebar and status bar: each bot with the line its Work card says, the ones that need you, and the last hour's bot-to-bot messages ("3 working · ○2 pending"). Its worker reads the service's `service.json` and asks the running service; when the service is off, not installed, refuses the token or is too old, the panel and status bar say so. Orca's approval lists only `storage:own`; the file and the local port it reaches are listed in `plugin/README.md`.
- `GET /api/team`: that summary in one answer (bots, last-hour and unanswered messages, counts), built with Home's own functions. It is computed again only after a log file changes, or every 30 s, not on every request. Strict redaction hides subjects and the lines that quote them.
- The plugin signs in with `Authorization: Bearer <token>` (the service's token). The header opens only `GET /api/team` and `GET /api/meta`, and only on requests without an Origin header, so a web page cannot use it; everything else still needs the cookie.

## [0.22.1] - 2026-12-03

### Fixed

- Home's Work view no longer loses every work item for a while. v0.22.0 read Orca's work-item database read-only with its WAL, and that read fails for a moment while Orca opens, checkpoints or closes the file ("database is locked", or "unable to open database file" while Orca's WAL files are gone). Each failure gave no items at all, including the ones a bot's workers did. The read now waits up to 2 s for a lock and, if it still fails, reads the file as it is on disk; if nothing reads, the last answer stays. The service log says when either happens (at most once in 10 minutes per reason).

## [0.22.0] - 2026-12-03

### Added

- Home's Work view shows every bot's own Orca work items, not only the ones its workers did. A bot without workers (a planner, a designer, a reviewer) lists its open items and the ones it finished in the last day, marked "in chat". A bot with workers keeps its item → worker tree. Items are ordered Needs you, In progress, Planned (newest activity first), then recently finished ("Done 3h ago", dimmed). A card lists 4 (and every Needs you item); the rest fold into "+4 more · 3 planned · 1 done", which unfolds in place.
- A bot card's line under its name says what the bot is on when none of its agents is at work: a handoff it got and hasn't answered ("Working: …"), a request it is waiting on ("Waiting on Designer: …"), its last reply or status ("✓ … · 9m"), else its first open item, else Idle. "Waiting on N work items" is gone: the items show it.
- Home reads Orca's work items with one sqlite3 call per refresh for all bots together (it was up to three per run with workers), and reuses the answer for 5 s.

## [0.21.2] - 2026-12-03

### Fixed

- The service needs far less memory while a large session is running. It read every file of a session into memory before parsing it. A bot's session can be hundreds of MB over dozens of worker files (twice that as text), and a running one is parsed again every few seconds, so the service stayed at about 2 GB. Files are now read and parsed 8 MB at a time. The parsed result is the same.
- The service (`ari service install`) starts with macOS's large-block malloc cache turned off (`MallocLargeCache=0` in its LaunchAgent). macOS kept the freed file-read buffers resident for reuse, a few hundred MB after a big session was parsed. Run `ari service install` again (an update does it) to get this.

## [0.21.1] - 2026-12-03

### Fixed

- Hidden pages stop the menu bar panel's four-second refresh and the app's host-status polling. Showing the page refreshes immediately, then resumes normal polling without overlapping requests. The mini panel also pauses elapsed-time updates while hidden.

## [0.21.0] - 2026-12-03

### Added

- Home's Work | Team switch opens a fixed bot communication graph, grouped by team, with last-hour directional counts, unanswered-request rings and a message panel. Keyboard navigation, local view preference, reduced-motion support and "Open in Work view" are included. Team reuses the existing reply pairing and recent/pending rules; old sender names remain separate.
- Team requests include the bot roster beyond Work's eight finished sessions, with mail from the latest recently written session per bot. Work requests retain their existing read scope, and the additional data follows the same redaction rules.

## [0.20.6] - 2026-12-03

### Fixed

- A run's graph: a bot's card shows its name again. Since 0.18.2 its Bot tag and dot sat beside the "Running" pill on one line, and a long name ("stt-arena 개발봇") was cut to two letters; the pill on a bot's card is now its mark only (the spinner, ✓), as on a narrow card, with the word on hover and in the card's label. That label now says the status in words for every card (it read "✓,Done" for a finished card and "undefined" for a running one).
- Bot graph cards reserve 264px in the layout, including dense graphs, and keep their model in the name tooltip and accessible label instead of the header. Other cards retain their existing widths and model text.

## [0.20.5] - 2026-12-03

### Fixed

- Home: on a busy Mac, memory could read "100%" for a moment (the metrics bar showed "MEM 100%"). An empty answer from the system's memory check counted as "0% free"; it is now no reading, shown as "—". A missing CPU or memory value (the server's first sample) shows "—", not "—%". A remote host's line says "memory —" when its memory has no reading, not "memory 0%".

## [0.20.4] - 2026-12-03

### Fixed

- The Mac app's Update reopens the app on the new version, and checks that it did. Update now runs `ari service update <version>`, which closes the app, waits until it is gone, opens it and checks that it started (up to 3 tries). It closes the app with `pkill -a`: run from the app's own Update, the app is an ancestor of the command, and macOS pkill skips ancestors by default, so the old "pkill the app, then open it" could not close it.
- Update installs exactly the offered version (`npm i -g agent-run-inspector@<version> --prefer-online`) and checks what npm installed: right after a release, a bare `npm i -g` could install the previous version from cached registry data and report success.
- After restarting the service, Update waits up to 30 s for it to answer with the new version. If the install, the version check or the restart fails, it goes back to the version it came from, and the reopened app says so ("Update didn't finish. Still on Y, the version you had.", with the log's path; it stays until OK). On success the reopened app says "Updated to X" for 10 s.
- The app reopens on the screen it showed (the page's path, query and hash; never the sign-in token), and an open page in the app or a browser reloads once when the server comes back on another version.
- `ari service install` gets the service started even when launchd is slow to let the old one go. A failed `launchctl bootstrap` ("5: Input/output error") now boots the service out again, waits until launchd no longer lists it, and tries again, 5 times with longer pauses. Before, it retried for 5 s only; on the 0.20.1 update that was not enough. If all 5 tries fail, Update goes back to the old version.
- The app loads its window once the service answers (`/api/meta`): right after an update or a login the service may still be starting, and a page asked for then stayed blank. It shows "Waiting for the inspector service…" for up to a minute. A page that failed to load, or loaded blank, is loaded again after 2 s, up to 3 times.
- Note: this ships in the app, which is built from the installed version, so the update that installs this version still runs the old Update and may not reopen the app. Updates after it do.

## [0.20.3] - 2026-12-03

### Fixed

- Home: a bot card's hover card shows subjects without a leading "Re: " and without the card's most common "[tag]" (a team's "[agent-run-inspector] …", on two rows or more), so the rows differ where they differ: "#131 re-check: CPU regression". A row without that tag stays as it is, and another tag stays. The full subject is in the popover (click the row). The hover card is up to 400px wide (was 340px), so more of each subject shows.

## [0.20.2] - 2026-12-03

### Fixed

- The server uses far less memory and CPU. A worker id found in a transcript kept that whole transcript (up to 100 MB) in memory for as long as the session stayed opened; 153 MB of a 173 MB heap was such text. A running session is now parsed again at most every 3 seconds (Home polls every 3), or every 4 times its last parse when that is longer, not on every poll and every written line: a bot session of 100 MB with 79 agents takes about 2 s per parse, so it is now parsed every ~8 s. Listing sessions no longer resolves every file path segment by segment, looks for a sub-agent folder only where one exists, and happens once per Home poll instead of twice. An opened session's live view can now trail its file by up to 3 seconds, and a very large running session's by up to ~8 seconds.

## [0.20.1] - 2026-12-03

### Fixed

- Home: a bot card's hover card lists a request that is still waited on under Pending only, not again under Last hour. Each row shows the message's subject, faint, cut short when long, so two alike requests ("handoff · Reviewer → QA") can be told apart.
- Home: the live flow's title row ends with a faint "· last 1h" while any received row shows, so "×5" says what it counts when a narrow card has no room for "· 1h".
- Home: a bot card that is done ("✓ Done · 12:04", or its turn ended and it waits on items) no longer says "1 running" on its second line; an agent still marked running there is stale, as the first line already reads it.

## [0.20.0] - 2026-12-03

### Added

- Home: CPU, memory, load and agents stay in sight while you scroll. Once their cards go under the top, a 40px line takes their place at the top of the pane: "CPU 56% ▁▃▅ | MEM 13% | LOAD 8.2 | AGENTS 4 working" with the last 5 minutes as small lines, updating as the cards do; scrolling back up brings the cards and the line goes. It takes no room, so nothing below moves when it comes or goes. In a narrow window the small lines go first (under 1100px), then words like "working" (under 900px; "%" stays); it is never two lines. Screen readers keep the cards.

## [0.19.0] - 2026-12-03

### Changed

- Home: bot cards say what is happening now, not totals that only grow (a bot's session never closes). A card's received row counts the last hour: the senders of that hour (busiest first, by avatar and name) and "×4 · 1h". A request it received and has not answered yet (a handoff or question with no reply, at most 24 hours old; a status needs none) shows as a hollow ring and "1 pending"; with nothing in the last hour but something pending the row stays, faded (no ×N). With neither, the row is gone. A card's lines follow the same: the two busiest of the last hour, else a pending-only pair, faint with a ring at the receiving end.
- Hover the received row or a line for the details: Pending (oldest first, "waiting 42m"), Last hour ("12m ago") and "157 total · since Nov 24 14:47"; the total is only here.
- A bot card's second line is "2 running · active 5m ago" (or "Idle · active 3h ago"); its agents and total time ("76 agents · 211h 45m") are in its tooltip.

## [0.18.2] - 2026-12-03

### Changed

- A run's graph: a bot's card follows Home's colours. The gold is on its **Bot** tag only; the name is in the text colour after the bot's own 8px dot ("Bot · Dev" becomes [Bot] ● Dev). Its border is neutral, mixed with the bot's colour while it runs (25%) or is chosen (45%); the gold frame, glow and wash are gone.
- Home: when a bot card's received row has no room for the busiest sender's name, the avatars after the first fade (50%), so the first one reads as the sender of the count.

## [0.18.1] - 2026-12-03

### Fixed

- Home: a bot's requests show their replies again ("reply 9/9" instead of "reply 0/9"). A bot session that later works in another folder (Orca's chat scratch folder) lost its bot when opened, so Home got no mail from it, and the replies it received were missing; it is now the bot by the folder it began in, as the session list already said, so its card on the live flow is "Bot · <name>" (not the scratch folder's hash) and its project is the bot's folder. A request whose sender's session is not on Home (last written yesterday, or past the 8 of Earlier today) gets its reply from that bot's newest other session.

## [0.18.0] - 2026-12-03

### Changed

- Home: bot-to-bot messages no longer draw every arrow at once. By default the live flow shows no lines and no margin (cards sit where they did before 0.17.0); a bot card that received messages gets a received row (↙) inside it: the senders' avatars (16px, the bot's colour, two letters such as Dv and Ds, or a many-word name's last word: "ACME PR봇" PR; at most three), the busiest sender's name, and its count and "+N" for the rest at the right end. A name that does not fit in 5rem is left out (avatars and numbers only), never cut. Click the row (or Tab to it and press Enter) for the messages by sender; Esc or a click outside closes it.
- Only while a bot card is under the pointer, focused or open are its lines drawn: the two busiest, in lanes 6px and 13px left of the cards, leaving and entering the cards sideways with rounded corners (r 8), a dot at the sender and an open chevron at the receiver; solid handoff, dashed question, dotted status. Two lines never cross or touch (7px at the closest), a line to Earlier today passes behind its title, unrelated cards fade to 35%, and the legend shows only then. Hover a line for "Dev → Designer · handoff 4 · status 3 · reply 3/4", 12px below and right of the pointer, moved down past any bot's name. A card's lines stay while the pointer moves onto them, and while it leaves the window (resizing it). The chips on card borders, the "×N" badges and the "+N more" button are gone.
- Colours: each bot has its own colour (Lead, Planner, Dev, Reviewer, QA, Designer; any other bot by its name, always the same), shown as an 8px dot before its name on the live flow, in the event stream and in the session list; bot names are in the text colour. The gold stays on the Bot badge only. A bot card's border is neutral, lightly mixed with its colour (25%) while it runs and more (45%) while chosen, without the glow. New line colours for handoff, question, status and reply in both themes.

### Removed

- Home: the always-on arrows with their own Tab stop (arrow keys between them) and the focusable legend from 0.17.0. The received row is the keyboard way in now (Tab, Enter, Esc).

## [0.17.0] - 2026-12-02

### Added

- Home: messages between Orca bots on the live flow. When bots sent each other a handoff, question or status (`orca orchestration send`), an arrow joins their cards in a margin left of them (left edge to left edge, so it never meets the item and worker wires): one per sender and receiver, with "×N" for more than one; solid line for a handoff, dashed for a question, dotted for a status, in both themes. Arrows join cards of one section only: the running ones always, Earlier today's while a card there is under the pointer; a message across sections, or from a bot with no card on screen, is a chip on the receiving card ("← Lead ×3", the busiest one, the rest behind "+N"). An arrow bulges further the farther apart its cards are, the ends on one card are 8px apart, and a badge that would cover another moves out or shows no number. Click an arrow or its badge for the messages, each request with "↩ <bot> replied hh:mm" or "No reply"; Esc or a click outside closes it, and a row opens the receiving run. The legend sits on the live flow's title row, with how many replies were paired with their request ("↩ reply 6/6") and "+N more" past 12 arrows. The margin comes out of the columns' minimum widths, so the flow still fits at 1280px and 1440px. With no bot messages nothing changes: no margin, legend or arrows.
- Keyboard: "Skip to main content" is the page's first Tab stop; on Home the live flow's legend and then the arrows follow (Tab 3 times from a fresh page to the first arrow), one Tab stop for all arrows with the arrow keys moving between them, Enter opening one.
- Home: each bot message is a row in the event stream: the receiving bot, the kind's glyph (⇢ handoff, ? question, · status, ↩ reply), "← sender" and the subject; a reply reads "re: <request subject>" and its "↑ request" scrolls to the request's row and lights it for 1.5 seconds ("No request" when the request is not on screen). A run's timeline marks each message its bot received ("← Lead · handoff · subject" on hover).
- Messages are read from the receiving bot's own session only: Orca's header (`──── From: … (handoff|question|status) ────`, `Subject:`) with its `[Payload: …]` (`botRequest.from`, or `botAnswer.from` and `requestId` for a reply). Orca's own mail (`From: ORCA:ITEMS`), quoted headers, tool output and broken payloads are skipped; a message seen twice (mid-turn and again as a prompt) counts once. A bot renamed since shows under the name it had then. `--redact` hides the subjects.

## [0.16.6] - 2026-12-02

### Fixed

- Home: the event stream no longer leaves a wide gap after a short name. The name column fits the names (at most 4.5rem; a longer one ends in "…", the whole name on hover), and the time and duration columns fit their text, so the command gets the rest: about 125px in the stream of a 1440px window instead of "$ c…", and "Model" is never cut. In a narrow stream the time drops its seconds (under 320px) and then the duration column (under 260px); both stay in the tooltips.

## [0.16.5] - 2026-12-02

### Fixed

- Home: the event stream's columns line up again. The name column is as wide as the widest name in the stream (at most 6rem) instead of a fixed 9rem for bots, so a short bot name ("QA", "Dev") leaves the command about 140px instead of "$ ca…", and a bot's row and a normal row start their command and "Model" at the same place. A run named by a bare hex id shows its first 8 characters (the whole id on hover), so it no longer squeezes every row. In light mode the small bot mark is a darker gold (about 4:1).

## [0.16.4] - 2026-12-02

### Fixed

- A renamed Orca bot (its `bot.json` name changed) shows its new name at once in the session list, Home and the run graph, also for runs already listed or opened; before, the old name stayed until the server restarted, and the Mac app's background service keeps running when its window closes.

## [0.16.3] - 2026-12-02

### Changed

- Home: in the event stream a bot's row has a small robot mark before its name, so it no longer tells bots apart by colour alone; screen readers read it as "Bot". The command column shows the full command on hover.

## [0.16.2] - 2026-12-02

### Changed

- Session list: an Orca bot's run shows the bot's name from its `bot.json` instead of the folder name (`th-yong-3` → "TH-YONG 기획봇"); the folder stays in the grey line below. A bot run with its own topic title keeps it and shows "bot name · folder" below. No `bot.json`, or no name in it: the folder name, as before. The run header, the mini window, the search box, Home (live flow, earlier today, event stream, hover cards) and the run graph's bot card use the name too; a long name ends in "…" on one line, and a titled bot row's meta line stays one line. In Home's event stream a bot's row shows its name alone (no "Bot · "; the colour says bot), with room for the end of the name and the full name on hover.

## [0.16.1] - 2026-12-02

### Changed

- Home: an Orca work item that is In progress is lit like a running worker: highlighted border and an animated wire from the bot.

## [0.16.0] - 2026-12-01

### Added

- Home: a bot whose turn ended while its Orca work items are still in progress (a long measurement, a worker waiting on it) stays in the live flow as "Waiting on N work items" instead of dropping to Earlier today.

### Changed

- Session list: "+ Add computer" is now "+ Add SSH host", with a clearer tooltip.

## [0.15.0] - 2026-12-01

### Added

- Home: a bot's lane shows the Orca work items its workers did between the bot and its workers (title, status, workers, PRs); click one to open the run's Activity tab on that item. `--redact=strict` hides item titles.
- Home: hover (or focus) any node for its details. A work item shows its PRs and latest events; a worker its model, time, calls, the tool it runs and its task; the main agent its project, time, agents, calls, tokens, cost and models; "+N more" the agents it folds. `--redact` hides tasks and message bodies.

## [0.14.2] - 2026-12-01

### Fixed

- Mac app: on macOS 27 the Dock showed the stock script icon instead of the app icon. Updating from the app, or `ari service install`, rebuilds it with the right icon.

## [0.14.1] - 2026-12-01

### Fixed

- Mac app: the "+ Add computer" suggestions no longer stay on screen after clicking elsewhere.
- A Codex session whose file time is ahead of the clock no longer shows as running in the list while its page says it ended.

## [0.14.0] - 2026-12-01

### Added

- Activity tab for runs whose Orca workers did work items: each item's timeline as in Orca (worker started and finished, added, moved, the bot's messages and their files by name, linked pull requests, marked done), newest item first; a worker selected in the graph narrows it to its items, and ↗ jumps back to the worker. Read-only from Orca's `bot-items.sqlite` via `sqlite3` (immutable, never locks it); attachment paths are never sent. `--redact` hides messages, notes, file names and tasks; `strict` also item titles and PRs.

## [0.13.0] - 2026-12-01

### Added

- "+ Add computer" at the end of the Computer row (shown even before the first one): type an ssh alias, `user@host[:port]` or an Orca SSH target's name (suggested as you type) and it is added like `ari hosts add`; the outcome, or what to fix, shows above the list.

### Fixed

- The "+ New group" field no longer throws when it closes (it was ended twice: once by Enter, once by the blur its own removal fires).

- A Codex session shows as done as soon as its turn ends (`task_complete` or `turn_aborted`), as Claude Code sessions do, instead of staying "Running" for 10 minutes after its last write. A Codex sub-agent still in a turn keeps its run going.

## [0.12.0] - 2026-11-30

### Added

- Remote computers: `ari hosts add <name>` (an Orca SSH target, a `~/.ssh/config` alias or `user@host[:port]`) copies that computer's Claude Code and Codex logs here with `rsync` over one shared `ssh` connection every two seconds, and its sessions join the list (live, about two seconds behind). `ari hosts` lists them and the Orca SSH targets with projects not added yet; `rename` and `remove`. Nothing is installed on the remote. Two inspector processes share one copy: one syncs, the other reads and takes over when the first stops. Copies of logs the remote deleted are removed within the hour. In the session list a remote session carries its computer's name, and a Computer filter (All computers, This computer, each remote) shows when there is one; `--redact=strict` shows "Remote" instead of the name.
- The app offers Orca SSH targets that have projects, once each, in a line above the session list ("Show its logs" / "Not now"). If ssh cannot sign in without asking, it says why and what to run (for a new server, the exact `ssh -p … user@host` to confirm its fingerprint). A remote computer that stops answering is shown dashed and dimmed, with when it last synced; its copied sessions stay, and it resumes by itself.
- Sync safety: after a gap (asleep, offline) a pass looks back to the last good one, not just a day; copies are pruned only from a complete listing; an unreadable or vanished file does not stop the rest; a symlinked `~/.claude` is followed to its real folder and links are never copied; `ari hosts remove` stops an rsync in flight and the app drops copies of removed computers.
- Home shows a line per remote computer under the tiles (load average against its cores, 5 and 15 minutes, memory in use), read in the same ssh pass as the logs. Home's cards and the menu bar panel name the computer a session ran on; the menu bar count includes remote sessions.

### Fixed

- Codex sessions have titles instead of "Untitled session": Codex's own thread name when it has one (`session_index.jsonl`), else the first line of the first prompt, as Codex shows it. `--redact` hides a first-prompt title, since it is the user's own words. Sessions opened with no prompt stay untitled.

## [0.11.1] - 2026-11-30

### Fixed

- An Orca worker is found under its bot when the bot cut `worker-start`'s output to its last line (no ids left): Orca's report to the bot and the bot's own `orchestration send --to dispatch:…` name the worker too. Each follow-up gives a worker a new task id; all of them now find its card. A send or report never takes a worker from the session that started it, and adds no card for a worker it cannot find.

### Changed

- The README demo and a new Home screenshot show the 0.11 screen (made-up data); the Korean README describes Home too and says the update check runs every hour.

## [0.11.0] - 2026-11-30

### Added

- Home, the first screen (also reached from the app name at the top left, and a Home row above the session list):
  - this machine's CPU, memory (macOS memory pressure) and load, and agents at work with calls per minute, each with a graph of the last 15 minutes and a readout under the pointer; the server keeps the last 15 minutes while Home is open, so the graphs pick up where they left off;
  - a live flow of every running session: its main agent (a turning ring while it runs; gold for an Orca bot), the agents working for it with what each is doing now, and the latest finished ones dimmed, joined by lines that move while they work; a call sends a dot down its agent's line;
  - sessions that finished earlier today below it (Orca's scheduled runs left out);
  - an event stream of the newest calls, in time order, that keeps scrolling (it holds still under the pointer).
- `GET /api/system` (this machine's load, read locally) and `GET /api/live?today=1`.

Home polls only while it is on screen and the page is visible, and its motion stops with the system's reduced-motion setting.

## [0.10.6] - 2026-11-30

### Fixed

- An Orca bot's graph no longer shows Unknown "Another session" cards (`ctx_…`) for workers that already have their own card. A bot can print a worker's dispatch id alone and later with its task id, give a task out again under a new dispatch id, or send more work to a running worker under a new dispatch id; a linked worker now answers to all of these.

## [0.10.5] - 2026-11-26

### Changed

- An Orca bot's scheduled runs are named in the list by the name Orca gives them, "Look around" (a short read-only pass that suggests next steps) or "Tidy-up" (memory upkeep), instead of the bot's name, and their rows are dimmed until hovered or selected. They used to look like more copies of the bot.

### Fixed

- A bot's run that failed before writing its working folder is still shown as that bot's, with the bot's name as its project, not "Untitled session" under an encoded folder name.

## [0.10.4] - 2026-11-26

### Changed

- Orca's branch-name helper no longer has a card of its own in the graph: its one call counts on its worker's card. A big bot run had about as many "Branch name" cards as workers.

### Fixed

- Graph cards showed "—" for cost since 0.10.3; they show each agent's own cost again.

## [0.10.3] - 2026-11-26

### Changed

- Update checks run every hour instead of once a day (CLI) or every 6 hours (Mac app), and a running CLI checks again each hour too, so a new release shows up within the hour.
- An Orca worker's card is named by the worker session's own title (the `--name` given to `worker-start` still wins; the workspace folder is the last fallback).

### Fixed

- A finished session no longer shows Running in the list when a large record follows its last answer (for example Orca's short branch-name helper sessions): the list looks further back for that answer.
- Orca's branch-name helper sessions no longer show as "Untitled session" rows: each one folds under its worker as a "Branch name" node.
- Graph cards of a long run show their call count and cost from the server's totals, so older cards no longer read "0 calls" after the browser drops old calls.

## [0.10.2] - 2026-11-25

### Fixed

- An open page no longer keeps a session that left the list, such as an Orca worker that folded under its bot once the bot recorded it. Such a row used to stay as a frozen Running entry until the page was reloaded; the list now reloads by itself.

## [0.10.1] - 2026-11-25

### Added

- A card in the corner when a newer version is out, once per version. In the Mac app it has an "Update now" button; in a browser it shows the npm command. "Later" hides it until the next version; the header badge stays.

### Fixed

- Orca workers are linked again when the bot cuts the `worker-start` output down to `dispatchId=…` (no task id): the worker's own prompt names its dispatch id too. Such a worker is named by its workspace folder.
- An Orca bot waiting on its workers shows Running, not Background, in the list and the graph.

## [0.10.0] - 2026-11-24

### Added

- Orca bots and workers. A worker started with `orca orchestration worker-start` is folded into the session that started it (an agent node with the worker's own calls, sub-agents and cost; the `--task-title` shows on the card), joined by the task id in that call's result; a session that only quotes the ids links nothing. An Orca bot's session (run from `~/.orca/bots/<name>`) is drawn in gold: it shows a gold Bot badge in the session list (its name stands in for a missing title), and its top graph card, framed and tinted gold, reads "Bot · <name>" instead of Orchestrator. The README has a new Orca bots section with a screenshot.

## [0.9.4] - 2026-11-24

### Added

- Mac app: the "Update …" badge in the window's header now starts the update, the same as the menu bar's "Update to …" (in a browser it still only says how).
- `ari service install` ends with a line asking for a GitHub star when you run it yourself (not on the app's own updates). The README ends with one too.

## [0.9.3] - 2026-11-19

### Fixed

- Mac app: Update is offered only once npm serves the new version (a release reaches GitHub a minute or two earlier; updating in that gap failed with a 404 or reinstalled the old version). A failed install is tried twice more, 30 seconds apart. "Check for Updates…" in that gap says the version is almost ready.

## [0.9.2] - 2026-11-19

### Fixed

- A session that only ran a local slash command (`/clear`, `/usage`, `/model`, ...) no longer shows as Running ("Thinking…") for 10 minutes. A `/clear` starts a new file holding just the command records.

## [0.9.1] - 2026-11-19

### Added

- Prices for OpenAI GPT-6.2 Astra (`gpt-6.2-astra`) and GPT-6.2 Sol (`gpt-6.2-sol`), including their long-context rates above 272K input tokens.

## [0.9.0] - 2026-11-19

### Added

- Claude Code runs whose turn ended while a background task is still open (a `run_in_background` Bash command, a Monitor, a background agent) stay running and are labelled **Background** (purple, next to orange Running) in the list, the run header and the menu bar panel. They used to show as done until the agent resumed. The menu bar count includes them.

### Fixed

- Opening an agent's panel in the graph no longer makes the page scroll: the panel fits the space under the run header.

## [0.8.2] - 2026-11-19

### Changed

- On npm now: install with `npm i -g agent-run-inspector` or try `npx agent-run-inspector`. The Mac app's Update, the update notices and the README use the npm package instead of `github:th-yong/agent-run-inspector`.

## [0.8.1] - 2026-11-18

Not on npm yet; install from GitHub.

### Fixed

- Update (Mac app) and the install commands get the newest release tag (`#semver:*`), not whatever is on main yet.

### Docs

- SECURITY.md: how to report a vulnerability (privately, through GitHub).
- README Security: the update checks now go to GitHub releases (CLI daily, Mac app every 6 hours), and updates install only when you press Update.
- README demo shows the 0.8.0 screen.

## [0.8.0] - 2026-11-17

The Mac app updates itself. Not on npm yet; install from GitHub. Apps from 0.7.0 or earlier need one manual update (`npm i -g github:th-yong/agent-run-inspector && ari service install`); after that, updates come from the menu bar.

### Added
- The Mac app updates itself: "Check for Updates…" in the menu bar item's right-click menu ("Update to …" when a newer release is out) and an "Update to …" button at the bottom of the panel. It asks first, then runs `npm i -g github:th-yong/agent-run-inspector` and `ari service install` in a login shell and reopens; on failure it shows the commands and the log (`~/Library/Logs/agent-run-inspector-update.log`).

### Changed
- The update check asks GitHub for the latest release instead of npm, so it works before the first npm release. The app checks every 6 hours.

### Fixed
- A right click on the menu bar item opened the panel instead of the menu.
- `ari service install` stops a running app that ignores Quit before rebuilding it, so the new code runs.

## [0.7.0] - 2026-11-17

Prices for OpenAI's newest models, the detail panel in smaller windows, and no more Redact toggle. Not on npm yet; install from GitHub.

### Added
- Prices from OpenAI's price page (2026-11-17): gpt-6-astra, gpt-6-sol, gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna, gpt-5.6-sol (promotional until 2026-11-30), gpt-5.6-terra, gpt-5.6-luna, the -pro models, gpt-6-cyber, gpt-5.6-cyber and gpt-6-rosalind, with long-context rates above 272K prompt tokens where OpenAI lists them (also for gpt-5.5 and gpt-5.4) and 30-minute cache-write rates.

### Changed
- Menu bar panel: when no tool call is running, the line says which sub-agent is working instead of the orchestrator that waits on it.
- README: a "The menu bar" section with a picture of the panel showing a tool call, waiting for you, and thinking.

### Fixed
- In a smaller window the agent detail panel dropped below the graph (run column under 980 px). It now floats beside the graph down to 640 px, and covers the graph's width below that instead of stacking.

### Removed
- The Redact toggle in the top bar and `POST /api/redact`. The inspector runs on your own machine for you; to hide message text for a screen share or recording, start it with `--redact` (or `--redact=strict`).

## [0.6.0] - 2026-11-16

Session groups, a menu bar panel of running sessions, and a fix for the app window jumping in front. Not on npm yet; install from GitHub.

### Added
- Session groups: make a group with "+ New group" above the list, then drag sessions onto it, right-click a session, or pick the group in the run header. A group chip filters the list to its sessions; right-click a chip to delete it. The menu bar panel shows running sessions by group. Groups are saved in `groups.json` next to `config.json` (`GET`/`PUT /api/groups`).
- Session list: drag the line between the list and the run to resize the list (220-640 px, remembered; double-click resets; arrow keys when focused).

### Changed
- Menu bar panel: instead of one run's graph, it lists every running session with what it is doing now (the tool and the time in it, thinking, or waiting for you), its agents, and the session's time, cost, tokens and failed calls. The panel fits its height to the list. A click on a session opens it in the window. The right-click menu no longer lists recent runs. `GET /api/live` serves this view (agent names, states and tool names only).
- Session list: Today is the default period; Running and Recent have clear section bars with counts and a gap between them; Recent folds with a click (remembered in the browser).
- Session list: the token count is left out when it is not known yet (it showed "0 tok" for runs that were never opened and had no cost record), and reads "tokens".
- Opening an agent's details no longer rewraps the graph: the panel floats over its right side, and if it would cover the chosen card the whole graph slides left as one piece (and back on close).
- README demo: an animated WebP of a made-up but realistic run, "Add rate limiting to the login API". `scripts/demo-dev-project.js` writes that run.

### Fixed
- Opening and closing the menu bar panel no longer brings the app's window in front of other apps: the panel no longer activates the app.

## [0.5.0] - 2026-11-16

A Mac app with a menu bar item, and the inspector running in the background so it opens without a terminal. Not on npm yet; install from GitHub.

### Added
- `ari service install` (macOS) sets up three things:
  - a background service that starts at login on `http://127.0.0.1:7317/` (`--port` to change), with a sign-in that lasts a year;
  - **Agent Run Inspector.app** in `~/Applications`, added to the Dock (`--no-dock` to skip): its own window, Launchpad entry and Spotlight name, signed in at every launch. It is compiled on the Mac from `src/macos/app.js` with the built-in `osacompile`, so nothing is downloaded and no compiler or developer signing is needed;
  - a login item that starts the app with only its menu bar item.
  Running it again after an upgrade restarts the service and the app on the new code. `ari service uninstall` removes all of it, and `ari open` signs a browser in again. The token stays in a file only you can read and is never in the LaunchAgent, the process arguments, the app or the log.
- Menu bar item: the number of running runs next to the app's mark. A click opens a popover with the newest running run and its live agent graph, with "Open in window" for the full view; a right click lists running and recent runs, Open and Quit. No SwiftBar or other app is needed.
- Version and updates: the page header shows the version, and an "Update" badge (with how to update) when the daily npm check finds a newer one, so app users see it without a terminal (the terminal line came in 0.4.2). The service checks again every 6 hours. The app's Info.plist carries the version. `GET /api/meta` returns `{ version, latest }`.
- Web app manifest and icons, so Chrome or Edge can also install the page as an app. The manifest and icons are the only files served without the sign-in cookie, since browsers fetch them without credentials. `scripts/build-app-icons.js` draws all icons.

### Changed
- README starts with "Get started": the Mac app in two commands, or a one-off `npx` run. The demo GIF is re-recorded.
- The page's top-left mark and the browser tab icon are the app icon (they were a gradient square and a black square).
- Narrow graph (the popover, small windows): running agents come first, and finished one-line cards share rows two at a time instead of one long column; narrow cards show only the ✓ mark.
- The "signed out" notice in the web UI also points to `ari open`.

### Fixed
- Agent-team teammates that were stopped or shut down no longer show as Running for ten minutes. A teammate is done when the lead stopped it (`TaskStop`) or heard it shut down, when it approved a shutdown request, or when the lead's shutdown request is its last message; calls it left open stop showing as running.
- Sessions listed as "Untitled session" although they have a title (shown once opened): long tool output pushed the title out of the first and last 16 KB the list reads; the list now also searches the last 256 KB. On one machine: 61 of 143 untitled before, 19 after, and those 19 have no title at all.
- "Partly unknown" cost: Claude Haiku 5.5, Claude Sonnet 5, Claude Opus 5 and Claude Fable 5 / 5.1 are in the price table (Haiku 5.5 with its second rate card above 100K prompt tokens, a new `longContext` field); `gpt-5-codex`, `gpt-5.1-codex` and `gpt-5.2-codex` too (rates supplied by the user); and Claude Code's own `<synthetic>` messages, which carry no tokens, cost $0 instead of counting as unknown.
- Reinstalling the service while it runs no longer fails with "Bootstrap failed: 5", and a running copy of the app is quit before it is rebuilt.

## [0.4.2] - 2026-11-16

Readable call bars, an update notice, and the groundwork for npm (not on npm yet; the first npm release is 0.4.3).

### Added
- Update notice: once a day the CLI asks the npm registry for the latest version number and prints one line in the terminal when a newer version exists. Nothing else is sent. Off with `--no-update-check`, `ARI_NO_UPDATE_CHECK=1`, `NO_UPDATE_NOTIFIER` or in CI.

### Changed
- Call bars in graph cards use a log scale (100 ms up to the agent's longest call), so one long call no longer shrinks every other bar to the minimum.
- Package metadata for npm (keywords, homepage, repository, author) and a release workflow that publishes to npm when a GitHub Release is created (trusted publishing, with provenance). It skips a version already on npm, and skips everything until the package's first, hand-made npm publish.

## [0.4.1] - 2026-11-16

Runs waiting for the user show as done.

### Fixed
- A run waiting for the user is no longer shown as Running for ten minutes after its last write. Claude Code: the last turn ended with the model's final answer (`end_turn`) or `turn_duration`. Codex: the last turn ended with `task_complete` or `turn_aborted`. Sub-agents or teammates that are still working keep the run Running, and a new prompt makes it Running again.

### Changed
- `LICENSE` holds only the standard MIT text, so GitHub detects it as MIT. The note that the license does not cover third-party brand names and logos is in the README and `THIRD_PARTY_NOTICES.md`.

## [0.4.0] - 2026-11-16

Agent-team teammates inside their run, brand logos that follow their owners' guidelines, and a public repository under the MIT License.

### Fixed
- Claude Code agent-team teammates (logged as their own session files) are now joined to the run that started them, also from a worktree folder below the lead's: their calls, cost and live status show in the lead's graph instead of an "Another session" node, and they are no longer listed as separate untitled sessions. A run with teammates totals cost from its calls, since Claude Code's own session total leaves teammates out.
- The same teammate spawned twice no longer produces two nodes with the same id.

### Changed
- Brand logos keep their owners' colors (no shifting for contrast; black logos use the theme text color). Logos whose owners' guidelines do not allow this use (OpenAI, Google, Figma, Slack, Python, Docker, PostgreSQL, Linear, Vercel, Atlassian) are replaced by the neutral category symbol.
- The code is now under the MIT License. Brand names and logos are not covered; see `THIRD_PARTY_NOTICES.md` for credits, trademark notices and the guideline review.
- README: a "What you see" section, a correct description of how cost is chosen, current limits, and a new demo GIF recorded from the app with synthetic data.
- The repository is public: `npx github:th-yong/agent-run-inspector` works without a GitHub login, and the clone address in the README is HTTPS.
- CI can also be started by hand (`workflow_dispatch`).

### Verified
End-to-end check on one machine (688 sessions: 143 Claude Code, 545 Codex; 101,531 spans), with the teammate files (265 at the time) folded into their 7 lead runs:
- First session list 2.6 s through a freshly started server (cached list 57 ms). In one process with a warm disk cache the first list takes 0.5 s, the same range as v0.3.0's code on the same logs (0.3 to 0.6 s). Finding teammates reads 13 lead files (357 MB) once, in about 0.26 s.
- Opening every session: 0 failures; median 1 ms, 95th percentile 171 ms, slowest 3.8 s.
- Per-session totals equal the sum of their spans in all 688 sessions.
- Claude Code sub-agents: 518 of 518 files with metadata attached to their parent call (100%).
- Codex sub-agents: 9 of 553 links inferred by time (1.6%).
- Live updates: 52 session-list events in 60 s, first after 0.9 s.
- Peak server memory (RSS) 3.7 GB while opening all 688 sessions in a row (v0.3.0: 2.2 GB), since runs with teammates now load the teammates' files too.

## [0.3.0] - 2026-11-13

Open in Orca, packaging and an end-to-end check against real run records.

### Added
- `--open` opens the address as a new Orca browser tab inside Orca and in the default browser elsewhere; `--no-open` only prints it.
- English and Korean README.
- `scripts/e2e-check.js`: starts the server with `--redact=strict` against this machine's records and prints counts, times and pass/fail only.

### Fixed
- A Codex rollout file with no parsable line (empty or only a cut line) made opening that session fail with a 500.

### Verified
End-to-end check on one machine (942 sessions: 397 Claude Code, 545 Codex; 99,496 spans):
- First session list 447 ms (cached list 72 ms).
- Opening every session: 0 failures; median 2 ms, 95th percentile 104 ms, slowest 2.9 s.
- Per-session totals equal the sum of their spans in all 942 sessions.
- Claude Code sub-agents: 514 of 514 files with metadata attached to their parent call (100%).
- Codex sub-agents: 9 of 553 links inferred by time (1.6%).
- Live updates on a session being written: 31 events in 75 s, first after 11 s.
- Peak server memory (RSS) 2.2 GB while opening all 942 sessions in a row; the live heap after collection was 7 MB, so it is freed memory not yet returned, not a leak.

## [0.2.0] - 2026-11-13

The web UI. Open the printed address to browse sessions, an agent graph, a timeline and call details.

### Added
- Web UI served by the same local server: session list with filters and search, run header with totals, Graph and Timeline views, call details with source file and line, light and dark themes, and a narrow-screen layout down to 390px.
- Agent graph with live motion, a detail column and a "Hide finished agents" switch; on narrow screens it becomes a vertical list.
- Timeline with grouped calls, a time ruler and inline call details.
- Live updates over server-sent events, with a connection indicator and a "new calls" counter that holds the view while you read.
- Redact toggle in the top bar (off, on, strict). The server decides what is hidden and the screen can never go below the level the server started with.
- A clear notice when the tab belongs to an earlier run of the server ("Server restarted").

### Fixed
- Graph motion rules were nested in a narrow-screen media query, so folded cards were clipped on wide screens.

### Changed
- The call detail column stacks under the graph when the run column is narrower than 980px, so cards keep room.

### Notes
- `--open` still only prints the address; opening a browser tab comes in 0.3.0.

## [0.1.0] - 2026-11-13

First release: the local server and live JSON API. The web UI follows in 0.2.0.

### Added
- `ari` starts a local server on 127.0.0.1 and prints one address with an access token. `--port`, `--root`, `--codex-root`, `--source`, `--since`, `--redact[=strict]`, `--prices` and `--session` are supported; `ari roots list|add|remove` manages log folders.
- Claude Code and Codex CLI adapters, including sub-agents, with a session index and per-span detail.
- Cost estimates from a built-in price table (overridable by config or `--prices`).
- Redaction modes (basic, strict) applied to every API and stream response.
- Live updates over server-sent events for the session list and each session, with resume and resync.
- Clean shutdown on Ctrl+C and SIGTERM; clear message when the port is taken.
- Package scaffold, `--version` flag, lint script and CI.

### Notes
- `--open` is accepted but the browser is not opened yet; open the printed address yourself.
- Without a built web UI, `/` shows a short text note and the API stays available under `/api/`.

[Unreleased]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.16...HEAD
[0.33.16]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.15...v0.33.16
[0.33.14]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.13...v0.33.14
[0.33.13]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.12...v0.33.13
[0.33.12]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.11...v0.33.12
[0.33.11]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.10...v0.33.11
[0.33.10]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.9...v0.33.10
[0.33.9]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.8...v0.33.9
[0.33.8]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.7...v0.33.8
[0.33.7]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.6...v0.33.7
[0.33.6]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.5...v0.33.6
[0.33.5]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.4...v0.33.5
[0.33.4]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.3...v0.33.4
[0.33.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.2...v0.33.3
[0.33.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.1...v0.33.2
[0.33.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.33.0...v0.33.1
[0.33.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.32.0...v0.33.0
[0.32.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.31.1...v0.32.0
[0.31.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.31.0...v0.31.1
[0.31.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.29.2...v0.30.0
[0.29.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.29.1...v0.29.2
[0.29.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.29.0...v0.29.1
[0.29.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.28.2...v0.29.0
[0.28.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.28.1...v0.28.2
[0.28.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.28.0...v0.28.1
[0.28.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.27.3...v0.28.0
[0.27.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.27.2...v0.27.3
[0.27.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.27.1...v0.27.2
[0.27.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.27.0...v0.27.1
[0.27.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.26.1...v0.27.0
[0.26.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.23.3...v0.24.0
[0.23.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.23.2...v0.23.3
[0.23.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.23.1...v0.23.2
[0.23.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.23.0...v0.23.1
[0.23.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.22.1...v0.23.0
[0.22.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.21.2...v0.22.0
[0.21.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.21.1...v0.21.2
[0.21.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.21.0...v0.21.1
[0.21.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.6...v0.21.0
[0.20.6]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.5...v0.20.6
[0.20.5]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.4...v0.20.5
[0.20.4]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.3...v0.20.4
[0.20.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.2...v0.20.3
[0.20.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.1...v0.20.2
[0.20.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.18.2...v0.19.0
[0.18.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.18.1...v0.18.2
[0.18.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.6...v0.17.0
[0.16.6]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.5...v0.16.6
[0.16.5]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.4...v0.16.5
[0.16.4]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.3...v0.16.4
[0.16.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.2...v0.16.3
[0.16.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.1...v0.16.2
[0.16.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.14.2...v0.15.0
[0.14.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.14.1...v0.14.2
[0.14.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.6...v0.11.0
[0.10.6]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.5...v0.10.6
[0.10.5]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.4...v0.10.5
[0.10.4]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.3...v0.10.4
[0.10.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.9.4...v0.10.0
[0.9.4]: https://github.com/th-yong/agent-run-inspector/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/th-yong/agent-run-inspector/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.8.2...v0.9.0
[0.8.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/th-yong/agent-run-inspector/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/th-yong/agent-run-inspector/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/th-yong/agent-run-inspector/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/th-yong/agent-run-inspector/releases/tag/v0.1.0
