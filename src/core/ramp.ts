/**
 * Velocidade variável. Cada ponto é [segundo do arquivo original, velocidade]; entre dois pontos a velocidade
 * varia em linha reta. Guardar pelo tempo do arquivo faz dividir e aparar não alterarem a curva.
 */
export type Ramp = [number, number][]
export const VMIN = 0.1, VMAX = 16
export function speedAtSrc(r: Ramp, s: number) {
  if (s <= r[0][0]) return r[0][1]
  for (let i = 1; i < r.length; i++) if (s <= r[i][0]) { const [a, va] = r[i - 1], [b, vb] = r[i]; return b - a < 1e-9 ? vb : va + (vb - va) * (s - a) / (b - a) }
  return r[r.length - 1][1]
}
const mirror = (r: Ramp): Ramp => r.map(([s, v]) => [-s, v] as [number, number]).reverse()
/** Tempo para ir da velocidade `v0` à `v1` ao longo de `d` segundos do arquivo. */
const cross = (d: number, v0: number, v1: number) => Math.abs(v1 - v0) < 1e-6 * v0 ? d / v0 : d * Math.log(v1 / v0) / (v1 - v0)
/** Segundos na linha do tempo gastos para ir de s0 a s1 no arquivo. */
export function span(r: Ramp, s0: number, s1: number): number {
  if (s1 < s0) return -span(r, s1, s0)
  let t = 0, s = s0
  for (const [b] of r) { if (b <= s) continue; if (b >= s1) break; t += cross(b - s, speedAtSrc(r, s + 1e-12), speedAtSrc(r, b)); s = b }
  return t + cross(s1 - s, speedAtSrc(r, s + 1e-12), speedAtSrc(r, s1))
}
/** Posição do arquivo depois de `t` segundos de linha do tempo a partir de s0. */
export function advance(r: Ramp, s0: number, t: number): number {
  if (t < 0) return -advance(mirror(r), -s0, -t)
  let s = s0
  for (const [b, vb] of r) {
    if (b <= s + 1e-9) continue
    const v = speedAtSrc(r, s + 1e-12), d = b - s, full = cross(d, v, vb)
    if (t <= full) { const k = (vb - v) / d; return s + (Math.abs(vb - v) < 1e-6 * v ? v * t : v * Math.expm1(k * t) / k) }
    t -= full; s = b
  }
  return s + r[r.length - 1][1] * t
}
/** Formas prontas: [fração do trecho original, velocidade]. */
export const SHAPES: { id: string; name: string; pts: Ramp }[] = [
  { id: 'heroi', name: 'Herói', pts: [[0, 2.6], [.3, 2.6], [.42, .4], [.58, .4], [.7, 2.6], [1, 2.6]] },
  { id: 'bala', name: 'Bala', pts: [[0, 1], [.32, 1], [.4, .25], [.6, .25], [.68, 1], [1, 1]] },
  { id: 'salto', name: 'Salto', pts: [[0, 1], [.35, 1], [.45, 5], [.55, 5], [.65, 1], [1, 1]] },
  { id: 'montanha', name: 'Montanha', pts: [[0, .5], [.25, 1], [.5, 3], [.75, 1], [1, .5]] },
  { id: 'entra', name: 'Chega rápido', pts: [[0, 4], [.35, 3], [.55, .6], [1, .6]] },
  { id: 'sai', name: 'Sai rápido', pts: [[0, .6], [.45, .6], [.65, 3], [1, 4]] },
]
