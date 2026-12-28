import type { Clip, TextStyle, Word } from '../core/types'
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export interface TextRaster { canvas: OffscreenCanvas; w: number; h: number; key: string }
interface W { s: string; x: number; y: number; w: number; i: number }

export const weightOf = (s: TextStyle) => s.weight ?? (s.bold ? 700 : 400)
const font = (s: TextStyle, k: number) => `${s.italic ? 'italic ' : ''}${weightOf(s)} ${s.size * k}px "${s.font}", "Archivo Variable", sans-serif`
const setSpacing = (g: Ctx, v: string) => { if ('letterSpacing' in g) (g as CanvasRenderingContext2D).letterSpacing = v }
const measureCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8).getContext('2d')! : null

/** Quebra em linhas respeitando a largura máxima; guarda a posição de cada palavra para o destaque. */
function layout(g: Ctx, text: string, st: TextStyle, k: number, maxW: number) {
  g.font = font(st, k); setSpacing(g, `${st.spacing * k}px`)
  const space = g.measureText(' ').width, lines: { ws: W[]; w: number }[] = []
  let i = 0
  for (const para of text.split('\n')) {
    let cur: W[] = [], x = 0
    for (let s of para.split(/\s+/).filter(Boolean)) {
      if (st.upper) s = s.toLocaleUpperCase()
      const w = g.measureText(s).width
      if (cur.length && x + space + w > maxW) { lines.push({ ws: cur, w: x }); cur = []; x = 0 }
      if (cur.length) x += space
      cur.push({ s, x, y: 0, w, i: i++ }); x += w
    }
    lines.push({ ws: cur, w: x })
  }
  return lines
}
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }
export function activeWord(words: Word[] | undefined, t: number) {
  if (!words?.length) return -1
  let k = -1
  words.forEach((w, i) => { if (t >= w.t0 - 0.02) k = i })
  return k
}

const cache = new Map<string, TextRaster>()
export function clearTextCache() { cache.clear() }
/** `k` = pixels por unidade de referência (1080 na menor dimensão); `ss` = nitidez extra quando a camada está ampliada. */
export function rasterText(c: Clip, t: number, k: number, frameW: number, reveal: number, ss = 1): TextRaster {
  const st = c.style!, q = k * ss
  const text = c.text || ' '
  const act = st.highlight.mode === 'none' ? -1 : activeWord(c.words, t)
  const chars = reveal >= 1 ? -1 : Math.floor(reveal * [...text].length)
  const key = JSON.stringify([text, st, act, chars, q, frameW])
  const hit = cache.get(key)
  if (hit) { cache.delete(key); cache.set(key, hit); return hit }
  const lines = layout(measureCanvas!, text, st, q, st.maxWidth * frameW * ss)
  const lh = st.size * q * st.lineHeight, tw = Math.max(1, ...lines.map(l => l.w))
  const pad = Math.ceil((st.bg.on ? st.bg.pad * q : 0) + (st.stroke.on ? st.stroke.width * q : 0) + (st.shadow.on ? (st.shadow.blur + Math.max(Math.abs(st.shadow.x), Math.abs(st.shadow.y))) * q : 0) + st.size * q * 0.18)
  const w = Math.min(8192, Math.ceil(tw + pad * 2)), h = Math.min(8192, Math.ceil(lh * lines.length + pad * 2))
  const canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d')!
  g.font = font(st, q); setSpacing(g, `${st.spacing * q}px`); g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
  const m = g.measureText('Áhg'), asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent
  const ws: W[] = []
  lines.forEach((l, li) => {
    const x0 = pad + (st.align === 'left' ? 0 : st.align === 'right' ? tw - l.w : (tw - l.w) / 2)
    const y = pad + lh * li + (lh + asc - desc) / 2
    l.ws.forEach(o => ws.push({ ...o, x: x0 + o.x, y }))
  })
  if (st.bg.on) {
    g.fillStyle = rgba(st.bg.color, st.bg.opacity); const p = st.bg.pad * q
    g.beginPath(); g.roundRect(pad - p, pad - p * 0.6, tw + p * 2, lh * lines.length + p * 1.2, st.bg.radius * q); g.fill()
  }
  let seen = 0
  const shown = ws.map(o => {
    if (chars < 0) return o.s
    const s = [...o.s].slice(0, Math.max(0, chars - seen)).join(''); seen += [...o.s].length + 1; return s
  })
  const vis = (o: W) => st.highlight.mode !== 'reveal' || act < 0 || !c.words || o.i <= act
  if (st.highlight.mode === 'box' && act >= 0) {
    const o = ws.find(x => x.i === act)
    if (o) { const p = st.size * q * 0.14; g.fillStyle = st.highlight.color; g.beginPath(); g.roundRect(o.x - p, o.y - asc * 0.92, o.w + p * 2, (asc + desc) * 0.98, st.size * q * 0.16); g.fill() }
  }
  const paint = (f: (s: string, o: W) => void) => ws.forEach((o, i) => { if (shown[i] && vis(o)) f(shown[i], o) })
  if (st.shadow.on) {
    g.save(); g.shadowColor = rgba(st.shadow.color, st.shadow.opacity); g.shadowBlur = st.shadow.blur * q; g.shadowOffsetX = st.shadow.x * q; g.shadowOffsetY = st.shadow.y * q
    g.fillStyle = st.color; g.strokeStyle = st.stroke.color; g.lineWidth = st.stroke.width * 2 * q
    paint((s, o) => { if (st.stroke.on) g.strokeText(s, o.x, o.y); else g.fillText(s, o.x, o.y) }); g.restore()
  }
  if (st.stroke.on) { g.strokeStyle = st.stroke.color; g.lineWidth = st.stroke.width * 2 * q; paint((s, o) => g.strokeText(s, o.x, o.y)) }
  paint((s, o) => { g.fillStyle = st.highlight.mode === 'color' && o.i === act ? st.highlight.color : st.color; g.fillText(s, o.x, o.y) })
  const r = { canvas, w: w / ss, h: h / ss, key }
  cache.set(key, r)
  if (cache.size > 60) cache.delete(cache.keys().next().value!)
  return r
}
