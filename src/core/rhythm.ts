/** Ritmo: encontra a batida da música e encaixa a edição nela. Só cálculo, sem acesso a arquivos. */
import * as T from './timeline'
import type { Beats, Clip, Project } from './types'
import type { Ramp } from './ramp'

const SR = 48000, HOP = 480, N = 1024
/** Quadros por segundo da curva de ataques. */
export const RATE = SR / HOP
/** Atraso entre o ataque real e o pico da curva, medido nos testes com cliques. */
const LAG = -0.006
/** Mede, a cada 10 ms, quanto de som novo surgiu: em todas as faixas e só nos graves. */
export class Onsets {
  all: number[] = []; low: number[] = []
  private buf = new Float32Array(N); private hist: Float32Array[] = []; private re = new Float32Array(N); private im = new Float32Array(N)
  private win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); private edges = Array.from({ length: 25 }, (_, i) => Math.round(1 + (i < 6 ? i : 5 * Math.pow(340 / 5, (i - 5) / 19))))
  /** Recebe exatamente 480 amostras. */
  push(l: Float32Array, r: Float32Array) {
    const { buf, re, im } = this; buf.copyWithin(0, HOP); for (let i = 0; i < HOP; i++) buf[N - HOP + i] = (l[i] + r[i]) / 2
    for (let i = 0; i < N; i++) { re[i] = buf[i] * this.win[i]; im[i] = 0 }
    fft(re, im)
    const b = new Float32Array(24); for (let k = 0; k < 24; k++) { const a = this.edges[k], e = Math.max(a + 1, this.edges[k + 1]); let s = 0; for (let j = a; j < e; j++) s += re[j] * re[j] + im[j] * im[j]; b[k] = Math.log1p(20 * Math.sqrt(s / (e - a))) }
    const p = this.hist[0]; let f = 0, g = 0; if (p) for (let k = 0; k < 24; k++) { const d = b[k] - p[k]; if (d > 0) { f += d; if (k < 4) g += d } }
    this.all.push(f); this.low.push(g); this.hist.push(b); if (this.hist.length > 2) this.hist.shift()
  }
}
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a } }
  for (let L = 2; L <= n; L <<= 1) {
    const h = L >> 1, a = -2 * Math.PI / L
    for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += L) { const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c; re[i + h] = re[i] - x; im[i + h] = im[i] - y; re[i] += x; im[i] += y } }
  }
}
/** Retira a média local e normaliza, para trechos calmos e fortes pesarem parecido. */
function flatten(x: number[]) {
  const n = x.length, w = 40, o = new Float32Array(n), sum = new Float64Array(n + 1); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i]
  let q = 0; for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); o[i] = Math.max(0, x[i] - (sum[b] - sum[a]) / (b - a)); q += o[i] * o[i] }
  const sd = Math.sqrt(q / n) || 1; for (let i = 0; i < n; i++) o[i] = Math.min(6, o[i] / sd); return o
}
/** Acha o andamento e a posição de cada batida. Retorna null quando não há pulso claro. Tempos contados de `from`. */
export function findBeats(on: Pick<Onsets, 'all' | 'low'>, from = 0): Beats | null {
  const n = on.all.length; if (n < 250 || Math.max(...on.all.slice(0, 3e4)) < 0.3) return null
  // os graves (bumbo) pesam mais que chimbal e pratos, que marcam meias batidas
  const e0 = flatten(on.all), eL = flatten(on.low), e = e0.map((x, i) => 0.6 * x + 0.6 * eL[i]), maxLag = Math.min(Math.floor(n / 2), 480), ac = new Float32Array(maxLag + 1)
  for (let l = 0; l <= maxLag; l++) { let s = 0; for (let i = l; i < n; i++) s += e[i] * e[i - l]; ac[l] = s / (n - l) }
  const at = (l: number) => { let m = 0; for (let k = -1; k <= 1; k++) { const x = Math.round(l) + k; if (x > 0 && x <= maxLag && ac[x] > m) m = ac[x] } return m }
  const mean = ac.slice(20).reduce((a, b) => a + b, 0) / Math.max(1, ac.length - 20), floor = mean * 0.8
  let best = 0, P = 0
  for (let l = 27; l <= 120; l++) { const bias = Math.exp(-0.5 * (Math.log2(60 * RATE / l / 118) / 0.75) ** 2), x = (k: number) => Math.max(0, at(k) - floor), s = (Math.sqrt(x(l) * x(2 * l)) + 0.4 * Math.sqrt(x(l) * x(4 * l)) + 0.4 * Math.sqrt(x(l) * x(l / 2))) * bias; if (s > best) { best = s; P = l } }
  if (!P || at(P) < mean * 1.35) return null
  // precisão abaixo de 10 ms: usa um múltiplo distante do período
  for (const m of [2, 4]) { const c = Math.round(P * m); if (c + 3 > maxLag) break; let k = c; for (let x = c - 2; x <= c + 2; x++) if (ac[x] > ac[k]) k = x; const a = ac[k - 1], b = ac[k], d = ac[k + 1]; P = (k + (a - 2 * b + d ? 0.5 * (a - d) / (a - 2 * b + d) : 0)) / m }
  // caminho de batidas que melhor junta ataques fortes e intervalos regulares
  const sc = new Float32Array(n), prev = new Int32Array(n).fill(-1), lo = Math.round(P * 0.55), hi = Math.round(P * 1.8), pen = Float32Array.from({ length: hi + 1 }, (_, l) => l ? 60 * Math.log(l / P) ** 2 : 1e9)
  for (let i = 0; i < n; i++) { let b = 0, k = -1; for (let l = lo; l <= hi && l <= i; l++) { const s = sc[i - l] - pen[l]; if (s > b) { b = s; k = i - l } } sc[i] = e[i] + b; prev[i] = k }
  let i = n - 1; for (let k = Math.max(0, n - Math.ceil(P * 1.2)); k < n; k++) if (sc[k] > sc[i]) i = k
  const idx: number[] = []; for (; i >= 0; i = prev[i]) idx.push(i); idx.reverse(); if (idx.length < 4) return null
  let ts = idx.map(k => { const a = e[k - 1] ?? 0, b = e[k], c = e[k + 1] ?? 0, d = a - 2 * b + c; return (k + (b > a && b >= c && d ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0)) / RATE })
  // música de andamento fixo: ajusta uma grade regular, sem tremor
  const strong = ts.map((t, k) => [k, t, e[idx[k]]]).filter(x => x[2] > 0.5), use = strong.length >= 4 ? strong : ts.map((t, k) => [k, t, 1]); let step = P / RATE, zero = 0
  { let sw = 0, sk = 0, st = 0, kk = 0, kt = 0; for (const [k, t, w] of use) { sw += w; sk += w * k; st += w * t; kk += w * k * k; kt += w * k * t } const d = sw * kk - sk * sk; if (d) { step = (sw * kt - sk * st) / d; zero = (st - step * sk) / sw } }
  const err = Math.sqrt(use.reduce((s, [k, t]) => s + (t - zero - step * k) ** 2, 0) / use.length)
  if (err < 0.022) { const L = n / RATE, out: number[] = []; let k = Math.ceil((-zero - 0.02) / step); for (; zero + step * k < L; k++) out.push(Math.max(0, zero + step * k)); ts = out }
  const lowE = eL, hit = (t: number) => { const c = Math.round(t * RATE); let m = 0; for (let k = c - 2; k <= c + 2; k++) m = Math.max(m, (lowE[k] ?? 0) + 0.3 * (e[k] ?? 0)); return m }
  let down = 0, top = -1; for (let q = 0; q < 4; q++) { let s = 0, c = 0; for (let k = q; k < ts.length; k += 4) { s += hit(ts[k]); c++ } if (c && s / c > top * 1.02) { top = s / c; down = q } }
  const mid = ts.slice(1).map((t, k) => t - ts[k]).sort((a, b) => a - b), gap = mid[Math.floor(mid.length / 2)]
  return { bpm: Math.round(600 / gap) / 10, times: ts.map(t => +(from + Math.max(0, t + LAG)).toFixed(4)), down }
}
/** Corrige o andamento quando a contagem saiu pela metade ou em dobro. */
export function rescale(b: Beats, k: 0.5 | 2): Beats {
  if (k === 2) { const t = b.times.flatMap((x, i) => i + 1 < b.times.length ? [x, +((x + b.times[i + 1]) / 2).toFixed(4)] : [x]); return { bpm: Math.round(b.bpm * 20) / 10, times: t, down: b.down * 2 % 4 } }
  const ph = b.down % 2; return { bpm: Math.round(b.bpm * 5) / 10, times: b.times.filter((_, i) => i % 2 === ph), down: Math.floor(b.down / 2) }
}

