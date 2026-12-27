/** Modelo de dados do projeto. Tempos sempre em segundos na linha do tempo, salvo indicação. */
export type TrackKind = 'main' | 'layer' | 'text' | 'effect' | 'audio'
export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'effect'
export type Ease = 'linear' | 'in' | 'out' | 'inout'

export interface Track { id: string; kind: TrackKind; name: string; muted: boolean; hidden: boolean; locked: boolean }

export interface Transform { x: number; y: number; scale: number; rotation: number; opacity: number }
/** t é relativo ao início do clipe */
export interface Keyframe extends Transform { t: number; ease: Ease }
export interface VolumeKey { t: number; v: number }

export interface Adjust {
  brightness: number; contrast: number; saturation: number; temp: number; tint: number
  highlights: number; shadows: number; vignette: number; sharpen: number; blur: number; mosaic: number
  exposure?: number
}
export type MaskType = 'none' | 'rect' | 'ellipse' | 'linear' | 'band'
/** Posição e tamanho em fração da imagem do clipe; x/y contados do centro. */
export interface Mask { type: MaskType; x: number; y: number; w: number; h: number; rot: number; feather: number; round: number; invert: boolean }
export type CurvePts = [number, number][]
export interface Curves { m: CurvePts; r: CurvePts; g: CurvePts; b: CurvePts }
export interface Marker { id: string; t: number; label: string; color: string }
export interface Chroma { on: boolean; color: string; similarity: number; smooth: number; spill: number }
export interface Denoise { on: boolean; amount: number; assetId: string; in: number }
export interface Word { t0: number; t1: number; w: string }
export interface TextStyle {
  font: string; size: number; color: string; bold: boolean; italic: boolean; upper: boolean
  align: 'left' | 'center' | 'right'; lineHeight: number; spacing: number; maxWidth: number
  stroke: { on: boolean; color: string; width: number }
  shadow: { on: boolean; color: string; blur: number; x: number; y: number; opacity: number }
  bg: { on: boolean; color: string; opacity: number; radius: number; pad: number }
  /** destaque da palavra falada (precisa de `words`) */
  highlight: { mode: 'none' | 'color' | 'box' | 'reveal'; color: string }
}
export interface Anim { id: string; dur: number }
export interface Transition { type: string; dur: number }

export interface Clip {
  id: string; trackId: string; type: ClipType; name: string
  start: number; dur: number
  assetId?: string
  /** posição de entrada no arquivo original */
  in: number
  speed: number; keepPitch: boolean; pitch: number
  reversed?: { assetId: string; in: number; len: number }
  volume: number; muted: boolean; fadeIn: number; fadeOut: number; volKeys: VolumeKey[]
  eq: number[]; denoise?: Denoise
  /** tratamento de voz: `gain` leva a fala ao volume de referência (medido uma vez), `amount` dosa o conjunto */
  voice?: { on: boolean; amount: number; gain: number }
  tf: Transform; keys: Keyframe[]
  flipH: boolean; flipV: boolean
  crop: { l: number; t: number; r: number; b: number }
  fit: 'contain' | 'cover'
  blend: string
  adj: Adjust
  filter: { id: string; amount: number }
  chroma: Chroma
  mask?: Mask; curves?: Curves; lut?: { assetId: string; amount: number }
  animIn: Anim; animOut: Anim; animLoop: Anim
  /** transição de entrada: une este clipe ao anterior da trilha principal */
  trans?: Transition
  text?: string; style?: TextStyle; words?: Word[]; caption?: boolean
  effect?: { id: string; amount: number; speed: number; region: boolean; w: number; h: number; feather: number; round: boolean }
}

export interface Asset {
  id: string; kind: 'video' | 'audio' | 'image'; name: string; size: number
  /** 'app' = copiado para o armazenamento do app; 'path' = arquivo original no computador, só leitura */
  storage: 'app' | 'path'; path?: string; mime: string
  dur: number; w: number; h: number; fps: number; hasAudio: boolean
  generated?: boolean
  /** versão sem ruído de outro arquivo, a partir do segundo `in` */
  denoiseOf?: { id: string; in: number }
}
export interface FontAsset { family: string; assetId: string }

export interface Project {
  version: 1; id: string; name: string; w: number; h: number; fps: number
  bg: { mode: 'color' | 'blur'; color: string }
  anchor: boolean; imageDur: number
  tracks: Track[]; clips: Clip[]; assets: Asset[]; fonts: FontAsset[]
  /** campos acrescentados na 1.1; projetos antigos abrem sem eles */
  markers?: Marker[]; luts?: { assetId: string; name: string }[]
  created: number; updated: number
}
export interface ProjectMeta { id: string; name: string; w: number; h: number; dur: number; updated: number; created: number; thumb?: Blob }
