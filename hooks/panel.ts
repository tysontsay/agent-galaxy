// The whole Agents pane as one tall SVG, so none of the app's grey shows:
// near-black space with a central glow (space.ts), one galaxy per open session
// on this machine, and the shown session's usage strip and agent card as glass
// boxes at the bottom.
//
// With one session its galaxy is shown full size. With several, they are
// scattered across the sky at sizes that follow how many agents each runs.
// The drawing takes no clicks (see panelSvg): the session buttons in the band
// above the prompt choose which galaxy is shown full size, with its boxes.
// The card shows the session's default agent, or the one pinned with the
// agent buttons there.

import { CX, CY, W, esc, extentBelow, f, galaxyContent, hashStr, rng } from './galaxy'
import type { Body, Status, Style } from './galaxy'
import { spaceSvg } from './space'
import { USAGE_H, usageSvg } from './usage'
import type { UsageView } from './usage'

export const PANEL_W = W
const SPACE = '#04050b'

export type Card = {
  id: string
  name: string
  kind: string
  status: Status
  statusLabel: string
  statusColor: string
  color: string
  prompt?: string
  meta: string
  now?: { label: string; text: string }
  recent: string[]
  /** One plain sentence on what the agent is working on now. */
  summary?: string
  /** For the main agent: the repo or folder it works in, shown in place of the prompt. */
  place?: string
  /** For the main agent: files it edited, shown in place of its commands. */
  files?: { path: string; add: number; del: number }[]
}

export type ListRow = { id: string; name: string; kind: string; label: string; statusColor: string; color: string; model?: string }

/** One session as the panel draws it. */
export type SessionView = {
  sid: string
  title: string
  model: string
  isSelf: boolean
  style: Style
  bodies: Body[]
  defaultId: string
  usage: UsageView
  cards: Card[]
  rows: ListRow[]
}

const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'
const PAD = 12
const BOX_X = 10
const BOX_W = W - BOX_X * 2
const GAP = 10
const BOTTOM = 14

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/**
 * Where the galaxies sit: the vertical center, in panel units, of the full-size
 * galaxy (one session, or the one picked above the prompt) and of the cluster of
 * galaxies (several sessions). `h` is the panel's height, `boxesTop` where the
 * boxes at the bottom begin.
 */
export function galaxyCenterY(h: number, boxesTop: number, below: number): number {
  // Aim a third of the way down (two thirds up from the bottom), but keep the
  // galaxy's lowest planets and labels (`below`, measured) clear of the boxes
  // and the count line above them.
  return Math.min(boxesTop - below - 20, Math.max(TOP_ROOM, h / 3))
}

/** Room above a full-size galaxy's center: the heading and the upper orbits. */
const TOP_ROOM = 120

function wrap(text: string, perLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    if ((line + ' ' + w).trim().length > perLine) {
      if (line) lines.push(line)
      line = w
      if (lines.length === maxLines) break
    } else line = (line + ' ' + w).trim()
  }
  if (lines.length < maxLines && line) lines.push(line)
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = cut(lines[maxLines - 1]! + ' …', perLine)
  }
  return lines
}

/** Places a whole <svg> document at a spot inside the panel. */
function nest(svg: string, x: number, y: number, w: number, h: number): string {
  return svg.replace('width="100%" height="100%"', `x="${x}" y="${y}" width="${w}" height="${h}"`)
}

function glass(y: number, h: number, stroke: string, strokeOpacity: number): string {
  return `<rect x="${BOX_X + 0.5}" y="${y + 0.5}" width="${BOX_W - 1}" height="${h - 1}" rx="12" fill="#0b0c1f" fill-opacity=".72" stroke="${stroke}" stroke-opacity="${strokeOpacity}"/>`
}

