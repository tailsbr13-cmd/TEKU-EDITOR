import type { Adjust, Asset, Chroma, Clip, ClipType, Project, TextStyle, Track, TrackKind, Transform } from './types'

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12)
export const tf0 = (): Transform => ({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
export const adj0 = (): Adjust => ({ brightness: 0, contrast: 0, saturation: 0, temp: 0, tint: 0, highlights: 0, shadows: 0, vignette: 0, sharpen: 0, blur: 0, mosaic: 0 })
export const chroma0 = (): Chroma => ({ on: false, color: '#00d040', similarity: 0.35, smooth: 0.12, spill: 0.5 })
export const style0 = (): TextStyle => ({
  font: 'Archivo Variable', size: 90, color: '#ffffff', bold: true, italic: false, upper: false, align: 'center', lineHeight: 1.15, spacing: 0, maxWidth: 0.86,
  stroke: { on: false, color: '#000000', width: 8 },
  shadow: { on: true, color: '#000000', blur: 12, x: 0, y: 4, opacity: 0.6 },
  bg: { on: false, color: '#000000', opacity: 0.65, radius: 14, pad: 18 },
  highlight: { mode: 'none', color: '#ffd23f' },
})
export const EQ_FREQS = [60, 230, 910, 3600, 12000]

export function newTrack(kind: TrackKind, name?: string): Track {
  const names: Record<TrackKind, string> = { main: 'Principal', layer: 'Camada', text: 'Texto', effect: 'Efeito', audio: 'Áudio' }
  return { id: uid(), kind, name: name ?? names[kind], muted: false, hidden: false, locked: false }
}
export function newClip(type: ClipType, p: Partial<Clip> = {}): Clip {
  return {
    id: uid(), trackId: '', type, name: '', start: 0, dur: 4, in: 0, speed: 1, keepPitch: true, pitch: 0,
    volume: 1, muted: false, fadeIn: 0, fadeOut: 0, volKeys: [], eq: [0, 0, 0, 0, 0],
    tf: tf0(), keys: [], flipH: false, flipV: false, crop: { l: 0, t: 0, r: 0, b: 0 }, fit: 'contain', blend: 'normal',
    adj: adj0(), filter: { id: 'none', amount: 1 }, chroma: chroma0(),
    animIn: { id: 'none', dur: 0.5 }, animOut: { id: 'none', dur: 0.5 }, animLoop: { id: 'none', dur: 1 }, ...p,
  }
}
export function newProject(name: string, w = 1920, h = 1080, fps = 30): Project {
  const now = Date.now()
  return { version: 1, id: uid(), name, w, h, fps, bg: { mode: 'color', color: '#000000' }, anchor: true, imageDur: 4, tracks: [newTrack('main')], clips: [], assets: [], fonts: [], created: now, updated: now }
}
export const clipFromAsset = (a: Asset, imageDur = 4): Clip =>
  newClip(a.kind, { assetId: a.id, name: a.name, dur: a.kind === 'image' ? imageDur : a.dur })
export const newEffect = (id: string, name: string, region: boolean): Clip =>
  newClip('effect', { name, dur: 3, effect: { id, amount: 0.6, speed: 1, region, w: 0.4, h: 0.4, feather: 0.05, round: false } })
