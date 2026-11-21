# Architecture

How the Agent Galaxy mod fits together, so you can find things without reading the whole codebase.

## The big picture

```mermaid
flowchart LR
  subgraph S1["Each Claude Code session (desktop app)"]
    H["hooks/register.tsx<br/>event hooks + 5 s tick"] --> B["buildSnap()"]
    B --> P["publish()"]
    H --> V["viewsNow() → viewOf()"]
    V --> R["panel.ts panelSvg()"]
    R --> Pane["Pane (Svg)"]
    H --> Band["AbovePrompt band<br/>✦ Agents, session and agent buttons"]
  end
  P --> D[("~/.claude/agent-galaxy/sessions/<sid>.json")]
  D --> O["readOthers()"] --> V
  T[("~/.claude/projects/…/<sid>.jsonl")] --> TT["transcriptTitle()"] --> B
```

Every session runs its own copy of the mod. Sessions share what they show through one small JSON file each. A session reads the others' files to draw every galaxy on the machine.

## Files

| Path | Role |
| --- | --- |
| `hooks/register.tsx` | The mod: event hooks, the 5 s tick, snapshot sharing, the pane and the band. All engine (`$`) calls live here. |
| `hooks/panel.ts` | `panelSvg()`: lays out every session's galaxy, the usage strip and the agent card as one SVG. |
| `hooks/galaxy.ts` | One galaxy: dust, the core star, planets. Seeded look per session. |
| `hooks/space.ts` | Backdrop: near-black space, nebula glow, stars. |
| `hooks/usage.ts` | Usage strip: context, 5-hour and weekly gauges, cost, tool-call share. |
| `types/index.d.ts` | Shared types and the `$.state` contract (`stats`, `sessionTitle`, `zoom`, `agent`). |
| `hooks/hooks.json`, `.claude-plugin/plugin.json` | Plugin manifest and module list. |
| `.claude-plugin/marketplace.json` | Lets others install it with `/plugin install`. |

## Hooks in `register.tsx`

| Hook | Does |
| --- | --- |
| `session.start` | Registers `/galaxy` and starts the 5 s tick. The tick reads stats and title, summarizes main (Haiku, at most one call every 30 s), builds and publishes the snapshot, and rebuilds the pane when it's open and due. One tick runs at a time. |
| `classic.SessionStart` | Stores the session's starting title. |
| `command.run` (`galaxy`) | Opens the pane. |
| `agent.spawn` | Seeds the new agent's stats and opens the pane once. |
| `tool.call` | Counts tool calls per agent and records main's file edits with lines added and removed. |
| `ui.close` | Notes that the pane closed. |
| `ui.render` `AbovePrompt` | The band: the ✦ Agents button, plus session and agent buttons when there are several. |
| `ui.render` `Pane` | The galaxy SVG, rebuilt only when its shape changes or 30 s have passed. |

## Shared files

| File | Written by | Read by |
| --- | --- | --- |
| `~/.claude/agent-galaxy/sessions/<sid>.json` | `publish()` on change or every 15 s | `readOthers()` in every session. Ignored after 45 s, deleted after a day. |
| `~/.claude/projects/<folder>/<sid>.jsonl` | Claude Code | `transcriptTitle()`, for the session's real name |

## Where summaries come from

- **Subagents:** Claude Code's own progress label (`AgentInfo.label`), at no cost.
- **Main:** a short Haiku call, at most every 30 s and only when its activity changed.

## Relationship to the VS Code extension

`agent-galaxy-vscode` copied this repo's renderer (`hooks/*.ts` except `register.tsx`) and `viewOf()`. The two evolve separately.
