/** Curvas de cor e LUTs 3D (.cube). Funções puras, sem acesso à tela. */
import type { Curves } from '../core/types'
export type Pt = [number, number]
export const curve0 = (): Curves => ({ m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] })
export const isFlat = (p: Pt[]) => p.every(([x, y]) => Math.abs(x - y) < 1e-3)

/** Interpolação cúbica monotônica (Fritsch-Carlson): passa pelos pontos sem criar ondas. */
export function curveAt(pts: Pt[]) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(1e-6, q[0] - p[i][0]))
  const m = p.map((_, i) => i === 0 ? d[0] ?? 0 : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2)
  d.forEach((s, i) => { if (s === 0) { m[i] = m[i + 1] = 0; return } const a = m[i] / s, b = m[i + 1] / s, h = a * a + b * b; if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * s; m[i + 1] = t * b * s } })
  return (x: number) => {
    if (x <= p[0][0]) return p[0][1]
    if (x >= p[n - 1][0]) return p[n - 1][1]
    let i = 0; while (x > p[i + 1][0]) i++
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t
    return Math.min(1, Math.max(0, (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * p[i + 1][1] + (t3 - t2) * h * m[i + 1]))
  }
}
/** Tabela RGBA de 256 posições: a curva de cada canal seguida da geral. */
export function curveTable(c: Curves): Uint8Array {
  const M = curveAt(c.m), ch = [c.r, c.g, c.b].map(curveAt), o = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) o[i * 4 + k] = Math.round(M(ch[k](i / 255)) * 255); o[i * 4 + 3] = 255 }
  return o
}

export interface Lut { size: number; data: Float32Array }
/** Lê LUTs .cube de 1 ou 3 dimensões, no formato da Adobe. */
export function parseCube(text: string): Lut {
  let size = 0, one = 0, lo = [0, 0, 0], hi = [1, 1, 1]; const v: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim(); if (!l) continue
    const w = l.split(/\s+/), nums = () => w.slice(1).map(Number)
    if (w[0] === 'LUT_3D_SIZE') size = +w[1]; else if (w[0] === 'LUT_1D_SIZE') one = +w[1]
    else if (w[0] === 'DOMAIN_MIN') lo = nums(); else if (w[0] === 'DOMAIN_MAX') hi = nums()
    else if (/^[-+.\d]/.test(w[0]) && w.length >= 3) v.push(+w[0], +w[1], +w[2])
  }
  const n = size ? size ** 3 : one
  if (!n || size > 129 || one > 65536 || v.length !== n * 3 || v.some(x => !Number.isFinite(x))) throw new Error('O arquivo .cube está incompleto ou não é uma LUT válida.')
  const at = one ? (k: number, x: number) => { const p = Math.min(1, Math.max(0, x)) * (one - 1), i = Math.min(one - 2, Math.floor(p)); return v[i * 3 + k] + (v[i * 3 + 3 + k] - v[i * 3 + k]) * (p - i) } : null
  const S = one ? 33 : size, data = new Float32Array(S ** 3 * 4); let q = 0
  const same = lo.every(x => x === 0) && hi.every(x => x === 1)
  const tri = (r: number, g: number, b: number, k: number) => { const f = [r, g, b].map(x => Math.min(1, Math.max(0, x)) * (size - 1)), i = f.map(Math.floor); let s = 0; for (let c = 0; c < 8; c++) { let wgt = 1, idx = 0, mul = 1; for (let a = 0; a < 3; a++) { const up = (c >> a) & 1, fr = f[a] - i[a]; wgt *= up ? fr : 1 - fr; idx += Math.min(size - 1, i[a] + up) * mul; mul *= size } if (wgt) s += wgt * v[idx * 3 + k] } return s }
  for (let b = 0; b < S; b++) for (let g = 0; g < S; g++) for (let r = 0; r < S; r++) {
    const c = [r, g, b].map((x, k) => (x / (S - 1) - lo[k]) / Math.max(1e-6, hi[k] - lo[k]))
    for (let k = 0; k < 3; k++) data[q++] = at ? at(k, c[k]) : same ? v[(r + g * S + b * S * S) * 3 + k] : tri(c[0], c[1], c[2], k)
    data[q++] = 1
  }
  return { size: S, data }
}
/** LUTs já lidas, por arquivo. O compositor consulta de forma síncrona. */
export const luts = new Map<string, Lut>()
