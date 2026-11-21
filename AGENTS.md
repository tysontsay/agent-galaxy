# Working on the Agent Galaxy mod

Rules for any coding agent working in this repo: a small Claude Code mod (plugin) that saves each session's rate-limit readings and cost for the Agent Galaxy VS Code extension. It draws nothing.

## Authorship

- Never add yourself as an author. No `Co-Authored-By:` trailers, no "Generated with …" lines in commits or PR descriptions, no agent name or email as git author or committer. Commits go out under the owner's own git identity only.

## Two copies

- `~/.claude/skills/agent-galaxy` is the installed copy every Claude Code session loads. Change and test there first.
- This repo (`~/Documents/GitHub/agent-galaxy`) is what goes to GitHub. Copy changed files over before committing, and keep the two identical apart from `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/` and `.claude-plugin/marketplace.json`.

## Keep the docs current

When a change alters behavior, structure or setup, update in the same change:

- `docs/ARCHITECTURE.md`: whenever a hook, file, shared-file format or data flow is added, removed or rewired. The snapshot format is read by the VS Code extension's `src/watcher.ts`; change both together.
- `README.md`: whenever install steps, commands or features change.

A change isn't finished until its docs match the code.

## Hygiene, on every change

- Comments describe what the code does now; fix or delete any comment the change made wrong.
- No commented-out code, dead functions, unused imports or types, or stray scratch files.
- Keep diffs focused. Every few changes, or when asked, do a hygiene pass over the whole repo and report what you removed.

## Verify

```bash
claude plugin validate ~/.claude/skills/agent-galaxy
```

Validation must pass, and the mod must load in a fresh session, before a change is done. Use the Claude Code version the desktop app runs: an older `claude` on the PATH can fail `plugin test` for reasons unrelated to the change.
