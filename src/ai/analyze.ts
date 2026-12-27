/** Análises locais de um clipe: fala, silêncio, volume percebido e trocas de cena. Nada é alterado aqui. */
import { CanvasSink } from 'mediabunny'
import type { Asset, Clip } from '../core/types'
import type { Range } from '../core/timeline'
import { PcmStream } from '../engine/audio'
import { Loudness } from '../engine/dsp'
import { openInput } from '../media/assets'
import { NoiseEngine } from './denoise'

/** Medidas a cada 10 ms do arquivo original, a partir de `from`. */
export interface SoundMap { from: number; vad: Float32Array; db: Float32Array; lufs: number; peak: number }
export interface SceneMap { from: number; t: number[]; score: number[] }
const STEP = 480, keep = <T,>(m: Map<string, T>, k: string, v: T) => { m.set(k, v); if (m.size > 12) m.delete(m.keys().next().value!); return v }
const sounds = new Map<string, SoundMap>(), scenes = new Map<string, SceneMap>()
const keyOf = (c: Clip) => `${c.assetId}|${c.in.toFixed(3)}|${(c.dur * c.speed).toFixed(3)}`
export const cachedSound = (c: Clip) => sounds.get(keyOf(c))
export const cachedScenes = (c: Clip) => scenes.get(keyOf(c))

export async function mapSound(a: Asset, c: Clip, on: (k: number) => void, signal: AbortSignal): Promise<SoundMap> {
  const hit = cachedSound(c); if (hit) return hit
  const frames = Math.ceil(c.dur * c.speed * 100), vad = new Float32Array(frames), db = new Float32Array(frames), src = new PcmStream(a, c.in), eng = new NoiseEngine(), loud = new Loudness()
  try {
    // a rede responde 20 ms depois do som: lê um pouco além e desloca
    for (let i = 0; i < frames + 2; i += 100) {
      signal.throwIfAborted(); const s = await src.read(100 * STEP); loud.add(s)
      const m = s[0].map((v, k) => (v + s[1][k]) / 2)
      for (let j = 0; j < 100 && i + j < frames; j++) { let e = 0; for (let k = j * STEP; k < (j + 1) * STEP; k++) e += m[k] * m[k]; db[i + j] = 10 * Math.log10(e / STEP + 1e-10) }
      const r = await eng.run([m]); r.vad.forEach((v, j) => { const k = i + j - 2; if (k >= 0 && k < frames) vad[k] = v }); on(Math.min(1, i / frames))
    }
  } finally { src.close(); eng.close() }
  return keep(sounds, keyOf(c), { from: c.in, vad, db, lufs: loud.value, peak: loud.peak })
}
export interface SilenceOpts { mode: 'fala' | 'volume'; min: number; pad: number; level: number }
export const SILENCE0: SilenceOpts = { mode: 'fala', min: 0.6, pad: 0.15, level: -40 }
/** Trechos sem fala (ou abaixo do volume) em segundos do arquivo, contados de `from`. */
export function silentSpans(m: Pick<SoundMap, 'vad' | 'db'>, o: SilenceOpts): Range[] {
  const n = m.vad.length, on = new Uint8Array(n), pad = Math.round(o.pad * 100)
  for (let i = 0; i < n; i++) if (o.mode === 'volume' ? m.db[i] > o.level : m.vad[i] > 0.45 && m.db[i] > -62) on[i] = 1
  // estalos isolados de até 40 ms não contam como som
  for (let i = 0; i < n;) { if (!on[i]) { i++; continue } let j = i; while (j < n && on[j]) j++; if (j - i < 5) on.fill(0, i, j); i = j }
  const out: Range[] = []
  for (let i = 0; i < n;) {
    if (on[i]) { i++; continue } let j = i; while (j < n && !on[j]) j++
    if ((j - i) / 100 >= o.min) { const a = i === 0 ? 0 : i + pad, b = j === n ? n : j - pad; if (b - a >= 10) out.push([a / 100, b / 100]) }
    i = j
  }
  return out
}

/** Compara cada quadro com o anterior em miniatura: diferença de imagem somada à de distribuição de cores. */
export async function mapScenes(a: Asset, c: Clip, on: (k: number) => void, signal: AbortSignal): Promise<SceneMap> {
  const hit = cachedScenes(c); if (hit) return hit
  const input = await openInput(a), W = 48, H = 27, to = c.in + c.dur * c.speed
  try {
    const v = await input.getPrimaryVideoTrack(); if (!v || !(await v.canDecode())) throw new Error('Este aparelho não consegue analisar as imagens deste vídeo.')
    const g = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!, sink = new CanvasSink(v, { width: W, height: H, fit: 'fill', poolSize: 2 }), t: number[] = [], score: number[] = []
    let pp: Uint8ClampedArray | null = null, ph: Float32Array | null = null, n = 0
    for await (const f of sink.canvases(c.in, to)) {
      if (++n % 15 === 0) { signal.throwIfAborted(); on((f.timestamp - c.in) / (to - c.in)); await new Promise(r => setTimeout(r)) }
      g.drawImage(f.canvas, 0, 0); const p = g.getImageData(0, 0, W, H).data, h = new Float32Array(48)
      for (let i = 0; i < p.length; i += 4) { h[p[i] >> 4]++; h[16 + (p[i + 1] >> 4)]++; h[32 + (p[i + 2] >> 4)]++ }
      if (pp && ph) { let d = 0, q = 0; for (let i = 0; i < p.length; i += 4) d += Math.abs(p[i] - pp[i]) + Math.abs(p[i + 1] - pp[i + 1]) + Math.abs(p[i + 2] - pp[i + 2]); for (let i = 0; i < 48; i++) q += Math.abs(h[i] - ph[i]); t.push(f.timestamp - c.in); score.push(d / (W * H * 3 * 255) * 0.5 + q / (W * H * 6) * 0.5) }
      pp = p; ph = h
    }
    return keep(scenes, keyOf(c), { from: c.in, t, score })
  } finally { input.dispose() }
}
/** Escolhe picos isolados. Sensibilidade de 0 a 1; movimento contínuo eleva a referência local e não vira corte. */
export function sceneCuts(m: Pick<SceneMap, 't' | 'score'>, sens: number, min = 0.4): number[] {
  const th = 0.32 - 0.27 * sens, out: number[] = []
  m.score.forEach((s, i) => {
    if (s < th) return
    const near = m.score.slice(Math.max(0, i - 8), i + 9).filter((_, k) => k !== Math.min(8, i)).sort((x, y) => x - y), base = near[Math.floor(near.length / 2)] ?? 0
    if (s < base * 3 + 0.02) return
    if (m.t[i] >= min && m.t[i] - (out.at(-1) ?? 0) >= min) out.push(m.t[i])
  })
  return out
}
/** Ganho que leva o volume medido ao alvo, sem exageros. */
export const gainTo = (lufs: number, target: number, max = 8) => Number.isFinite(lufs) ? Math.min(max, Math.max(1 / max, Math.pow(10, (target - lufs) / 20))) : 1