/** Batidas de um clipe de som, em segundos da linha do tempo. `every` 2 ou 4 conta a partir da batida forte. */
export function beatsOf(p: Project, c: Clip, every = 1): number[] {
  const b = T.getAsset(p, c.assetId)?.beats; if (!b) return []
  return b.times.filter((_, i) => (((i - b.down) % every) + every) % every === 0).map(s => c.start + T.outAt(c, s)).filter(t => t >= c.start - 1e-3 && t <= T.end(c) + 1e-3)
}
/** O clipe de som que dita o ritmo do projeto: o indicado, ou a música com mais batidas. */
export function beatClip(p: Project, id?: string): Clip | undefined {
  const cs = p.clips.filter(c => T.isTimed(c) && !!T.getAsset(p, c.assetId)?.beats), hit = id && cs.find(c => c.id === id)
  return hit || cs.sort((a, b) => +(b.type === 'audio') - +(a.type === 'audio') || b.dur - a.dur)[0]
}
const room = (p: Project, c: Clip) => { const a = T.getAsset(p, c.assetId); return c.type === 'video' && a ? T.outAt(c, a.dur) : Infinity }
/**
 * Faz as emendas da trilha principal caírem nas batidas, mudando só o fim de cada clipe.
 * `n` = 0 escolhe a batida mais próxima; com `n` > 0 cada clipe dura exatamente n batidas da lista.
 */