function cardBody(c: Card, y: number): { svg: string; h: number } {
  const x = BOX_X + PAD
  const right = BOX_X + BOX_W - PAD
  let body = ''
  let cy = y + PAD + 12
  // Fit the name, then the kind, into the room left of the status label, so a
  // long name never runs into it (13px: ~7.6 per char bold, ~6.8 regular).
  const room = right - x - c.statusLabel.length * 6.6 - 24
  const nameChars = Math.max(4, Math.min(c.name.length, Math.floor(room / 7.6)))
  const kindChars = Math.floor((room - Math.min(c.name.length, nameChars) * 7.6 - 6) / 6.8)
  const kind = kindChars >= 5 ? `<tspan font-weight="400" fill="#9296c2"> ${esc(cut(c.kind, kindChars))}</tspan>` : ''
  body += `<text x="${x}" y="${cy}" font-family="${SANS}" font-size="13" font-weight="600" fill="${c.color}">${esc(cut(c.name, nameChars))}${kind}</text>`
  body += `<circle cx="${f(right - c.statusLabel.length * 6.4 - 9)}" cy="${cy - 4}" r="3.5" fill="${c.statusColor}"/>`
  body += `<text x="${right}" y="${cy}" text-anchor="end" font-family="${SANS}" font-size="11.5" font-weight="500" fill="${c.statusColor}">${esc(c.statusLabel)}</text>`
  // What it's working on, in words, up top.
  if (c.summary) {
    cy += 4
    for (const line of wrap(c.summary, 50, 2)) {
      cy += 16
      body += `<text x="${x}" y="${cy}" font-family="${SANS}" font-size="12.5" fill="#eceeff">${esc(line)}</text>`
    }
  }
  if (c.place) {
    cy += 17
    body += `<text x="${x}" y="${cy}" font-family="${MONO}" font-size="10.5" fill="#c4b5fd"><tspan fill="#5b5f8a" font-size="8.5" letter-spacing="1">REPO  </tspan>${esc(cut(c.place, 44))}</text>`
  } else if (c.prompt) {
    // The task it was given, smaller and dimmer than the summary.
    cy += 4
    wrap(c.prompt, 60, 2).forEach((line, i) => {
      cy += 14
      body += `<text x="${x}" y="${cy}" font-family="${SANS}" font-size="10.5" fill="#8f93bd">${i === 0 ? `<tspan fill="#5b5f8a" font-family="${MONO}" font-size="8.5" letter-spacing="1">TASK  </tspan>` : ''}${esc(line)}</text>`
    })
  }
  cy += 17
  body += `<text x="${x}" y="${cy}" font-family="${MONO}" font-size="10" fill="#9296c2">${esc(c.meta)}</text>`
  if (c.files) {
    if (c.files.length === 0) {
      cy += 17
      body += `<text x="${x}" y="${cy}" font-family="${SANS}" font-size="10.5" fill="#7d81ad">No files edited yet</text>`
    }
    for (const fl of c.files.slice(0, 6)) {
      cy += 15
      body += `<text x="${x}" y="${cy}" font-family="${MONO}" font-size="10" fill="#d4d6f5">${esc(cut(fl.path, 40))}</text>`
      body += `<text x="${right}" y="${cy}" text-anchor="end" font-family="${MONO}" font-size="10"><tspan fill="#4ade80">+${fl.add}</tspan><tspan fill="#f87171"> −${fl.del}</tspan></text>`
    }
    if (c.files.length > 6) {
      cy += 14
      body += `<text x="${x}" y="${cy}" font-family="${SANS}" font-size="9.5" fill="#5b5f8a">and ${c.files.length - 6} more</text>`
    }
    return { svg: body, h: cy - y + PAD }
  }
  if (c.now) {
    cy += 18
    body += `<rect x="${x - 4}" y="${cy - 12}" width="${BOX_W - PAD * 2 + 8}" height="17" rx="5" fill="#000" fill-opacity=".28"/>`
    body += `<text x="${x}" y="${cy}" font-family="${MONO}" font-size="10" fill="#eceeff"><tspan fill="#5b5f8a" font-size="8.5" letter-spacing="1">${esc(c.now.label)}  </tspan>${esc(cut(c.now.text, 48))}</text>`
  }
  for (const r of c.recent.slice(0, 3)) {
    cy += 15
    body += `<text x="${x + 34}" y="${cy}" font-family="${MONO}" font-size="9.5" fill="#7d81ad">${esc(cut(r, 50))}</text>`
  }
  return { svg: body, h: cy - y + PAD }
}

/** One session's boxes (usage strip and agent card), built from y = 0. */
function detailsSvg(s: SessionView, si: number, isDefault: boolean): { svg: string; h: number } {
  const uh = Math.round((USAGE_H * BOX_W) / W)
  let out = nest(usageSvg(s.usage), BOX_X, 0, BOX_W, uh)
  let y = uh + GAP

  // One card: the session's default agent, or the one pinned with the agent
  // buttons above the prompt.
  const card = s.cards.find(c => c.id === s.defaultId) ?? s.cards[0]!
  const built = cardBody(card, y)
  out += glass(y, built.h, card.color, 0.85) + built.svg
  y += built.h
  return { svg: `<g class="det d${si}${isDefault ? ' def' : ''}">${out}</g>`, h: y }
}

type Spot = { x: number; y: number; s: number }

/**
 * Spreads galaxies over the whole sky between `top` and `bottom`, largest
 * first. Each takes the best of many candidate spots: the one farthest from
 * the galaxies already placed and from the panel's edges, so they fill the
 * space instead of bunching up. Seeded by the session ids, so the layout holds
 * still between redraws.
 */
