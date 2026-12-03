# Agent Run Inspector Team (Orca plugin)

Shows your Orca bots in Orca's right sidebar and status bar, from a running [Agent Run Inspector](../README.md) (ARI): what each bot is on, which need you, and the last hour's bot-to-bot messages. ARI stays the full dashboard; a press on a bot or the header button opens it.

Needs ARI 0.23.0 or later running as a service (`ari service install`, macOS).

## What it can reach

Orca's approval screen lists only `storage:own` (the last team, shown while ARI is off). The plugin also runs a Node worker, and that worker does exactly two things outside Orca:

1. Reads `~/.config/agent-run-inspector/service.json` (`$XDG_CONFIG_HOME/agent-run-inspector/service.json` when that is set): ARI's port and token. The token stays in the worker's memory. It is never logged, stored, or sent to the panel, except in the one-time sign-in link a press on "Open" hands to your browser.
2. Sends `GET /api/team` (and, to tell an old ARI from a wrong token, `GET /api/meta`) to that port on `127.0.0.1`, with the token as `Authorization: Bearer`.

No other files, no other network.

## States

| ARI | Panel | Status bar |
|---|---|---|
| Running | The team, the last hour's messages | `3 working · ○2 pending` (`· Needs you` when one does) |
| Not answering (2 s) | "Agent Run Inspector isn't running", the last team dimmed | `ARI off` |
| No `service.json` | "Agent Run Inspector isn't installed" | `ARI not installed` |
| Token refused twice | "Can't sign in to Agent Run Inspector" | `ARI sign-in` |
| Older than 0.23.0 | "Update Agent Run Inspector to 0.23.0+" | `ARI update` |

It asks every 15 s while the panel is open and every 2 min otherwise (for the status bar); while ARI does not answer, after 10 s, 30 s, then every 60 s. Pressing the status bar item shows or hides the right sidebar (Orca has no command that opens one plugin's panel).

## Develop

```sh
cd plugin
orca plugin validate . --json
orca plugin test . --json     # worker tests start a fake ARI on a random port
orca plugin check . --json    # every state with made-up data (src/panel.check.ts)
orca plugin dev watch .       # loads it into Orca (asks for approval)
```

`orca plugin test` and `check` run the real worker, which reads your real `service.json` unless you set `XDG_CONFIG_HOME` to another folder first.
