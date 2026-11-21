import type { AgentInfo, AgentStatus, EngineInterface, Register } from 'claude-code'

import type { AgentStat, AgentStats, FileEdit } from '../types'
import { STATUS_COLOR, hashStr, styleFor } from './galaxy'
import type { Body, Status } from './galaxy'
import { PANEL_W, panelSvg, prettyModel } from './panel'
import type { Card, ListRow, SessionView } from './panel'
import type { Gauge, UsageView } from './usage'

const PANE = 'agent-galaxy'
const TITLE = 'Agent galaxy'
// The pane's own fill: the galaxy's deep-space color, edge to edge.
const SPACE = '#04050b'
const PALETTE = ['#5eead4', '#60a5fa', '#f472b6', '#c4b5fd', '#fb923c', '#a3e635', '#fde047', '#67e8f9']
const STATUS_LABEL: Record<Status, string> = { run: 'Running', wait: 'Waiting', done: 'Done', fail: 'Failed' }
/** A snapshot older than this is a session that has gone away. */
const STALE_MS = 45_000 // a closed session's galaxy fades out after this (3 missed heartbeats)
/** How many other sessions' galaxies to draw beside this one's. */
const MAX_OTHERS = 5
/** The most often numbers alone may rebuild the drawing (each rebuild reloads its frame). */
const REFRESH_MS = 30_000

const STATS = { plugin: 'agent-galaxy', key: 'stats' } as const
const TITLE_REF = { plugin: 'agent-galaxy', key: 'sessionTitle' } as const
const ZOOM_REF = { plugin: 'agent-galaxy', key: 'zoom' } as const
const AGENT_REF = { plugin: 'agent-galaxy', key: 'agent' } as const

/** What each session shares with the others: one JSON file per session. */
/** `summary`: the engine's own progress line for the agent (AgentInfo.label), free of model calls. */
type SnapAgent = { id: string; name: string; type: string; status: Status; stat?: AgentStat; summary?: string; model?: string }
type Snap = {
  v: 1
  sid: string
  title: string
  model: string
  /** The repo it works in (owner/name or the checkout's folder), else its folder. */
  place: string
  updatedAt: number
  gauges: Gauge[]
  cost?: number
  minutes: number
  main?: AgentStat
  agents: SnapAgent[]
}

async function editStats($: EngineInterface, fn: (s: AgentStats) => AgentStats): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const held = await $.state.get(STATS)
    const res = await $.state.set(STATS, fn(held.value ?? {}), { ifVersion: held.version })
    if (res.isSet) return
  }
}

const toStatus = (s: AgentStatus): Status =>
  s === 'running' || s === 'pending' ? 'run' : s === 'waiting' || s === 'idle' ? 'wait' : s === 'completed' ? 'done' : 'fail'

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

function summarize(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  const str = (k: string) => (typeof i[k] === 'string' ? (i[k] as string) : '')
  const base = (p: string) => p.split('/').pop() ?? p
  switch (tool) {
    case 'Bash':
      return short(str('command'), 48)
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return base(str('file_path') || str('notebook_path'))
    case 'Grep':
    case 'Glob':
      return short(str('pattern'), 48)
    case 'Agent':
      return short(str('description'), 48)
    case 'WebFetch':
      return short(str('url'), 48)
    default:
      return ''
  }
}

/** Lines added and removed going from `before` to `after`, ignoring the unchanged head and tail. */
function lineDelta(before: string, after: string): { add: number; del: number } {
  const a = before ? before.split('\n') : []
  const b = after ? after.split('\n') : []
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let q = 0
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++
  return { add: b.length - p - q, del: a.length - p - q }
}

const baseName = (p: string) => p.split('/').filter(Boolean).pop() ?? p

const nameOf = (a: AgentInfo) => short(a.name ?? a.description ?? a.type, 18)

/** The engine's latest progress summary for an agent as one line, when it is more than the task description. */
function labelLine(a: AgentInfo): string | undefined {
  const t = (a.label ?? '').replace(/\s+/g, ' ').trim()
  if (!t || t === (a.description ?? '').replace(/\s+/g, ' ').trim()) return undefined
  return short(t.replace(/^["']|["'.]$/g, ''), 110)
}

const kTok = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))

function resetsIn(iso: string | undefined, now: number): string {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!(ms > 0)) return 'resetting'
  const m = Math.round(ms / 60000)
  return m < 60 ? `resets in ${m}m` : m < 2880 ? `resets in ${Math.floor(m / 60)}h ${m % 60}m` : `resets in ${Math.round(m / 1440)}d`
}

