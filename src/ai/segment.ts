/** Funções puras de segmentação de fala e montagem de legendas. */
import type { Word } from '../core/types'
export interface Span { a: number; b: number }

/** Probabilidades de fala (passo de 10 ms) → trechos de até `max` segundos cortados nos silêncios. */
export function speechWindows(vad: ArrayLike<number>, dur: number, max = 28): Span[] {
  const on: Span[] = []; let cur: Span | null = null
  for (let i = 0; i < vad.length; i++) if (vad[i] > 0.5) { const t = i / 100; if (cur && t - cur.b < 0.5) cur.b = t + 0.01; else on.push((cur = { a: t, b: t + 0.01 })) }
  const spans = on.filter(s => s.b - s.a > 0.12).map(s => ({ a: Math.max(0, s.a - 0.25), b: Math.min(dur, s.b + 0.3) }))
  const out: Span[] = []
  for (const s of spans) {
    const l = out.at(-1)
    // junta falas próximas para dar contexto ao modelo; silêncios longos ficam de fora
    if (l && s.b - l.a <= max && s.a - l.b < 2.5) { l.b = Math.max(l.b, s.b); continue }
    for (let a = s.a; a < s.b; a += max) out.push({ a, b: Math.min(s.b, a + max) })
  }
  return out
}
export const fullWindows = (dur: number, max = 28): Span[] => Array.from({ length: Math.ceil(dur / max) }, (_, i) => ({ a: i * max, b: Math.min(dur, (i + 1) * max) }))

export type Grouping = 'frases' | 'curtas' | 'palavra'
const LIM: Record<Grouping, { chars: number; words: number; dur: number }> = { frases: { chars: 42, words: 12, dur: 5 }, curtas: { chars: 20, words: 4, dur: 2.2 }, palavra: { chars: 1, words: 1, dur: 2 } }
export interface Cue { a: number; b: number; text: string; words: Word[] }
/** Agrupa palavras cronometradas em legendas legíveis, respeitando pontuação e pausas. */
export function buildCues(words: Word[], g: Grouping, sep = ' '): Cue[] {
  const L = LIM[g], cues: Cue[] = []; let cur: Word[] = []
  const flush = () => { if (cur.length) cues.push({ a: cur[0].t0, b: cur.at(-1)!.t1, text: cur.map(w => w.w).join(sep), words: cur }); cur = [] }
  for (const w of words) {
    const p = cur.at(-1), len = cur.reduce((n, x) => n + x.w.length + 1, 0)
    if (p && (w.t0 - p.t1 > 0.7 || cur.length >= L.words || len + w.w.length > L.chars || w.t1 - cur[0].t0 > L.dur || /[.!?…]["”]?$/.test(p.w) || (/[,;:]$/.test(p.w) && len > L.chars * 0.6))) flush()
    cur.push(w)
  }
  flush()
  cues.forEach((c, i) => {
    // sem piscadas entre falas seguidas e com tempo mínimo de leitura
    const lim = cues[i + 1]?.a ?? c.b + 0.6
    c.b = lim - c.b < 0.25 ? lim : Math.min(lim, Math.max(c.b + 0.1, c.a + (g === 'frases' ? 0.9 : 0.3)))
  })
  return cues.filter(c => c.b - c.a > 0.02)
}
const GHOST = /amara\.org|legendas? (pela|por) comunidade|subtitles by|transcri(ção|to) (e legendas )?por/i
/** Corrige carimbos fora de ordem e descarta frases que o modelo inventa em silêncios. */
export function cleanWords(raw: { text: string; timestamp: [number, number | null] }[], span: Span, spaced = true): Word[] {
  if (GHOST.test(raw.map(r => r.text).join(''))) return []
  const out: Word[] = []; let last = 0
  for (const r of raw) {
    const w = r.text.trim(); if (!w || /^\[.*\]$|^\(.*\)$|^♪+$/.test(w)) continue
    const t0 = Math.max(last, Math.min(span.b - span.a, r.timestamp[0] ?? last)), t1 = Math.min(span.b - span.a, Math.max(t0 + 0.04, r.timestamp[1] ?? t0 + 0.3))
    // pontuação ou pedaço de palavra (sem espaço antes) gruda na anterior
    if (out.length && (/^[.,!?;:…%)”"。、！？]+$/.test(w) || (spaced && !/^\s/.test(r.text)))) { out.at(-1)!.w += w; out.at(-1)!.t1 = span.a + t1; last = t1; continue }
    out.push({ t0: span.a + t0, t1: span.a + t1, w }); last = t1
  }
  return out
}
