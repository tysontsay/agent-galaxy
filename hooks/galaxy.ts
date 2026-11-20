// One session's galaxy as SVG markup in its own 380×340 frame (no <svg>
// wrapper: the panel places and scales it). Each session gets its own look from
// a style seeded by its id: tilt, flattening, arm count and winding, dust
// palette and core tint. Orbits are uneven: each planet has its own radius,
// eccentricity and tilt. All motion is SMIL with negative `begin` offsets taken
// from the clock, so a redraw continues the orbits instead of restarting them.

export type Status = 'run' | 'wait' | 'done' | 'fail'

export type Body = {
  id: string
  name: string
  sub?: string
  status: Status
  color: string
  r: number
  sz: number
  ring: boolean
  a0: number
  /** Orbit's own flattening, times the galaxy's. */
  ecc: number
  /** Orbit's own tilt, added to the galaxy's, in radians. */
  tiltOff: number
}

export type Style = {
  tilt: number
  flat: number
  arms: number
  wind: number
  palette: [string, string, string]
  core: string
  seed: number
}

export const STATUS_COLOR: Record<Status, string> = {
  run: '#5eead4',
  wait: '#fbbf24',
  done: '#94a3b8',
  fail: '#f87171',
}

export const W = 380
export const H = 340
export const CX = W / 2
export const CY = H / 2 - 6
const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

const PALETTES: [string, string, string][] = [
  ['#ffe7c2', '#c4b5fd', '#60a5fa'],
  ['#fff1d6', '#f9a8d4', '#a78bfa'],
  ['#e0fbff', '#5eead4', '#3b82f6'],
  ['#ffedd5', '#fb923c', '#db2777'],
  ['#f5f3ff', '#a5b4fc', '#22d3ee'],
]
const CORES = ['#ffd58a', '#ffe0ef', '#d6f5ff', '#fff0c2', '#e9dcff']

export const f = (n: number) => n.toFixed(1)
export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A stable number in [0, 1) for a string. */
export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

export function styleFor(key: string): Style {
  const r = rng(Math.floor(hashStr(key) * 2147483647))
  return {
    tilt: -0.45 + r() * 0.6,
    flat: 0.36 + r() * 0.18,
    arms: 2 + Math.floor(r() * 3),
    wind: 3.4 + r() * 2.4,
    palette: PALETTES[Math.floor(r() * PALETTES.length)]!,
    core: CORES[Math.floor(r() * CORES.length)]!,
    seed: Math.floor(r() * 1e9),
  }
}

function hexRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export function mix(a: string, b: string, k: number): string {
  const x = hexRgb(a)
  const y = hexRgb(b)
  return (
    '#' +
    x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('')
  )
}

function proj(st: Style, r: number, a: number, tiltOff = 0, ecc = 1): [number, number] {
  const t = st.tilt + tiltOff
  const x = r * Math.cos(a)
  const y = r * Math.sin(a) * st.flat * ecc
  const c = Math.cos(t)
  const s = Math.sin(t)
  return [CX + x * c - y * s, CY + x * s + y * c]
}

function orbitPath(st: Style, b: Pick<Body, 'r' | 'tiltOff' | 'ecc'>): string {
  const [x0, y0] = proj(st, b.r, 0, b.tiltOff, b.ecc)
  const [x1, y1] = proj(st, b.r, Math.PI, b.tiltOff, b.ecc)
  const deg = ((st.tilt + b.tiltOff) * 180) / Math.PI
  const rx = f(b.r)
  const ry = f(b.r * st.flat * b.ecc)
  return `M${f(x0)} ${f(y0)}A${rx} ${ry} ${f(deg)} 0 1 ${f(x1)} ${f(y1)}A${rx} ${ry} ${f(deg)} 0 1 ${f(x0)} ${f(y0)}Z`
}

export function period(b: Body): number {
  const w = 290 / Math.pow(b.r, 1.5)
  const base = (2 * Math.PI) / w
  return b.status === 'done' ? base * 1.7 : b.status === 'wait' ? base * 9 : base
}

/** Seconds into an animation of `dur` seconds, as a negative `begin`. */
export const begin = (nowS: number, dur: number, shift = 0) => `-${f((((nowS + shift) % dur) + dur) % dur)}s`