// Minutes, not seconds: the drawing is rebuilt only when what it shows changes,
// and a seconds counter would change it on every redraw.
function fmtAgo(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000))
  return m < 1 ? 'under 1m' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/** The shared folder beside the user's Claude Code config: ~/.claude/agent-galaxy/sessions. */
function sharedDir(root: string): string {
  const i = root.indexOf('/.claude/')
  const base = i >= 0 ? root.slice(0, i + '/.claude'.length) : `${root}/..`
  return `${base}/agent-galaxy/sessions`
}

/** What the transcript reader remembers between ticks. */
type TitleCache = { path?: string; mtimeMs: number; checkedAt: number; title?: string }

/**
 * The session's name as the app shows it: the last `custom-title` record in
 * the session's transcript (~/.claude/projects/<folder>/<id>.jsonl), which the
 * app writes when it names the session and again on a rename. Looked up only
 * when the file changed, and at most once a minute.
 */
async function transcriptTitle($: EngineInterface, sid: string, cwd: string, now: number, c: TitleCache): Promise<string | undefined> {
  if (now - c.checkedAt < 60_000) return c.title
  c.checkedAt = now
  const projects = `${sharedDir($.plugin.root).replace(/\/agent-galaxy\/sessions$/, '')}/projects`
  try {
    if (!c.path) {
      const guess = `${projects}/${cwd.replace(/[^a-zA-Z0-9]/g, '-')}/${sid}.jsonl`
      if (await $.fs.exists(guess)) c.path = guess
      else {
        for (const d of await $.fs.list(projects)) {
          const p = `${projects}/${d.name}/${sid}.jsonl`
          if (d.kind === 'dir' && (await $.fs.exists(p))) {
            c.path = p
            break
          }
        }
      }
    }
    if (!c.path) return c.title
    const st = await $.fs.stat(c.path)
    if (st.mtimeMs === c.mtimeMs) return c.title
    c.mtimeMs = st.mtimeMs
    // The app re-appends the title record as the session goes on, so the
    // transcript's last 1 MB nearly always holds the latest; scan the whole
    // file (grep, since transcripts outgrow the 4 MiB read) only when it doesn't.
    const re = /"type":"custom-title","customTitle":("(?:[^"\\]|\\.)*")/g
    const lastIn = (text: string) => {
      let m: RegExpExecArray | null
      let last: string | undefined
      while ((m = re.exec(text))) last = m[1]
      re.lastIndex = 0
      return last
    }
    const tail = await $.process.run(['tail', '-c', '1048576', c.path])
    let found = lastIn(tail.stdout)
    if (!found && !c.title) found = lastIn((await $.process.run(['grep', '-o', '"type":"custom-title","customTitle":"\\([^"\\\\]\\|\\\\.\\)*"', c.path])).stdout)
    if (found) c.title = JSON.parse(found) as string
  } catch {
    // No transcript yet, or not readable: keep the last name.
  }
  return c.title
}

/** What rarely changes about the session, asked for once a minute rather than every tick. */
type Info = { sid: string; cwd: string; model: string; place: string; at: number }

async function sessionInfo($: EngineInterface, now: number, last: Info | undefined): Promise<Info> {
  if (last && now - last.at < 60_000) return last
  const [sid, model, cwd, repo] = await Promise.all([
    $.session.id(),
    $.session.model(),
    $.session.cwd(),
    $.session.repo().catch(() => null),
  ])
  const remoteName = repo?.remote ? baseName(repo.remote.replace(/\.git$/, '').replace(/:/g, '/')) : undefined
  const place = repo ? (repo.name ?? remoteName ?? baseName(repo.root)) : baseName(cwd)
  return { sid, cwd, model, place, at: now }
}

