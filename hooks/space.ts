// The pane's backdrop: near-black space drawn at the panel's exact size, with
// the galaxy glow centered wherever the galaxy sits, fading to black around it,
// plus stars, a few twinkles, faint far-off galaxies and some bright glints.

const f = (n: number) => n.toFixed(1)

function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const begin = (nowS: number, dur: number) => `-${f(((nowS % dur) + dur) % dur)}s`

/** Space at `w` by `h`, its glow centered on (`gx`, `gy`); `density` scales the star count. */
export function spaceSvg(nowMs: number, w: number, h: number, gx: number, gy: number, density = 1): string {
  const nowS = nowMs / 1000
  const rand = rng(23)
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%" style="display:block">`
  out += `<rect width="${w}" height="${h}" fill="#04050b"/>`

  // [dx, dy, radius, color, opacity] around the galaxy's center.
  const neb: [number, number, number, string, number][] = [
    [0, 0, 300, '#6d28d9', 0.34],
    [-30, 30, 210, '#2563eb', 0.22],
    [55, -40, 140, '#db2777', 0.13],
    [0, 0, 90, '#ffd58a', 0.07],
    [0, -h * 0.35, 320, '#312e81', 0.1],
  ]
  neb.forEach(([dx, dy, r, c, a], i) => {
    out += `<radialGradient id="sn${i}"><stop offset="0" stop-color="${c}" stop-opacity="${a}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`
    out += `<ellipse cx="${f(gx + dx)}" cy="${f(gy + dy)}" rx="${r}" ry="${f(r * 0.8)}" fill="url(#sn${i})"/>`
  })

  // Faint distant galaxies: tiny tilted smudges.
  out += `<radialGradient id="fg"><stop offset="0" stop-color="#fff4e0" stop-opacity=".5"/><stop offset=".4" stop-color="#c4b5fd" stop-opacity=".15"/><stop offset="1" stop-color="#c4b5fd" stop-opacity="0"/></radialGradient>`
  for (let i = 0; i < 4; i++) {
    const x = 20 + rand() * (w - 40)
    const y = 20 + rand() * (h - 40)
    out += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(8 + rand() * 7)}" ry="${f(2.2 + rand() * 2)}" fill="url(#fg)" transform="rotate(${f(rand() * 180)} ${f(x)} ${f(y)})"/>`
  }

  // Stars: density per area, so a taller panel gets more.
  const count = Math.round(((w * h) / 820) * density)
  for (let i = 0; i < count; i++) {
    const k = rand()
    const x = rand() * w
    const y = rand() * h
    const r = k > 0.975 ? 1.1 : k > 0.82 ? 0.75 : 0.42
    const o = 0.25 + rand() * 0.6
    const c = k > 0.93 ? (rand() < 0.5 ? '#bcd2ff' : '#ffe2bd') : '#fff'
    // A handful twinkle; each animated star is a little steady work for the frame.
    if (i % 9 === 0 && i < 9 * 16) {
      const d = 1.6 + rand() * 3.4
      out += `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${c}" opacity="${f(o)}"><animate attributeName="opacity" values="${f(o)};${f(o * 0.2)};${f(o)}" dur="${f(d)}s" begin="${begin(nowS, d)}" repeatCount="indefinite"/></circle>`
    } else {
      out += `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" fill="${c}" opacity="${f(o)}"/>`
    }
  }

  // A few bright stars with soft cross glints.
  for (let i = 0; i < 5; i++) {
    const x = rand() * w
    const y = rand() * h
    const c = rand() < 0.5 ? '#bcd2ff' : '#ffe2bd'
    out += `<g transform="translate(${f(x)} ${f(y)})" opacity=".7"><circle r="1.3" fill="#fff"/><rect x="-6" y="-.3" width="12" height=".6" fill="${c}" opacity=".5"/><rect x="-.3" y="-6" width=".6" height="12" fill="${c}" opacity=".5"/></g>`
  }
  out += `</svg>`
  return out
}