function dust(st: Style, nowS: number, count: number): string {
  const rand = rng(st.seed)
  const deg = (st.tilt * 180) / Math.PI
  const [c0, c1, c2] = st.palette
  // Only the inner swirl turns: a rotating group is repainted every frame, so
  // spinning hundreds of particles costs the app's frame steady CPU. The outer
  // arms hold still (at this speed nobody can tell).
  const spin = Math.min(count, 70)
  let pts = ''
  let still = ''
  for (let i = 0; i < count; i++) {
    const arm = i % st.arms
    const t = Math.pow(rand(), 0.75)
    const r = 12 + t * 175 + (rand() - 0.5) * 16 * t
    const a = (arm * 2 * Math.PI) / st.arms + t * st.wind + (rand() - 0.5) * (0.25 + t * 0.6)
    let col = t < 0.35 ? mix(c0, c1, t / 0.35) : mix(c1, c2, Math.min(1, (t - 0.35) / 0.65))
    if (rand() < 0.06) col = '#f9a8d4'
    const o = (1 - t) * 0.5 + 0.08 + rand() * 0.12
    const dot = `<circle cx="${f(r * Math.cos(a))}" cy="${f(r * Math.sin(a))}" r="${f(0.5 + rand() * 0.8)}" fill="${col}" opacity="${f(o)}"/>`
    if (i < spin && t < 0.45) pts += dot
    else still += dot
  }
  const dur = 300 + Math.floor(rand() * 160)
  return `<g transform="translate(${CX} ${CY}) rotate(${f(deg)}) scale(1 ${f(st.flat)})">${still}<g>${pts}<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="${f(dur / 3)}s" begin="${begin(nowS, dur / 3)}" repeatCount="indefinite"/></g></g>`
}

function reticle(x: number, y: number, r: number, nowS: number, col: string): string {
  let ticks = ''
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    ticks += `<line x1="${f(Math.cos(a) * (r + 3))}" y1="${f(Math.sin(a) * (r + 3))}" x2="${f(Math.cos(a) * (r + 8))}" y2="${f(Math.sin(a) * (r + 8))}" stroke="${col}" stroke-width="1.2"/>`
  }
  return `<g transform="translate(${f(x)} ${f(y)})"><g><circle r="${r}" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8" stroke-dasharray="2 4"/>${ticks}<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="12s" begin="${begin(nowS, 12)}" repeatCount="indefinite"/></g></g>`
}

function label(x: number, y: number, name: string, sub: string | undefined, col: string, op: number, bold = false): string {
  // Planet labels are short and small so neighbours don't pile up near the
  // star; the star's own label (bold) keeps its size.
  const stroke = `stroke="#04050b" stroke-width="2.6" stroke-linejoin="round" paint-order="stroke"`
  const nm = bold ? name : name.length > 14 ? name.slice(0, 13) + '…' : name
  const size = bold ? 11 : 9.5
  let out = `<g class="lbl"><text x="${f(x)}" y="${f(y)}" text-anchor="middle" font-family="${SANS}" font-size="${size}" font-weight="${bold ? 600 : 500}" fill="#eceeff" fill-opacity="${f(op)}" ${stroke}>${esc(nm)}</text>`
  if (sub) {
    const max = bold ? 26 : 18
    const s = sub.length > max ? sub.slice(0, max - 1) + '…' : sub
    out += `<text x="${f(x)}" y="${f(y + (bold ? 12 : 10.5))}" text-anchor="middle" font-family="${MONO}" font-size="${bold ? 9.5 : 8}" fill="${col}" fill-opacity="${f(Math.min(1, op + 0.1))}" ${stroke}>${esc(s)}</text>`
  }
  return out + `</g>`
}