/** This session as the others will see it. */
async function buildSnap($: EngineInterface, now: number, s: AgentStats, title: string | undefined, info: Info): Promise<Snap> {
  const [agents, u] = await Promise.all([$.agent.list(), $.session.usage()])
  const { sid, model, place, cwd } = info
  const limit = (kind: string, label: string): Gauge => {
    const r = u.rateLimits.find(x => x.kind === kind)
    if (!r) return { label, kind, detail: 'no reading yet' }
    const at = r.resetsAt ? Date.parse(r.resetsAt) : NaN
    return { label, kind, percent: r.percentUsed, resetsAt: Number.isFinite(at) ? at : undefined, detail: resetsIn(r.resetsAt, now) }
  }
  const ctx: Gauge = {
    label: 'Context',
    percent: u.context.percent,
    detail:
      u.context.tokens !== undefined ? `${kTok(u.context.tokens)} / ${kTok(u.context.window)}` : `${kTok(u.context.window)} window`,
  }
  return {
    v: 1,
    sid,
    title: title || baseName(cwd) || 'Session',
    model,
    place,
    updatedAt: now,
    gauges: [ctx, limit('five_hour', '5-hour limit'), limit('seven_day', 'Weekly limit')],
    cost: u.cost?.usd,
    minutes: Math.max(0, Math.round((now - u.startedAt) / 60000)),
    main: s['main'],
    agents: agents.slice(0, 8).map(a => ({ id: a.id, name: nameOf(a), type: a.type, status: toStatus(a.status), stat: s[a.id], summary: labelLine(a), model: a.model ?? model })),
  }
}

/** Other sessions' snapshots as last read, by file name, with the file's mtime. */
type OthersCache = Map<string, { mtimeMs: number; snap: Snap }>

/** The other sessions on this machine that have written a snapshot lately. */
async function readOthers($: EngineInterface, dir: string, selfSid: string, now: number, cache: OthersCache): Promise<Snap[]> {
  let entries: { name: string; kind: string; mtimeMs: number }[]
  try {
    entries = await $.fs.list(dir)
  } catch {
    return []
  }
  const out: Snap[] = []
  const seen = new Set(entries.map(e => e.name))
  for (const k of [...cache.keys()]) if (!seen.has(k)) cache.delete(k)
  for (const e of entries) {
    if (e.kind !== 'file' || !e.name.endsWith('.json') || e.name === `${selfSid}.json`) continue
    if (now - e.mtimeMs > STALE_MS) {
      cache.delete(e.name)
      // A session gone for a day is not coming back: drop its file.
      if (now - e.mtimeMs > 86_400_000) await $.process.run(['rm', '-f', `${dir}/${e.name}`]).catch(() => undefined)
      continue
    }
    // Re-read a file only when it changed since the last read.
    const hit = cache.get(e.name)
    if (hit && hit.mtimeMs === e.mtimeMs) {
      if (hit.snap?.v === 1 && now - hit.snap.updatedAt < STALE_MS) out.push(hit.snap)
      continue
    }
    try {
      const snap = JSON.parse(await $.fs.read(`${dir}/${e.name}`)) as Snap
      cache.set(e.name, { mtimeMs: e.mtimeMs, snap })
      if (snap?.v === 1 && now - snap.updatedAt < STALE_MS) out.push(snap)
    } catch {
      // A file mid-write or not ours: skip it this round.
    }
  }
  return out.sort((a, b) => (a.sid < b.sid ? -1 : 1)).slice(0, MAX_OTHERS)
}

async function publish($: EngineInterface, snap: Snap): Promise<void> {
  try {
    await $.fs.write(`${sharedDir($.plugin.root)}/${snap.sid}.json`, JSON.stringify(snap))
  } catch {
    // Sharing is best effort: this session's own pane still draws.
  }
}

/** An agent's type and model, as its card and list row show it. */
const kindOf = (a: SnapAgent) => (a.model ? `${a.type} · ${prettyModel(a.model)}` : a.type)

