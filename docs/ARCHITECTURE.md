# Architecture

The whole mod is one hooks module, `hooks/register.tsx`, listed in `hooks/hooks.json`. It draws nothing.

```mermaid
flowchart LR
  S["Each Claude Code session"] -->|"session.start: every 5 s, $.session.usage()"| R["hooks/register.tsx"]
  R -->|"on change or every 15 s"| F[("~/.claude/agent-galaxy/sessions/<sid>.json")]
  F --> V["Agent Galaxy VS Code extension (watcher.ts readSnapshots)"]
```

| Piece | What it does |
| --- | --- |
| `session.start` hook | Starts a 5 s ticker for the session and prunes snapshots older than a day. One reading runs at a time. |
| `snapshot()` | Reads `$.session.usage()`: the `five_hour` and `seven_day` rate-limit windows (percent used, reset time) and the session's estimated cost. |
| `tick()` | Writes the snapshot when the numbers changed, or every 15 s as a heartbeat so readers know the session is alive. |
| `sharedDir()` | `~/.claude/agent-galaxy/sessions`, found from the plugin's own `.claude` folder (both `/` and `\` separators, for Windows). |
| `prune()` | Deletes snapshots untouched for a day, with `rm -f`; on Windows without `rm` it does nothing and the extension ignores old files anyway. |

## Who reads the snapshots

The VS Code extension (`agent-galaxy-vscode`, `src/watcher.ts`) reads every snapshot written in the last 6 hours. It takes the newest reading of each window across sessions, shows a window past its reset time as empty, and shows each session's cost on its card. Rate limits apply to the whole account, so any session's newest reading is the account's.