function scatter(sessions: SessionView[], top: number, bottom: number, below: number[]): Spot[] {
  const n = sessions.length
  const height = Math.max(120, bottom - top)
  // Size from the room each galaxy gets, a little larger for busier sessions.
  const roomy = Math.sqrt((W * height) / n) / 350
  const base = Math.max(0.26, Math.min(0.56, roomy * 0.9))
  const sizes = sessions.map(s => base * (0.85 + 0.3 * Math.min(1, s.bodies.length / 6)) * (s.isSelf ? 1.06 : 1))
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b]! - sizes[a]!)
  const rand = rng(Math.floor(hashStr(sessions.map(s => s.sid).join('|')) * 2147483647))
  const placed: { cx: number; cy: number; r: number }[] = []
  const spots: Spot[] = new Array(n)
  for (const i of order) {
    const s = sizes[i]!
    const rx = 175 * s // dust half-width
    const up = 120 * s // above the star
    const down = Math.min(150, Math.max(110, below[i]!)) * s + 26 // planets and the label below
    const r = 160 * s
    let best = { x: W / 2, y: (top + bottom) / 2, score: -Infinity }
    for (let k = 0; k < 160; k++) {
      const x = rx + 4 + rand() * Math.max(1, W - 2 * rx - 8)
      const y = top + up + rand() * Math.max(1, height - up - down)
      const apart = placed.length ? Math.min(...placed.map(p => Math.hypot(p.cx - x, (p.cy - y) * 1.15) - p.r - r)) : 1e6
      const edge = Math.min(x - rx, W - x - rx, y - up - top, bottom - y - down)
      const score = Math.min(apart, edge * 2.2 + 40)
      if (score > best.score) best = { x, y, score }
    }
    placed.push({ cx: best.x, cy: best.y, r })
    spots[i] = { x: best.x - CX * s, y: best.y - CY * s, s }
  }
  return spots
}

function detCss(): string {
  return '.det{display:none}.det.def{display:inline}'
}

export function prettyModel(id: string): string {
  const m = id.replace(/^claude-/, '').replace(/\[.*\]$/, '')
  const parts = m.split('-')
  const head = parts[0] ?? m
  const fam = head ? head[0]!.toUpperCase() + head.slice(1) : m
  const ver = parts.slice(1).filter(p => /^\d+$/.test(p)).join('.')
  return ver ? `${fam} ${ver}` : fam
}

