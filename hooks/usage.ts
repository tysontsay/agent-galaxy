// The usage strip under the galaxy: a slim row of three ring gauges (context
// window and the rate-limit windows) beside the session's cost, and a hairline
// bar splitting the session's tool calls by agent. Static: the pane redraws
// every few seconds, and an animation would replay on each redraw.

/** `kind` and `resetsAt` (ms) mark a rate-limit window, so a stale reading can be aged at view time. */
export type Gauge = { label: string; percent?: number; detail: string; kind?: string; resetsAt?: number }
export type Share = { name: string; color: string; calls: number }
export type UsageView = { gauges: Gauge[]; cost?: number; minutes: number; shares: Share[] }

const W = 380
export const USAGE_H = 78
const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'
const f = (n: number) => n.toFixed(1)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const tone = (p: number) => (p < 60 ? '#5eead4' : p < 85 ? '#fbbf24' : '#f87171')

function ring(g: Gauge, x: number, y: number): string {
  const r = 12
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, g.percent ?? 0))
  const col = g.percent === undefined ? '#5b5f8a' : tone(p)
  const cx = x + r + 2
  let out = `<circle cx="${cx}" cy="${y}" r="${r}" fill="none" stroke="#ffffff" stroke-opacity=".08" stroke-width="3"/>`
  if (g.percent !== undefined)
    out += `<circle cx="${cx}" cy="${y}" r="${r}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f((c * p) / 100)} ${f(c)}" transform="rotate(-90 ${cx} ${y})"/>`
  out += `<text x="${cx}" y="${y + 3}" text-anchor="middle" font-family="${MONO}" font-size="8.5" font-weight="500" fill="#eceeff">${g.percent === undefined ? '–' : Math.round(p)}</text>`
  const tx = x + r * 2 + 9
  out += `<text x="${tx}" y="${y - 2}" font-family="${SANS}" font-size="10" font-weight="500" fill="#eceeff">${esc(g.label)}</text>`
  out += `<text x="${tx}" y="${y + 10}" font-family="${MONO}" font-size="8" fill="#9296c2">${esc(g.detail)}</text>`
  return out
}

export function usageSvg(u: UsageView): string {
  const H = USAGE_H
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block">`
  out += `<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="12" fill="#0a0b1c" fill-opacity=".72" stroke="#ffffff" stroke-opacity=".07"/>`

  // Rings: 3 columns of ~113px after a 14px gutter.
  const cols = [14, 135, 256]
  u.gauges.slice(0, 3).forEach((g, i) => {
    out += ring(g, cols[i]!, 26)
  })

  // Footer: cost and session length on the left, tool-call bar on the right.
  const y = 60
  const cost = u.cost === undefined ? '' : `$${u.cost.toFixed(2)}`
  out += `<text x="14" y="${y + 3}" font-family="${MONO}" font-size="9" fill="#9296c2"><tspan fill="#ffd58a" font-weight="500">${cost}</tspan>${cost ? ' · ' : ''}${u.minutes}m</text>`

  const total = u.shares.reduce((n, s) => n + s.calls, 0)
  const bx = 100
  const bw = W - bx - 72
  out += `<rect x="${bx}" y="${y - 1}" width="${bw}" height="3" rx="1.5" fill="#ffffff" fill-opacity=".07"/>`
  if (total > 0) {
    let x = bx
    for (const s of u.shares.filter(s => s.calls > 0)) {
      const w = (bw * s.calls) / total
      out += `<rect x="${f(x)}" y="${y - 1}" width="${f(Math.max(1.2, w - 0.8))}" height="3" rx="1" fill="${s.color}"><title>${esc(s.name)} · ${s.calls}</title></rect>`
      x += w
    }
  }
  out += `<text x="${W - 14}" y="${y + 3}" text-anchor="end" font-family="${MONO}" font-size="9" fill="#9296c2">${total} calls</text>`
  out += `</svg>`
  return out
}