export function fitToBeats(p: Project, beats: number[], n = 0, fixed: string[] = []): number {
  const main = T.mainClips(p); if (!main.length || !beats.length) return 0
  const before = T.mainPositions(p), linked = main.map(c => T.twins(p, c).filter(o => Math.abs(o.start - c.start) < 0.05 && Math.abs(o.dur - c.dur) < 0.05).map(o => o.id)); let s = 0, done = 0
  for (const [i, c] of main.entries()) {
    const tin = i ? c.trans?.dur ?? 0 : 0, tout = main[i + 1]?.trans?.dur ?? 0, st = Math.max(0, s - tin), cut0 = st + tin / 2, max = room(p, c), min = Math.max(0.2, tin + tout + 0.05)
    // o corte visível de uma transição é o meio dela
    const fits = (b: number) => { const d = b + tout / 2 - st; return d >= min && d <= max + 1e-3 }
    let b: number | undefined
    if (n) { let k = -1; if (i) { k = 0; beats.forEach((x, j) => { if (Math.abs(x - cut0) < Math.abs(beats[k] - cut0)) k = j }) } b = beats.slice(k + 1, k + 1 + n).filter(fits).at(-1) }
    else { const want = st + c.dur - tout / 2; b = beats.filter(fits).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0]; if (b !== undefined && want > beats.at(-1)! + 1) b = undefined }
    if (b !== undefined) { c.dur = Math.min(max, b + tout / 2 - st); T.retune(c); T.clampFades(c); done++ }
    s = st + c.dur
  }
  T.relayout(p, before, fixed)
  main.forEach((c, i) => linked[i].forEach(id => { const o = T.getClip(p, id); if (o) { o.start = c.start; o.dur = c.dur; T.retune(o); T.clampFades(o) } }))
  return done
}
/** Velocidade que acelera em cima de cada batida e desacelera entre elas. O clipe mantém a duração e o trecho usado. */
export function velocity(p: Project, id: string, beats: number[], force: number): boolean {
  const c = T.getClip(p, id); if (!c || c.type !== 'video') return false
  const cuts = [0, ...beats.map(b => b - c.start).filter(t => t > 0.12 && t < c.dur - 0.12), c.dur]; if (cuts.length < 3) return false
  const len = c.dur * c.speed, hi = 1 + 1.6 * force, lo = 1 / (1 + 2.2 * force), pts: Ramp = [[0, hi]]; let s = 0
  const go = (d: number, a: number, b: number) => { s += Math.abs(a - b) < 1e-6 ? d * a : d * (b - a) / Math.log(b / a); pts.push([s, b]) }
  for (let i = 1; i < cuts.length; i++) { const d = cuts[i] - cuts[i - 1]; go(d * 0.4, hi, lo); go(d * 0.25, lo, lo); go(d * 0.35, lo, hi) }
  // escalar posição e velocidade pelo mesmo fator preserva os tempos e gasta o mesmo trecho do arquivo
  const k = len / s; c.ramp = pts.map(([x, v]) => [c.in + x * k, v * k]); T.retune(c); return true
}
