// Agent Galaxy's usage writer. It draws nothing: every session quietly saves
// its rate-limit readings and cost to ~/.claude/agent-galaxy/sessions/<sid>.json,
// because Claude Code keeps those numbers nowhere else on disk. The Agent
// Galaxy VS Code extension reads these files for its usage gauges.
import type { EngineInterface, Register } from 'claude-code'

/** How often the snapshot is refreshed while the numbers are unchanged. */
const HEARTBEAT_MS = 15_000
/** How often the session's usage is read. */
const TICK_MS = 5_000
/** A snapshot this old belongs to a session that's gone: it's deleted. */
const DAY_MS = 86_400_000

type Gauge = { label: string; kind?: string; percent?: number; resetsAt?: number; detail: string }

/** ~/.claude/agent-galaxy/sessions, next to this plugin's own ~/.claude folder. */
function sharedDir(root: string): string {
  const m = root.match(/^(.*?[\\/]\.claude)(?:[\\/]|$)/)
  return `${m ? m[1] : `${root}/..`}/agent-galaxy/sessions`
}

function resetsIn(iso: string | undefined, now: number): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!(ms > 0)) return 'resetting'
  const m = Math.round(ms / 60000)
  return m < 60 ? `resets in ${m}m` : m < 2880 ? `resets in ${Math.floor(m / 60)}h ${m % 60}m` : `resets in ${Math.round(m / 1440)}d`
}

/** This session's limits and cost, in the shape the extension reads. */
async function snapshot($: EngineInterface, now: number) {
  const u = await $.session.usage()
  const limit = (kind: string, label: string): Gauge => {
    const r = u.rateLimits.find(x => x.kind === kind)
    if (!r) return { label, kind, detail: 'no reading yet' }
    const at = r.resetsAt ? Date.parse(r.resetsAt) : NaN
    return { label, kind, percent: r.percentUsed, resetsAt: Number.isFinite(at) ? at : undefined, detail: resetsIn(r.resetsAt, now) }
  }
  return {
    v: 1 as const,
    sid: await $.session.id(),
    updatedAt: now,
    gauges: [limit('five_hour', '5-hour limit'), limit('seven_day', 'Weekly limit')],
    cost: u.cost?.usd,
  }
}

/** Deletes snapshots of sessions gone for a day. Best effort: `rm` may be missing on Windows. */
async function prune($: EngineInterface, dir: string, now: number): Promise<void> {
  try {
    for (const e of await $.fs.list(dir))
      if (e.kind === 'file' && e.name.endsWith('.json') && now - e.mtimeMs > DAY_MS)
        await $.process.run(['rm', '-f', `${dir}/${e.name}`]).catch(() => undefined)
  } catch {
    // No folder yet.
  }
}

/** Reads usage and writes the snapshot when it changed, or every 15 s as a heartbeat. */
async function tick($: EngineInterface, dir: string, last: { body: string; at: number }): Promise<void> {
  const now = await $.clock.now()
  const snap = await snapshot($, now)
  const body = JSON.stringify({ ...snap, updatedAt: 0 })
  if (body !== last.body || now - last.at >= HEARTBEAT_MS) {
    await $.fs.write(`${dir}/${snap.sid}.json`, JSON.stringify(snap))
    last.body = body
    last.at = now
  }
}

export const register: Register = on => {
  let ticker: { cancel(): void } | undefined
  const last = { body: '', at: 0 }
  let busy = false

  on('session.start', async ($, e, next) => {
    ticker?.cancel()
    const dir = sharedDir($.plugin.root)
    // One reading at a time; a slow one is never overlapped by the next.
    const run = async () => {
      if (busy) return
      busy = true
      await tick($, dir, last).catch(() => undefined)
      busy = false
    }
    ticker = $.clock.every(TICK_MS, () => void run())
    void run()
    void prune($, dir, await $.clock.now())
    return next(e)
  })
}