// A shining star: a wide soft corona, slow faint god-rays, a hot white point
// with a tight glow, and twinkling diffraction spikes, tinted per galaxy.
function core(st: Style, nowS: number, selected: boolean, px: string, name: string, sub: string): string {
  const tint = st.core
  const spike = (len: number, w: number, deg: number, id: string, op = 1) =>
    `<polygon points="${-len},0 0,${-w} ${len},0 0,${w}" fill="url(#${px}${id})" opacity="${op}" transform="rotate(${deg})"/>`
  const anim = (attr: string, values: string, dur: number, shift = 0) =>
    `<animate attributeName="${attr}" values="${values}" dur="${dur}s" begin="${begin(nowS, dur, shift)}" repeatCount="indefinite"/>`
  const twinkle = (values: string, dur: number, shift = 0) =>
    `<animateTransform attributeName="transform" type="scale" values="${values}" dur="${dur}s" begin="${begin(nowS, dur, shift)}" repeatCount="indefinite"/>`

  let out = ''
  out += `<radialGradient id="${px}corona"><stop offset="0" stop-color="#fff6e0" stop-opacity=".55"/><stop offset=".18" stop-color="${tint}" stop-opacity=".26"/><stop offset=".5" stop-color="${mix(tint, '#a78bfa', 0.5)}" stop-opacity=".08"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></radialGradient>`
  out += `<radialGradient id="${px}glow"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#fff8ea" stop-opacity=".9"/><stop offset=".65" stop-color="${tint}" stop-opacity=".35"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>`
  out += `<radialGradient id="${px}spk" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="${mix(tint, '#ffffff', 0.6)}" stop-opacity=".85"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>`
  out += `<radialGradient id="${px}spk2" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="#e9e3ff" stop-opacity=".6"/><stop offset="1" stop-color="#c4b5fd" stop-opacity="0"/></radialGradient>`
  out += `<radialGradient id="${px}ray"><stop offset="0" stop-color="${mix(tint, '#ffffff', 0.5)}" stop-opacity=".18"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>`

  out += `<g transform="translate(${CX} ${CY})">`
  out += `<circle r="92" fill="url(#${px}corona)">${anim('r', '86;96;86', 6)}</circle>`
  let rays = ''
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * 360 + (i % 3) * 7
    const len = 58 + ((i * 37) % 40)
    rays += `<polygon points="0,0 ${len},-2.2 ${len},2.2" fill="url(#${px}ray)" transform="rotate(${f(a)})"/>`
  }
  out += `<g opacity=".8"><g>${rays}<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="140s" begin="${begin(nowS, 140)}" repeatCount="indefinite"/></g></g>`
  out += `<circle r="24" fill="none" stroke="${tint}" stroke-opacity=".12" stroke-width=".8"/>`
  out += `<g>${spike(82, 2.4, 0, 'spk')}${spike(58, 2, 90, 'spk')}${twinkle('1;1.14;.95;1', 3.4)}</g>`
  out += `<g>${spike(30, 1.4, 45, 'spk2', 0.75)}${spike(30, 1.4, -45, 'spk2', 0.75)}${twinkle('1;.85;1.2;1', 2.6, 1.1)}</g>`
  out += `<circle r="15" fill="url(#${px}glow)">${anim('r', '14;17;14', 2.8)}</circle>`
  out += `<circle r="4.2" fill="#fff"/>`
  out += `</g>`

  if (selected) out += `<g class="lbl">${reticle(CX, CY, 20, nowS, tint)}</g>`
  out += label(CX, CY + 36, name, sub, tint, 1, true)
  return out
}

