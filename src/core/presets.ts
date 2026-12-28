import type { Clip, TextStyle } from './types'
import { style0 } from './factory'
type Deep<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] }
export interface Preset { id: string; name: string; style: Deep<TextStyle>; animIn?: string }
const off = { shadow: { on: false }, stroke: { on: false }, bg: { on: false }, highlight: { mode: 'none' as const } }
/** Modelos de texto e legenda. Os que usam `highlight` acompanham a palavra falada. */
export const PRESETS: Preset[] = [
  { id: 'limpo', name: 'Limpo', style: { ...off, font: 'Archivo Variable', size: 58, bold: true, upper: false, color: '#ffffff', shadow: { on: true, blur: 10, y: 3, opacity: .75 } } },
  { id: 'cinema', name: 'Cinema', style: { ...off, font: 'Archivo Variable', size: 50, bold: false, upper: false, color: '#ffffff', bg: { on: true, color: '#000000', opacity: .62, radius: 6, pad: 16 } } },
  { id: 'batida', name: 'Batida', animIn: 'pop', style: { ...off, font: 'Montserrat', size: 84, bold: true, upper: true, color: '#ffffff', stroke: { on: true, color: '#000000', width: 9 }, highlight: { mode: 'color', color: '#ffe11a' } } },
  { id: 'marcador', name: 'Marcador', style: { ...off, font: 'Poppins', size: 74, bold: true, upper: false, color: '#ffffff', stroke: { on: true, color: '#101010', width: 5 }, highlight: { mode: 'box', color: '#e2342d' } } },
  { id: 'impacto', name: 'Impacto', animIn: 'zoom', style: { ...off, font: 'Anton', size: 104, bold: false, upper: true, color: '#ffd400', stroke: { on: true, color: '#000000', width: 10 } } },
  { id: 'revela', name: 'Revela', style: { ...off, font: 'Bebas Neue', size: 100, bold: false, upper: true, color: '#ffffff', shadow: { on: true, blur: 14, y: 4, opacity: .8 }, highlight: { mode: 'reveal', color: '#ffffff' } } },
  { id: 'etiqueta', name: 'Etiqueta', animIn: 'up', style: { ...off, font: 'Poppins', size: 60, bold: true, upper: false, color: '#111111', bg: { on: true, color: '#ffffff', opacity: 1, radius: 20, pad: 24 } } },
  { id: 'neon', name: 'Neon', style: { ...off, font: 'Righteous', size: 82, bold: false, upper: false, color: '#ffffff', shadow: { on: true, color: '#ff2bd6', blur: 34, x: 0, y: 0, opacity: 1 }, highlight: { mode: 'color', color: '#7dfcff' } } },
  { id: 'gibi', name: 'Gibi', animIn: 'pop', style: { ...off, font: 'Bangers', size: 96, bold: false, upper: true, color: '#fff36b', stroke: { on: true, color: '#1d1147', width: 9 } } },
  { id: 'viral', name: 'Viral', animIn: 'pop', style: { ...off, font: 'Montserrat', size: 88, bold: true, weight: 900, upper: true, color: '#ffffff', stroke: { on: true, color: '#000000', width: 11 }, shadow: { on: true, blur: 6, y: 5, opacity: .7 }, highlight: { mode: 'color', color: '#39ff6a' } } },
  { id: 'cartao', name: 'Cartão', style: { ...off, font: 'TikTok Sans', size: 62, bold: true, weight: 700, upper: false, color: '#111111', bg: { on: true, color: '#ffffff', opacity: 1, radius: 16, pad: 18 } } },
  { id: 'cartum', name: 'Cartum', animIn: 'pop', style: { ...off, font: 'Luckiest Guy', size: 90, bold: false, upper: true, color: '#ffffff', stroke: { on: true, color: '#2a1466', width: 10 }, highlight: { mode: 'color', color: '#ffd23f' } } },
  { id: 'editorial', name: 'Editorial', animIn: 'fade', style: { ...off, font: 'Instrument Serif', size: 92, bold: false, upper: false, color: '#ffffff', shadow: { on: true, blur: 12, y: 3, opacity: .6 } } },
  { id: 'mao', name: 'À mão', style: { ...off, font: 'Caveat', size: 92, bold: true, upper: false, color: '#ffffff', shadow: { on: true, blur: 8, y: 3, opacity: .6 } } },
]
export function applyPreset(c: Clip, id: string) {
  const p = PRESETS.find(x => x.id === id); if (!p) return
  const b = c.style ?? style0(), o = { ...style0(), align: b.align, maxWidth: b.maxWidth } as TextStyle
  for (const [k, v] of Object.entries(p.style)) (o as unknown as Record<string, unknown>)[k] = typeof v === 'object' ? { ...(o as unknown as Record<string, object>)[k], ...v } : v
  c.style = o
  c.animIn = { id: p.animIn ?? 'none', dur: 0.25 }
}
