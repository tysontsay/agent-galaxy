# Agent Galaxy usage writer

A small Claude Code mod that saves each session's rate-limit readings and cost, so the [Agent Galaxy VS Code extension](https://github.com/tysontsay/agent-galaxy-vscode) can show your 5-hour limit, weekly limit and session cost. Claude Code keeps those numbers nowhere else on disk.

It draws nothing and adds no buttons, panels or commands. Every 5 seconds it reads the session's usage and, when the numbers changed (or every 15 seconds as a heartbeat), writes them to `~/.claude/agent-galaxy/sessions/<session id>.json`. Snapshots of sessions gone for a day are deleted. It makes no model calls and sends nothing anywhere.

Version 1 of this mod drew the galaxy itself in a side pane of the Claude desktop app; that view now lives in the VS Code extension. The history is in this repo's earlier commits.

## Install

At the prompt of a terminal session:

```
/plugin install agent-galaxy --marketplace tysontsay/agent-galaxy
```

Or copy this folder to `~/.claude/skills/agent-galaxy`, where every session loads it.

## What a snapshot holds

```json
{
  "v": 1,
  "sid": "<session id>",
  "updatedAt": 1795299947026,
  "gauges": [
    { "label": "5-hour limit", "kind": "five_hour", "percent": 39, "resetsAt": 1795310400000, "detail": "resets in 2h 54m" },
    { "label": "Weekly limit", "kind": "seven_day", "percent": 5, "resetsAt": 1795564800000, "detail": "resets in 3d" }
  ],
  "cost": 0.0051
}
```

`cost` is Claude Code's own estimate, not a bill.