function planet(st: Style, b: Body, i: number, nowS: number, selected: boolean, px: string): string {
  const col = b.status === 'fail' ? mix(b.color, '#f87171', 0.6) : b.color
  const sz = b.sz
  let defs = ''
  defs += `<radialGradient id="${px}pg${i}" cx=".34" cy=".32" r=".75"><stop offset="0" stop-color="${mix(col, '#ffffff', 0.6)}"/><stop offset=".45" stop-color="${col}"/><stop offset="1" stop-color="${mix(col, '#04050d', 0.85)}"/></radialGradient>`
  defs += `<radialGradient id="${px}ph${i}"><stop offset=".15" stop-color="${col}" stop-opacity=".5"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`

  let g = ''
  if (b.status === 'run' || selected) {
    g += `<circle r="${f(sz * 3.4)}" fill="url(#${px}ph${i})">`
    if (b.status === 'run') g += `<animate attributeName="opacity" values=".65;1;.65" dur="2.2s" begin="${begin(nowS, 2.2, i)}" repeatCount="indefinite"/>`
    g += `</circle>`
  }
  const ringRot = -32 + ((b.a0 * 57) % 40) - 20
  if (b.ring)
    g += `<ellipse rx="${f(sz * 2.1)}" ry="${f(sz * 0.62)}" fill="none" stroke="${mix(col, '#ffffff', 0.35)}" stroke-opacity=".5" stroke-width="1.5" transform="rotate(${f(ringRot)})"/>`
  g += `<circle r="${f(sz)}" fill="url(#${px}pg${i})" stroke="${mix(col, '#ffffff', 0.5)}" stroke-opacity=".3" stroke-width=".6"/>`
  if (b.ring)
    g += `<path d="M${f(-sz * 2.1)} 0A${f(sz * 2.1)} ${f(sz * 0.62)} 0 0 0 ${f(sz * 2.1)} 0" fill="none" stroke="${mix(col, '#ffffff', 0.35)}" stroke-opacity=".75" stroke-width="1.5" transform="rotate(${f(ringRot)})"/>`
  if (b.status === 'fail') {
    g += `<path d="M${f(-sz * 0.6)} ${f(-sz * 0.2)}L${f(-sz * 0.1)} ${f(sz * 0.1)}L${f(sz * 0.2)} ${f(-sz * 0.4)}M${f(-sz * 0.1)} ${f(sz * 0.1)}L${f(sz * 0.1)} ${f(sz * 0.6)}" stroke="#280606" stroke-opacity=".75" stroke-width=".8" fill="none"/>`
    const rand = rng(31 + i)
    let deb = ''
    for (let k = 0; k < 8; k++) {
      const a = rand() * Math.PI * 2
      const r = sz * (1.6 + rand() * 1.4)
      deb += `<circle cx="${f(Math.cos(a) * r)}" cy="${f(Math.sin(a) * r * 0.7)}" r="${f(0.6 + rand() * 0.8)}" fill="#f87171" fill-opacity=".7"/>`
    }
    g += `<g>${deb}<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="18s" begin="${begin(nowS, 18)}" repeatCount="indefinite"/></g>`
  }
  if (b.status === 'wait') {
    for (const shift of [0, 0.9]) {
      g += `<circle r="${f(sz + 3)}" fill="none" stroke="#fbbf24" stroke-width="1.1"><animate attributeName="r" values="${f(sz + 3)};${f(sz + 17)}" dur="1.8s" begin="${begin(nowS, 1.8, shift)}" repeatCount="indefinite"/><animate attributeName="stroke-opacity" values=".8;0" dur="1.8s" begin="${begin(nowS, 1.8, shift)}" repeatCount="indefinite"/></circle>`
    }
  }
  if (selected) g += `<g class="lbl">${reticle(0, 0, sz + 7, nowS, col)}</g>`
  g += label(0, sz + 15, b.name, b.sub, STATUS_COLOR[b.status], selected ? 1 : b.status === 'done' ? 0.55 : 0.85)

  const op = b.status === 'done' ? ' opacity=".7"' : ''
  if (b.status === 'fail') {
    const [x, y] = proj(st, b.r, b.a0, b.tiltOff, b.ecc)
    return `<defs>${defs}</defs><g transform="translate(${f(x)} ${f(y)})"${op}>${g}</g>`
  }
  const p = period(b)
  const shift = (b.a0 / (2 * Math.PI)) * p
  return `<defs>${defs}</defs><g${op}>${g}<animateMotion path="${orbitPath(st, b)}" dur="${f(p)}s" begin="${begin(nowS, p, shift)}" repeatCount="indefinite"/></g>`
}

/**
 * How far below the galaxy's center (CY) its planets and their labels reach,
 * in frame units: the lowest point of each orbit (sampled), plus the planet,
 * its glow and its two-line label; at least the star's own label.
 */
export function extentBelow(bodies: Body[], st: Style): number {
  let low = 52 // the star's "main" label and model under it
  for (const b of bodies) {
    let y = 0
    for (let k = 0; k < 48; k++) y = Math.max(y, proj(st, b.r, (k / 48) * Math.PI * 2, b.tiltOff, b.ecc)[1] - CY)
    low = Math.max(low, y + b.sz + 30)
  }
  return low
}

export type GalaxyOptions = {
  /** Prefix for every id, unique per galaxy in one document. */
  prefix: string
  /** Dust particles in the spiral. */
  dust: number
  coreName: string
  coreSub: string
}

/** The galaxy's markup in its own W×H frame, centered on (CX, CY). */
export function galaxyContent(bodies: Body[], st: Style, selectedId: string, nowMs: number, o: GalaxyOptions): string {
  const nowS = nowMs / 1000
  let out = dust(st, nowS, o.dust)
  for (const b of bodies) {
    const on = b.id === selectedId
    out += `<path d="${orbitPath(st, b)}" fill="none" stroke="${on ? b.color : '#ffffff'}" stroke-opacity="${on ? 0.4 : 0.07}" stroke-width="${on ? 1 : 0.7}"${b.status === 'wait' && !on ? ' stroke-dasharray="2 5"' : ''}/>`
  }
  out += core(st, nowS, selectedId === 'main', o.prefix, o.coreName, o.coreSub)
  bodies.forEach((b, i) => {
    out += planet(st, b, i, nowS, b.id === selectedId, o.prefix)
  })
  return out
}
