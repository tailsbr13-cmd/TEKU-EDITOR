import type { Clip } from './types'
export interface SrtCue { a: number; b: number; text: string }
const T = /(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})|(\d{1,2}):(\d{1,2})[,.](\d{1,3})/
const parse = (s: string) => { const m = T.exec(s); if (!m) return NaN; const f = (x: string) => +x.padEnd(3, '0') / 1000; return m[1] !== undefined ? +m[1] * 3600 + +m[2] * 60 + +m[3] + f(m[4]) : +m[5] * 60 + +m[6] + f(m[7]) }
/** Lê SRT e WebVTT, tolerando numeração ausente, CRLF, BOM e marcações. */
export function parseSrt(src: string): SrtCue[] {
  const out: SrtCue[] = [], lines = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('-->')) continue
    const [l, r] = lines[i].split('-->'), a = parse(l), b = parse(r), t: string[] = []
    while (++i < lines.length && lines[i].trim() !== '' && !lines[i].includes('-->')) t.push(lines[i])
    if (i < lines.length && lines[i].includes('-->')) { i--; if (/^\d+$/.test(t.at(-1)?.trim() ?? '')) t.pop() }
    const text = t.join('\n').replace(/<[^>]+>|\{\\[^}]+\}/g, '').trim()
    if (text && b > a) out.push({ a, b, text })
  }
  return out.sort((x, y) => x.a - y.a)
}
/** Decodifica arquivos em UTF-8 ou no antigo Windows-1252, comum em legendas brasileiras. */
export function decodeText(buf: ArrayBuffer) {
  const u = new Uint8Array(buf)
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('windows-1252').decode(buf) }
}
const fmt = (t: number) => { const ms = Math.max(0, Math.round(t * 1000)), p = (n: number, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}` }
/** `range` deixa só as legendas do trecho, contadas a partir do começo dele. */
export const toSrt = (cs: Clip[], range?: [number, number]) => (range ? cs.filter(c => c.start < range[1] && c.start + c.dur > range[0]).map(c => { const a = Math.max(c.start, range[0]); return { ...c, start: a - range[0], dur: Math.min(c.start + c.dur, range[1]) - a } }) : cs).filter(c => c.caption && c.text?.trim()).sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\r\n${fmt(c.start)} --> ${fmt(c.start + c.dur)}\r\n${c.text!.trim().replace(/\n/g, '\r\n')}\r\n`).join('\r\n')
