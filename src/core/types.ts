/** Modelo de dados do projeto. Tempos sempre em segundos na linha do tempo, salvo indicação. */
export type TrackKind = 'main' | 'layer' | 'text' | 'effect' | 'audio'
export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'effect'
/** jeito de ir de um ponto ao outro; quatro números são as alças de uma curva livre (x1, y1, x2, y2) */
export type Ease = 'linear' | 'in' | 'out' | 'inout' | [number, number, number, number]
/** Valor de um ajuste em um instante (segundos desde o início do clipe). */
export interface AutoKey { t: number; v: number; ease: Ease }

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
  /** peso da fonte; sem ele vale `bold` (700 ou 400) */
  weight?: number
  align: 'left' | 'center' | 'right'; lineHeight: number; spacing: number; maxWidth: number
  stroke: { on: boolean; color: string; width: number }
  shadow: { on: boolean; color: string; blur: number; x: number; y: number; opacity: number }
  bg: { on: boolean; color: string; opacity: number; radius: number; pad: number }
  /** destaque da palavra falada (precisa de `words`) */
  highlight: { mode: 'none' | 'color' | 'box' | 'reveal'; color: string }
}
/** Batidas de uma música: tempos em segundos do arquivo; `down` é o índice da primeira batida forte (de 4 em 4). */
export interface Beats { bpm: number; times: number[]; down: number }
/** Recorte automático do fundo. A máscara fica em um arquivo próprio, ligada ao tempo do arquivo original. */
export interface Matte { on: boolean; assetId: string; edge: number; soft: number; invert: boolean; bg: 'none' | 'blur' | 'color' | 'gray'; color: string; blur: number }
export interface Anim { id: string; dur: number }
export interface Transition { type: string; dur: number }

export interface Clip {
  id: string; trackId: string; type: ClipType; name: string
  start: number; dur: number
  assetId?: string
  /** posição de entrada no arquivo original */
  in: number
  /** velocidade; com `ramp`, é a média do trecho: `dur * speed` é sempre o quanto se usa do arquivo */
  speed: number; ramp?: [number, number][]; keepPitch: boolean; pitch: number
  reversed?: { assetId: string; in: number; len: number }
  volume: number; muted: boolean; fadeIn: number; fadeOut: number; volKeys: VolumeKey[]
  eq: number[]; denoise?: Denoise
  /** tratamento de voz: `gain` leva a fala ao volume de referência (medido uma vez), `amount` dosa o conjunto */
  voice?: { on: boolean; amount: number; gain: number }
  tf: Transform; keys: Keyframe[]
  /** ajustes que mudam ao longo do clipe, pelo caminho do campo: 'adj.brightness', 'effect.amount', 'mask.x' */
  auto?: Record<string, AutoKey[]>
  /** clipes agrupados são selecionados e movidos juntos */
  group?: string
  flipH: boolean; flipV: boolean
  crop: { l: number; t: number; r: number; b: number }
  fit: 'contain' | 'cover'
  blend: string
  adj: Adjust
  filter: { id: string; amount: number }
  chroma: Chroma
  matte?: Matte; mask?: Mask; curves?: Curves; lut?: { assetId: string; amount: number }
  animIn: Anim; animOut: Anim; animLoop: Anim
  /** liga o som ao vídeo de que ele saiu: os dois são cortados e movidos juntos */
  link?: string
  /** partes de um efeito ou animação dividida: onde esta parte começa (`phase`) e a duração do conjunto (`total`), em segundos */
  phase?: number; total?: number
  /** transição de entrada: une este clipe ao anterior da trilha principal */
  trans?: Transition
  /** em modelos: posição desta mídia na ordem de troca (o clipe fica sem arquivo até alguém usar o modelo) */
  slot?: number
  text?: string; style?: TextStyle; words?: Word[]; caption?: boolean
  effect?: { id: string; amount: number; speed: number; region: boolean; w: number; h: number; feather: number; round: boolean; /** instantes (relativos ao clipe) em que o efeito dispara */ beats?: number[]; /** cores e ajuste próprios de alguns efeitos; sem eles vale o padrão */ c1?: string; c2?: string; v?: number }
}

export interface Asset {
  id: string; kind: 'video' | 'audio' | 'image'; name: string; size: number
  /** 'app' = copiado para o armazenamento do app; 'path' = arquivo original no computador, só leitura */
  storage: 'app' | 'path'; path?: string; mime: string
  dur: number; w: number; h: number; fps: number; hasAudio: boolean
  generated?: boolean
  /** o arquivo estava incompleto: `dur` vai só até onde dá para ler */
  cut?: boolean
  /** versão sem ruído de outro arquivo, a partir do segundo `in` */
  denoiseOf?: { id: string; in: number }
  /** máscara de recorte de outro arquivo, do segundo `in` ao `out` */
  matteOf?: { id: string; in: number; out: number; kind: 'pessoa' | 'objeto' }
  beats?: Beats
  /** figurinha desenhada pelo aplicativo; guarda a receita para poder trocar cor e texto */
  art?: Art
  /** som criado pelo aplicativo */
  synth?: string
}
export interface Art { id: string; a: string; b: string; edge: boolean; text?: string }
export interface FontAsset { family: string; assetId: string }

export interface Project {
  version: 1; id: string; name: string; w: number; h: number; fps: number
  bg: { mode: 'color' | 'blur'; color: string }
  anchor: boolean; imageDur: number
  tracks: Track[]; clips: Clip[]; assets: Asset[]; fonts: FontAsset[]
  /** campos acrescentados na 1.1; projetos antigos abrem sem eles */
  template?: { slots: number }
  markers?: Marker[]; luts?: { assetId: string; name: string }[]
  created: number; updated: number
}
export interface ProjectMeta { id: string; name: string; w: number; h: number; dur: number; updated: number; created: number; thumb?: Blob }
