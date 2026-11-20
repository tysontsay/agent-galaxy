# Agent galaxy

A Claude Code mod that shows your agents as a galaxy in a side pane. Each Claude Code session on your machine is a galaxy: its main agent is the shining star in the middle, and every subagent it starts is a planet orbiting it.

- **Every local session at once.** Sessions running on this computer (desktop app, terminal, VS Code) each appear as their own galaxy, with the session's name, model, agent count and context use under it. No two galaxies look alike: tilt, spiral arms, colors and orbits are seeded per session.
- **Live agent status.** Running planets glow, waiting ones pulse amber, finished ones dim, and failed ones turn red and stop.
- **What each agent is working on.** Each agent's card shows a one-line, plain-language summary of its current work (written by Haiku from the agent's task and recent steps), along with the task it was given, elapsed time and tool calls.
- **What main changed.** The main agent's card shows the repo it works in and the files it edited, with lines added and removed.
- **Usage at a glance.** Rings for the context window and the 5-hour and weekly limits, plus the session's cost and a bar of tool calls by agent.

## Install

At the prompt of a terminal session:

```
/plugin install agent-galaxy --marketplace tysontsay/agent-galaxy
```

From a shell:

```bash
claude plugin install agent-galaxy --marketplace tysontsay/agent-galaxy
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `tysontsay/agent-galaxy`, then **Add plugin**.

Answer `y` to add the marketplace, then pick the user scope so the mod loads in every session.

This repository is private. Installing works only for people who can read it on GitHub and whose machine already has a git credential for github.com (an SSH key, or `gh auth login` then `gh auth setup-git`); the install never asks for one.

## Use

- Click **✦ Agents** above the prompt, or run `/galaxy`, to open the pane. It also opens by itself the first time a session starts a subagent.
- With more than one session running, buttons next to ✦ Agents pick which session to zoom in on; **All** zooms back out.
- Once a session is picked, a second row of buttons lists its agents. Clicking one pins its card in the pane. For agents in your own session, **Open transcript** switches the main view to that agent's conversation.

The pane draws in the desktop app (and in VS Code as a still image); in a terminal it falls back to a plain text list.

## What it reads, writes and costs

- **Shares a small status file per session** in `~/.claude/agent-galaxy/sessions/` (agent names, statuses, summaries, usage numbers and edited file paths), refreshed every few seconds so other sessions on the same machine can draw it. Nothing leaves your computer this way. A closed session's file goes stale and stops being shown after about 45 seconds.
- **Reads each session's title** from the end of its transcript under `~/.claude/projects/`, using `tail` and, if needed, `grep`, about once a minute.
- **Writes agent summaries with Haiku** through your own Claude Code session: at most one call per running agent every 30 seconds, and only when that agent has done something new (roughly 300 tokens in and 20 out per call). These count toward your usage.

## Limits

- Only sessions on this computer show up; cloud sessions and other machines don't.
- Other sessions' galaxies update every few seconds, and numbers refresh at most every 30 seconds, to keep the pane from flickering.
- The pane can't take clicks inside the drawing, so zooming and picking agents use the buttons above the prompt.