/** A snapshot as the panel draws it. Orbits are uneven, seeded per agent. */
function viewOf(snap: Snap, isSelf: boolean, now: number): SessionView {
  const n = snap.agents.length
  const shift = Math.floor(hashStr(snap.sid) * PALETTE.length)
  const bodies: Body[] = snap.agents.map((a, i) => {
    const h1 = hashStr(`${snap.sid}:${a.id}`)
    const h2 = hashStr(`${a.id}:r`)
    const h3 = hashStr(`${a.id}:e`)
    const base = n === 1 ? 105 : 62 + (i * (150 - 62)) / (n - 1)
    // Under each agent's name: its model, so a costly model is easy to spot.
    // What it's doing is on its card.
    const sub = a.model ? prettyModel(a.model) : undefined
    return {
      id: a.id,
      name: a.name,
      sub,
      status: a.status,
      color: PALETTE[(i + shift) % PALETTE.length]!,
      r: Math.max(52, Math.min(168, base + (h1 - 0.5) * 22)),
      sz: 5.5 + h2 * 4,
      ring: h3 < 0.28,
      a0: h1 * Math.PI * 2,
      ecc: 0.8 + h3 * 0.4,
      tiltOff: (h2 - 0.5) * 0.26,
    }
  })

  const model = prettyModel(snap.model)
  const card = (id: string, name: string, kind: string, status: Status, color: string, stat?: AgentStat, said?: string): Card => ({
    id,
    name,
    kind,
    status,
    statusLabel: STATUS_LABEL[status],
    statusColor: STATUS_COLOR[status],
    color,
    prompt: stat?.prompt,
    meta: stat ? `${fmtAgo(now - stat.startedAt)} elapsed · ${stat.calls} tool calls` : 'No tool calls yet',
    // What it's working on, in words; never the raw commands.
    summary: said ?? stat?.summary ?? (status === 'run' && stat?.calls ? 'Summarizing…' : undefined),
    recent: [],
  })
  const cards: Card[] = [
    {
      ...card('main', 'main', `${model} · orchestrator`, 'run', '#ffd58a', snap.main),
      now: undefined,
      recent: [],
      place: snap.place,
      files: snap.main?.files ?? [],
    },
    ...bodies.map((b, i) => card(b.id, b.name, kindOf(snap.agents[i]!), b.status, b.color, snap.agents[i]!.stat, snap.agents[i]!.summary)),
  ]
  const rows: ListRow[] = [
    { id: 'main', name: 'main', kind: model, label: STATUS_LABEL.run, statusColor: STATUS_COLOR.run, color: '#ffd58a' },
    ...bodies.map((b, i) => ({
      id: b.id,
      name: b.name,
      kind: kindOf(snap.agents[i]!),
      model: snap.agents[i]!.model ? prettyModel(snap.agents[i]!.model!) : undefined,
      label: STATUS_LABEL[b.status],
      statusColor: STATUS_COLOR[b.status],
      color: b.color,
    })),
  ]
  const usage: UsageView = {
    gauges: snap.gauges,
    cost: snap.cost,
    minutes: snap.minutes,
    shares: [
      { name: 'main', color: '#ffd58a', calls: snap.main?.calls ?? 0 },
      ...bodies.map((b, i) => ({ name: b.name, color: b.color, calls: snap.agents[i]!.stat?.calls ?? 0 })),
    ].sort((a, b) => b.calls - a.calls),
  }
  return {
    sid: snap.sid,
    title: snap.title,
    model: snap.model,
    isSelf,
    style: styleFor(snap.sid),
    bodies,
    // The card shown until an agent is pinned: the first running subagent, else main.
    defaultId: bodies.find(b => b.status === 'run')?.id ?? 'main',
    usage,
    cards,
    rows,
  }
}

/** What an agent's recent activity is, as a key: the summary is rewritten only when this changes. */
const activityKey = (st: AgentStat) => JSON.stringify([st.calls >> 2, st.recent.map(r => r.tool + r.arg)])

/**
 * One plain sentence on what an agent is working on, from its task and its
 * last few tool calls, by a small fast model. Undefined when there is no reply.
 */