/** The panel at one level of detail; `detail` thins dust and stars to fit the size cap. */
function build(sessions: SessionView[], nowMs: number, minHeight: number, detail: number, total: number): { svg: string; h: number } {
  const n = sessions.length
  const solo = n === 1

  const dets = sessions.map((s, i) => detailsSvg(s, i, solo || s.isSelf))
  const maxDet = Math.max(...dets.map(d => d.h))
  const below = sessions.map(s => extentBelow(s.bodies, s.style))
  // Tall enough that the galaxy (or the cluster) never overlaps the boxes; a
  // pane shorter than that scrolls rather than overlapping.
  const need = solo ? TOP_ROOM + below[0]! + 20 : 120 + 150 * Math.ceil(n / 2)
  const h = Math.ceil(Math.max(minHeight, need + maxDet + BOTTOM))
  const boxesTop = h - BOTTOM - maxDet
  const gcy = galaxyCenterY(h, boxesTop, solo ? below[0]! : 120)

  const dustEach = Math.round((solo ? 460 : 300 / Math.sqrt(n)) * detail)
  const spots: Spot[] = solo
    ? [{ x: W / 2 - CX, y: gcy - CY, s: 1 }]
    : scatter(sessions, 44, boxesTop - 18, below)

  let galaxies = ''
  let labels = ''
  let heads = ''
  sessions.forEach((s, i) => {
    const sp = spots[i]!
    const content = galaxyContent(s.bodies, s.style, s.defaultId, nowMs, {
      prefix: `s${i}`,
      dust: dustEach,
      coreName: 'main',
      coreSub: prettyModel(s.model),
    })
    const hit = `<circle cx="${CX}" cy="${CY}" r="175" fill="#000" fill-opacity="0"/>`
    const inner = `<g transform="translate(${f(sp.x)} ${f(sp.y)}) scale(${sp.s.toFixed(4)})">${hit}${content}</g>`
    galaxies += `<g class="gal${solo ? ' solo' : ''} g${i}">${inner}</g>`

    const name = cut(s.title, 30)
    const ctx = s.usage.gauges[0]?.percent
    const sub = `${prettyModel(s.model)} · ${s.bodies.length} agent${s.bodies.length === 1 ? '' : 's'}${ctx === undefined ? '' : ` · ${Math.round(ctx)}% context`}${s.isSelf ? ' · you' : ''}`
    if (solo) {
      heads += `<text x="${W / 2}" y="24" text-anchor="middle" font-family="${SANS}" font-size="10.5" font-weight="500" fill="#c9cbea">${esc(name)}</text><text x="${W / 2}" y="36" text-anchor="middle" font-family="${MONO}" font-size="8" fill="#5b5f8a">${esc(sub)}</text>`
      if (total > 1)
        heads += `<text x="${W / 2}" y="47" text-anchor="middle" font-family="${MONO}" font-size="7.5" fill="#4a4e78">pick All above the prompt to see all ${total} sessions</text>`
    } else {
      const lx = sp.x + CX * sp.s
      const ly = sp.y + (CY + Math.min(150, Math.max(110, below[i]!))) * sp.s + 12
      // Centered under the galaxy, but slid in so both lines stay within 8..W-8.
      const half = Math.min(W / 2 - 8, Math.max(name.length * 5.4, sub.length * 4.9) / 2)
      const tx = Math.min(W - 8 - half, Math.max(8 + half, lx))
      const anchor = 'middle'
      labels += `<g class="ulbl"><text x="${f(tx)}" y="${f(ly)}" text-anchor="${anchor}" font-family="${SANS}" font-size="9.5" font-weight="500" fill="${s.isSelf ? '#e8d3a6' : '#c9cbea'}" stroke="#04050b" stroke-width="2.5" paint-order="stroke">${esc(name)}</text><text x="${f(tx)}" y="${f(ly + 10.5)}" text-anchor="${anchor}" font-family="${MONO}" font-size="8" fill="#6f73a0" stroke="#04050b" stroke-width="2.5" paint-order="stroke">${esc(sub)}</text></g>`
    }
  })
  if (!solo) {
    const agents = sessions.reduce((k, s) => k + s.bodies.length, 0)
    heads += `<text class="uhead" x="${W / 2}" y="24" text-anchor="middle" font-family="${MONO}" font-size="9" letter-spacing="1" fill="#5b5f8a">${n} SESSIONS · ${agents} AGENTS · PICK ONE ABOVE THE PROMPT</text>`
  }

  let boxes = ''
  dets.forEach(d => {
    boxes += `<g transform="translate(0 ${f(h - BOTTOM - d.h)})">${d.svg}</g>`
  })

  const self = sessions.find(s => s.isSelf) ?? sessions[0]!
  const active = self.bodies.filter(b => b.status === 'run').length
  const count = `<text x="${BOX_X + 4}" y="${f(boxesTop - 9)}" font-family="${MONO}" font-size="9" letter-spacing="1" fill="#5b5f8a">${self.bodies.length} BODIES · ${active} ACTIVE</text>`

  const css = `<style>${detCss()}${solo ? '' : '.gal .lbl{opacity:0}'}</style>`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMin meet" overflow="visible" style="display:block;background:${SPACE}">` +
    css +
    `<rect x="-2000" y="-2000" width="${W + 4000}" height="${h + 4000}" fill="${SPACE}"/>` +
    nest(spaceSvg(nowMs, W, h, W / 2, gcy, detail), 0, 0, W, h) +
    heads +
    galaxies +
    labels +
    (solo ? count : '') +
    boxes +
    `</svg>`
  return { svg, h }
}

/** The SVG source limit the surface holds a drawing to, less some headroom. */
const MAX_SOURCE = 128000

/**
 * The panel: every session's galaxy, or only the one `zoomSid` names, full
 * size. The drawing takes no clicks (the app's frame filters links and form
 * controls, and a Box takes no presses), so the zoom is chosen with the
 * session buttons in the band above the prompt.
 */
export function panelSvg(sessions: SessionView[], nowMs: number, minHeight: number, zoomSid = ''): { svg: string; h: number } {
  const zoomed = sessions.find(s => s.sid === zoomSid)
  let shown = zoomed ? [zoomed] : sessions
  // Thin dust and stars first; if even the sparsest drawing is too big, drop
  // other sessions (fewest agents first, never this one) until it fits, since
  // the surface refuses a source over its limit.
  for (;;) {
    for (const detail of [1, 0.7, 0.5, 0.35, 0.22, 0.12]) {
      const out = build(shown, nowMs, minHeight, detail, sessions.length)
      if (out.svg.length <= MAX_SOURCE) return out
    }
    const drop = shown
      .map((s, i) => ({ i, s }))
      .filter(x => !x.s.isSelf)
      .sort((a, b) => a.s.bodies.length - b.s.bodies.length)[0]
    if (!drop || shown.length <= 1) return build(shown, nowMs, minHeight, 0.05, sessions.length)
    shown = shown.filter((_, i) => i !== drop.i)
  }
}