async function summarizeAgent($: EngineInterface, name: string, type: string, st: AgentStat): Promise<string | undefined> {
  const steps = st.recent.map(r => `- ${r.tool} ${r.arg}`.trim()).join('\n') || '- (no tool calls yet)'
  const r = await $.model.complete({
    model: 'haiku',
    maxTokens: 60,
    timeoutMs: 15_000,
    system:
      'You label what a coding agent is doing for a status panel. Reply with ONE short sentence, ' +
      'at most 14 words, present tense, plain language, no quotes, no trailing period. ' +
      'Describe the goal of the current work, not the commands or tool names.',
    prompt: `Agent: ${name} (${type})\nTask: ${st.prompt ?? '(not given)'}\nMost recent steps, newest first:\n${steps}`,
  })
  if (!r.isAnswered) return undefined
  const text = r.text.replace(/\s+/g, ' ').trim().replace(/^["']|["'.]$/g, '')
  return text ? short(text, 110) : undefined
}

/** Zooms the galaxy pane to one session ('' for all) and opens it. */
async function pick($: EngineInterface, sid: string): Promise<void> {
  await $.state.set(ZOOM_REF, sid)
  await $.state.set(AGENT_REF, '')
  await $.ui.open({ id: PANE, title: TITLE, backgroundColor: SPACE })
}

/** Pins one agent's card in the pane ('' for the default card) and opens it. */
async function pickAgent($: EngineInterface, id: string): Promise<void> {
  await $.state.set(AGENT_REF, id)
  await $.ui.open({ id: PANE, title: TITLE, backgroundColor: SPACE })
}

/** Every session's view: this one from its stats, the others from their files. */
/**
 * The account's rate-limit windows as of now. Each session only holds the
 * reading from its own last API response, so an idle session keeps an old
 * figure: take the newest reading any session has (the latest window, and
 * within one window the highest fill), and show a window whose reset time has
 * passed as empty, since nothing has been used in the new one yet.
 */
function accountLimits(snaps: Snap[], now: number): Map<string, Gauge> {
  const best = new Map<string, Gauge>()
  for (const sn of snaps)
    for (const g of sn.gauges) {
      if (!g.kind || g.percent === undefined) continue
      const cur = best.get(g.kind)
      const newer = !cur || (g.resetsAt ?? 0) > (cur.resetsAt ?? 0)
      const fuller = cur && (g.resetsAt ?? 0) === (cur.resetsAt ?? 0) && g.percent > (cur.percent ?? 0)
      if (newer || fuller) best.set(g.kind, g)
    }
  const out = new Map<string, Gauge>()
  for (const [kind, g] of best) {
    if (g.resetsAt !== undefined && g.resetsAt <= now) out.set(kind, { ...g, percent: 0, detail: 'reset · none used yet' })
    else out.set(kind, { ...g, detail: g.resetsAt === undefined ? g.detail : resetsIn(new Date(g.resetsAt).toISOString(), now) })
  }
  return out
}

function withLimits(snap: Snap, limits: Map<string, Gauge>): Snap {
  return { ...snap, gauges: snap.gauges.map(g => (g.kind && limits.get(g.kind)) || g) }
}

async function viewsNow($: EngineInterface, now: number, self: Snap, cache: OthersCache): Promise<SessionView[]> {
  const others = await readOthers($, sharedDir($.plugin.root), self.sid, now, cache)
  const limits = accountLimits([self, ...others], now)
  return [viewOf(withLimits(self, limits), true, now), ...others.map(o => viewOf(withLimits(o, limits), false, now))]
}

/** Builds this session's snapshot from what the ticker last read. */
async function selfSnap($: EngineInterface, now: number, stats: AgentStats, title: string | undefined, info: Info | undefined): Promise<Snap> {
  return buildSnap($, now, stats, title, await sessionInfo($, now, info))
}

function usageAlt(u: UsageView): string {
  const g = u.gauges.map(x => `${x.label} ${x.percent === undefined ? '—' : Math.round(x.percent) + '%'}`).join(' · ')
  return `${g}${u.cost === undefined ? '' : ` · $${u.cost.toFixed(2)}`} · ${u.minutes}m session`
}

export const register: Register = on => {
  let autoOpened = false
  let ticker: { cancel: () => void } | undefined
  // The last drawing and what it was built from. A scroll, the refresh and any
  // other redraw re-run the Pane hook; handing back the same source when
  // nothing visible changed keeps the surface from reloading the drawing's
  // frame, which is what flickered.
  let cached: { key: string; shape: string; at: number; svg: string; h: number } | undefined
  // The pane's height in drawing units, once the pane has drawn.
  let paneHeight: number | undefined
  // This session's stats and name as the ticker last read them. The Pane hook
  // reads these, not $.state: a state read subscribes the hook, and every
  // tool call writes the stats, so the pane would redraw (and its frame
  // reload, which flickers) on every tool call.
  let mirror: { stats: AgentStats; title?: string } = { stats: {} }
  // The session the pane is zoomed to ('' for all), as a render last read it,
  // and the sessions the pane last drew, for the band's buttons.
  let zoom = ''
  let agentPick = ''
  let lastViews: { sid: string; title: string; isSelf: boolean; agents: { id: string; name: string; model?: string }[] }[] = []
  const titleCache: TitleCache = { mtimeMs: 0, checkedAt: 0 }
  const othersCache: OthersCache = new Map()
  let info: Info | undefined
  // Whether the pane is open: while it is closed nothing reads the other
  // sessions or builds a drawing (this session still shares its snapshot).
  let paneOpen = false
  // The last snapshot written, minus its timestamp, and when: the file is
  // rewritten when its content changes, and every 15s as a heartbeat.
  let published = { body: '', at: 0 }

  // Rebuilds the drawing when due and says whether it did. Any new source
  // reloads the drawing's frame, which flashes and drops a zoomed-in galaxy.
  // So rebuild at once only when its shape changes (a session or agent comes
  // or goes, a status or name changes, the pane resizes); numbers alone (tool
  // calls, cost, context, the current tool) refresh at most every 30s.
  const rebuildIfDue = (views: SessionView[], now: number, minHeight: number): boolean => {
    lastViews = views.map(v => ({
      sid: v.sid,
      title: v.title,
      isSelf: v.isSelf,
      agents: v.rows.map(r => ({ id: r.id, name: r.name, model: r.model })),
    }))
    // A pinned agent's card replaces the session's default card (and gets the
    // reticle in its galaxy). 'main' is in every session, so pin it only in the
    // one the pane shows.
    const shownSid = zoom || (views.length === 1 ? views[0]!.sid : '')
    views = views.map(v =>
      agentPick && (agentPick === 'main' ? v.sid === shownSid : v.rows.some(r => r.id === agentPick))
        ? { ...v, defaultId: agentPick }
        : v,
    )
    const key = JSON.stringify([views, minHeight, zoom])
    const shape = JSON.stringify([
      minHeight,
      zoom,
      views.map(v => [v.sid, v.title, v.model, v.defaultId, v.bodies.map(b => [b.id, b.name, b.status])]),
    ])
    const due = !cached || cached.shape !== shape || (cached.key !== key && now - cached.at >= REFRESH_MS)
    if (due) cached = { key, shape, at: now, ...panelSvg(views, now, minHeight, zoom) }
    return due
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'galaxy', description: 'Open the agent galaxy pane' })
    ticker?.cancel()
    // Every 5s: read this session's stats, share its snapshot with the other
    // sessions, and ask the pane to redraw only when a rebuild is due.
    const tick = async () => {
      const now = await $.clock.now()
      info = await sessionInfo($, now, info)
      const { value: stats = {} } = await $.state.get(STATS)
      const { value: fallback } = await $.state.get(TITLE_REF)
      // The app's own name for the session first; else the title it started with.
      const appTitle = await transcriptTitle($, info.sid, info.cwd, now, titleCache)
      const title = appTitle ? short(appTitle, 40) : fallback
      // Summaries for this session's running agents (main included while it
      // works): at most two per tick, each at most every 30s, and only when the
      // agent's activity changed since its last summary.
      const due = [
        ...(stats['main'] ? [{ id: 'main', name: 'main', type: 'orchestrator' }] : []),
      ]
        .filter(a => {
          const st = stats[a.id]
          return st && st.calls > 0 && st.summaryKey !== activityKey(st) && now - (st.summaryAt ?? 0) >= 30_000
        })
        .slice(0, 1)
      for (const a of due) {
        const st = stats[a.id]!
        const text = await summarizeAgent($, a.name, a.type, st).catch(() => undefined)
        if (!text) {
          // Back off on a failed call too, or it is retried on every tick.
          stats[a.id] = { ...st, summaryAt: now }
          await editStats($, cur => (cur[a.id] ? { ...cur, [a.id]: { ...cur[a.id]!, summaryAt: now } } : cur))
          continue
        }
        const key = activityKey(st)
        await editStats($, cur => (cur[a.id] ? { ...cur, [a.id]: { ...cur[a.id]!, summary: text, summaryKey: key, summaryAt: now } } : cur))
        stats[a.id] = { ...st, summary: text, summaryKey: key, summaryAt: now }
      }
      mirror = { stats, title }
      const self = await buildSnap($, now, stats, title, info)
      const body = JSON.stringify({ ...self, updatedAt: 0, minutes: 0 })
      if (body !== published.body || now - published.at >= 15_000) {
        await publish($, self)
        published = { body, at: now }
      }
      if (paneOpen && paneHeight !== undefined && rebuildIfDue(await viewsNow($, now, self, othersCache), now, paneHeight)) {
        $.ui.invalidate('ui.render')
      }
    }
    // One tick at a time: a slow summary or file read must not let the next
    // tick start on the same stale stats.
    let busy = false
    const guarded = async () => {
      if (busy) return
      busy = true
      try {
        await tick()
      } catch {
        // Try again next tick.
      } finally {
        busy = false
      }
    }
    ticker = $.clock.every(5000, () => void guarded())
    void guarded()

    return next(e)
  })

  // The session's name when it starts with one (a resume); new sessions get
  // theirs later, read from the transcript by the ticker.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.session_title) await $.state.set(TITLE_REF, short(e.session_title, 40))
    return next(e)
  })

  on('command.run', { command: 'galaxy' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE, backgroundColor: SPACE })

    return { text: 'Agent galaxy opened.' }
  })

  on('agent.spawn', async ($, e, next) => {
    const res = await next(e)
    const id = 'agentId' in res ? res.agentId : undefined
    if (id) {
      const now = await $.clock.now()
      const fresh: AgentStat = { prompt: short(e.prompt, 280), calls: 0, startedAt: now, recent: [] }
      await editStats($, s => ({ ...s, [id]: { ...fresh, ...s[id], prompt: fresh.prompt } }))
      if (!autoOpened) {
        autoOpened = true
        void $.ui.open({ id: PANE, title: TITLE, backgroundColor: SPACE })
      }
    }

    return res
  })

  on('tool.call', async ($, e, next) => {
    const id = e.agentId ?? 'main'
    const now = await $.clock.now()
    const arg = summarize(e.tool, e)
    await editStats($, s => {
      const cur: AgentStat = s[id] ?? { calls: 0, startedAt: now, recent: [] }
      return {
        ...s,
        [id]: {
          ...cur,
          calls: cur.calls + 1,
          lastTool: e.tool,
          lastArg: arg,
          recent: [{ tool: e.tool, arg }, ...cur.recent].slice(0, 4),
        },
      }
    })

    // The main agent's edits: which files, and lines added and removed.
    const input = e as unknown as Record<string, unknown>
    const path = typeof input['file_path'] === 'string' ? (input['file_path'] as string) : undefined
    const isEdit = e.tool === 'Edit' || e.tool === 'Write'
    if (id !== 'main' || !isEdit || !path) return next(e)

    // A Write's old text, to count lines removed; skipped for big files, whose
    // count then shows the new text as all added.
    let before = ''
    if (e.tool === 'Write') {
      try {
        if ((await $.fs.stat(path)).size <= 512 * 1024) before = await $.fs.read(path)
      } catch {
        before = ''
      }
    }
    const res = await next(e)
    if (res.deny || res.isError) return res

    let delta = { add: 0, del: 0 }
    if (e.tool === 'Write') delta = lineDelta(before, String(input['content'] ?? ''))
    else delta = lineDelta(String(input['old_string'] ?? ''), String(input['new_string'] ?? ''))
    const cwd = await $.session.cwd()
    const rel = path.startsWith(cwd + '/') ? path.slice(cwd.length + 1) : path
    await editStats($, s => {
      const cur: AgentStat = s['main'] ?? { calls: 0, startedAt: now, recent: [] }
      const prev = (cur.files ?? []).find(fe => fe.path === rel)
      const entry: FileEdit = { path: rel, add: (prev?.add ?? 0) + delta.add, del: (prev?.del ?? 0) + delta.del }
      return { ...s, main: { ...cur, files: [entry, ...(cur.files ?? []).filter(fe => fe.path !== rel)].slice(0, 20) } }
    })

    return res
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) paneOpen = false
    return next(e)
  })

  // The "✦ Agents" button above the prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const agents = await $.agent.list()
    const running = agents.filter(a => toStatus(a.status) === 'run').length
    const { Box, Button, Text } = $.ui.resolve(e)
    const { value: picked = '' } = await $.state.get(ZOOM_REF)
    const { value: pinned = '' } = await $.state.get(AGENT_REF)
    // With several sessions on screen, one button per session zooms the pane to
    // it (and opens the pane); All zooms back out. The drawing can't take
    // clicks, so this is where zooming lives.
    const show = lastViews.length > 1
    // The session whose agents get buttons: the picked one, else the only one.
    const shown = lastViews.find(v => v.sid === picked) ?? (lastViews.length === 1 ? lastViews[0] : undefined)
    const pinnedHere = shown?.agents.some(a => a.id === pinned) ? pinned : ''

    // gap between the rows: the band lays out a row of buttons as one line of
    // text, but the desktop draws a button taller, so without it they overlap.
    return (
      <Box flexDirection="column" gap={1}>
      <Box flexWrap="wrap" gap={1}>
        <Button key="open-galaxy" plain onPress={() => $.ui.open({ id: PANE, title: TITLE, backgroundColor: SPACE })}>
          <Text color="#c4b5fd">✦ Agents</Text>
          {agents.length > 0 && (
            <Text dimColor>
              {' '}
              · {agents.length} {running > 0 ? `· ${running} running` : ''}
            </Text>
          )}
        </Button>
        {show && (
          <Button key="zoom-all" variant={picked === '' ? 'primary' : 'secondary'} label="All" onPress={() => pick($, '')} />
        )}
        {show &&
          lastViews.map(v => (
            <Button
              key={`zoom-${v.sid}`}
              variant={picked === v.sid ? 'primary' : 'secondary'}
              label={short(v.title, 18) + (v.isSelf ? ' (you)' : '')}
              onPress={() => pick($, v.sid)}
            />
          ))}
      </Box>
      {shown && shown.agents.length > 1 && (
        // Extra room above the agent row: with the column's gap alone the
        // rows of buttons sit nearly touching.
        <Box flexWrap="wrap" gap={1} marginTop={1}>
          <Text dimColor>Agents:</Text>
          {shown.agents.map(a => (
            <Button
              key={`agent-${shown.sid}-${a.id}`}
              variant={(pinnedHere || 'main') === a.id ? 'primary' : 'secondary'}
              label={a.model ? `${short(a.name, 12)} · ${a.model.split(' ')[0]}` : short(a.name, 16)}
              onPress={() => pickAgent($, a.id)}
            />
          ))}
          {shown.isSelf && pinnedHere && pinnedHere !== 'main' && (
            <Button key="open-transcript" label="Open transcript" onPress={() => $.ui.view({ agentId: pinnedHere })} />
          )}
        </Box>
      )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const now = await $.clock.now()
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    paneOpen = true
    const Svg = 'Svg' in ui ? ui.Svg : undefined

    if (Svg) {
      // The pane's height, so no app grey shows below and nothing overflows to
      // scroll: the desktop draws a row at about 20px.
      const minHeight = Math.max(640, e.props.scroll.bodyRows * 20)
      // Redraws come from the ticker when a rebuild is due, or from the app
      // (a scroll, a resize): hand back the drawing as it is unless the pane's
      // height changed or there is none yet.
      // Reading the zoom subscribes this hook to it: a pick in the band
      // redraws the pane once, which is wanted. (Stats are not read here.)
      const { value: z = '' } = await $.state.get(ZOOM_REF)
      const { value: ag = '' } = await $.state.get(AGENT_REF)
      if (!cached || paneHeight !== minHeight || z !== zoom || ag !== agentPick) {
        paneHeight = minHeight
        zoom = z
        agentPick = ag
        rebuildIfDue(await viewsNow($, now, await selfSnap($, now, mirror.stats, mirror.title, info), othersCache), now, minHeight)
      }
      if (!cached) return <Text dimColor>Agent galaxy</Text>

      // The whole pane is this one drawing: no controls beside it, so nothing
      // of the app's own background shows.
      return <Svg source={cached.svg} alt="Agent galaxy" width={PANEL_W} height={cached.h} isInteractive />
    }

    // Terminal: no Svg there, so a plain text layout of every session.
    const views = await viewsNow($, now, await selfSnap($, now, mirror.stats, mirror.title, info), othersCache)
    return (
      <Box flexDirection="column" gap={1}>
        {views.map(v => (
          <Box key={`s-${v.sid}`} flexDirection="column">
            <Text bold color={v.isSelf ? '#ffd58a' : '#c4b5fd'}>
              ✦ {v.title}
              <Text dimColor>
                {' '}
                · {prettyModel(v.model)}
                {v.isSelf ? ' · this session' : ''}
              </Text>
            </Text>
            <Text mono dimColor>
              {usageAlt(v.usage)}
            </Text>
            {v.rows.map(r => (
              <Text key={`r-${v.sid}-${r.id}`}>
                <Text color={r.color}>● </Text>
                {r.name}
                <Text dimColor> {r.kind} </Text>
                <Text color={r.statusColor}>{r.label}</Text>
              </Text>
            ))}
          </Box>
        ))}
      </Box>
    )
  })
}
