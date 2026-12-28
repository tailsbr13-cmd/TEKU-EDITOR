/** Modelos prontos: montados por código com textos, efeitos, figurinhas e sons do próprio aplicativo. */
import type { Art, Asset, Clip, Project } from '../core/types'
import { newClip, newEffect, newProject, style0, uid } from '../core/factory'
import { applyPreset } from '../core/presets'
import { fillTemplate } from '../core/template'
import { SHAPES, span, type Ramp } from '../core/ramp'
import * as T from '../core/timeline'
import { artDef, artOf } from '../engine/art'
import { TRACKS } from '../engine/synth'
import { EFFECTS } from '../engine/looks'

interface Need { clip: string; sound?: string; art?: Art }
export interface Ready { id: string; name: string; note: string; w: number; h: number; slots: number; build: () => { p: Project; need: Need[] } }
class Kit {
  p: Project; need: Need[] = []; n = 0; t = 0
  constructor(name: string, w: number, h: number) { this.p = newProject(name, w, h) }
  /** Espaço para um vídeo ou foto, com `d` segundos visíveis entre um corte e outro. */
  slot(d: number, o: { trans?: string; tdur?: number; next?: boolean; zoom?: [number, number]; shape?: string; filter?: string; mute?: boolean } = {}) {
    const td = o.trans ? o.tdur ?? 0.4 : 0, dur = d + (o.next ? 0.4 : 0), c = newClip('video', { trackId: this.p.tracks[0].id, name: `Mídia ${this.n + 1}`, slot: this.n++, dur, start: this.t, fit: 'cover', volume: o.mute === false ? 1 : 0 })
    if (td) c.trans = { type: o.trans!, dur: td }; if (o.filter) c.filter = { id: o.filter, amount: 0.7 }
    if (o.zoom) c.keys = [0, dur].map((t, i) => ({ t, x: 0, y: 0, rotation: 0, opacity: 1, scale: o.zoom![i], ease: 'linear' as const }))
    if (o.shape) { const s = SHAPES.find(x => x.id === o.shape)!.pts, len = dur / span(s, 0, 1); c.ramp = s.map(([x, v]) => [x * len, v]) as Ramp; c.speed = len / dur }
    this.p.clips.push(c); this.t += d; return c
  }
  text(text: string, start: number, dur: number, o: { preset?: string; size?: number; x?: number; y?: number; font?: string; color?: string; in?: string; out?: string } = {}) {
    const c = newClip('text', { text, name: 'Texto', dur, style: style0() }); applyPreset(c, o.preset ?? 'impacto'); if (o.size) c.style!.size = o.size; if (o.font) { c.style!.font = o.font; delete c.style!.weight } if (o.color) c.style!.color = o.color
    c.tf.x = o.x ?? 0; c.tf.y = o.y ?? 0; c.animIn = { id: o.in ?? 'pop', dur: 0.35 }; c.animOut = { id: o.out ?? 'fade', dur: 0.25 }; T.addLayer(this.p, c, start); return this
  }
  art(id: string, start: number, dur: number, o: { x?: number; y?: number; scale?: number; a?: string; text?: string; edge?: boolean; loop?: string } = {}) {
    const d = artDef(id)!, c = newClip('image', { name: d.name, dur, animIn: { id: d.full ? 'none' : 'pop', dur: 0.35 }, animOut: { id: 'fade', dur: 0.2 }, animLoop: { id: o.loop ?? d.loop ?? 'none', dur: 1.2 }, ...(d.full ? { fit: 'cover' as const } : {}) })
    c.tf = { ...c.tf, x: o.x ?? 0, y: o.y ?? 0, scale: o.scale ?? (d.full ? 1 : 0.3) }; const id2 = T.addLayer(this.p, c, start); this.need.push({ clip: id2, art: { ...artOf(d), ...(o.a ? { a: o.a } : {}), ...(o.text ? { text: o.text } : {}), edge: !!o.edge } }); return this
  }
  sound(id: string, start: number, volume = 0.8) { const c = newClip('audio', { name: id, dur: 1, volume }); this.need.push({ clip: T.addLayer(this.p, c, Math.max(0, start)), sound: id }); return this }
  music(id: string, volume = 0.7, bar = 0) { const t = TRACKS.find(x => x.id === id)!, c = newClip('audio', { name: t.name, dur: this.t, in: bar * 240 / t.bpm, volume, fadeOut: 0.8 }); this.need.push({ clip: T.addLayer(this.p, c, 0), sound: id }); return this }
  fx(id: string, start: number, dur: number, amount: number, beats?: number[]) { const e = newEffect(id, EFFECTS.find(x => x.id === id)!.name, false); e.dur = dur; e.effect!.amount = amount; if (beats) e.effect!.beats = beats; T.addLayer(this.p, e, start); return this }
  done() { this.p.template = { slots: this.n }; return { p: this.p, need: this.need } }
}
const every = (step: number, to: number, from = 0) => { const o: number[] = []; for (let t = from; t < to - 0.01; t += step) o.push(+t.toFixed(4)); return o }
const V = [1080, 1920] as const, H = [1920, 1080] as const, F = [1080, 1350] as const
export const READY: Ready[] = [
  { id: 'ritmo', name: 'Cortes no ritmo', note: 'Cortes rápidos na batida, com clarão e título', w: V[0], h: V[1], slots: 12, build: () => {
    const k = new Kit('Cortes no ritmo', ...V), b = 60 / 124; for (let i = 0; i < 12; i++) k.slot(b * 2, { zoom: i % 2 ? [1.12, 1] : [1, 1.12] })
    return k.music('pulso', 0.8, 4).fx('flash', 0, k.t, 0.45, every(b * 4, k.t)).fx('pulse', 0, k.t, 0.35, every(b * 2, k.t, b)).text('SEU TÍTULO', b * 2, b * 6, { preset: 'impacto', size: 170, y: -0.05 }).text('@seuperfil', k.t - b * 6, b * 6, { preset: 'viral', size: 90, y: 0.28 }).done() } },
  { id: 'heroi', name: 'Modo herói', note: 'Velocidade que acelera e congela, para jogos e anime', w: V[0], h: V[1], slots: 4, build: () => {
    const k = new Kit('Modo herói', ...V), b = 60 / 140; for (let i = 0; i < 4; i++) k.slot(b * 8, { shape: 'heroi', filter: 'cinema' }); const cuts = every(b * 8, k.t)
    k.music('impulso', 0.85, 4).fx('shake', 0, k.t, 0.5, every(b * 4, k.t)).fx('rgb', 0, k.t, 0.6, cuts); for (const c of cuts) k.art('velocidade', c, 0.45).sound('impacto', c, 0.5); return k.text('MODO HERÓI', b * 2, b * 5, { preset: 'gibi', size: 190, y: 0.24 }).done() } },
  { id: 'viagem', name: 'Diário de viagem', note: 'Título elegante, lugar e transições suaves', w: H[0], h: H[1], slots: 6, build: () => {
    const k = new Kit('Diário de viagem', ...H), b = 60 / 110, tr = ['', 'fade', 'circle', 'wipe', 'leak', 'fade']; for (let i = 0; i < 6; i++) k.slot(b * 6, { trans: tr[i] || undefined, next: i < 5, zoom: i % 2 ? [1.1, 1] : [1, 1.1], filter: 'tarde' })
    return k.music('sol', 0.7, 4).text('Minha viagem', 0.4, b * 6, { preset: 'editorial', size: 190, y: -0.04, in: 'up' }).text('Cidade, país', b * 6 + 0.5, b * 5, { preset: 'cartao', size: 58, x: -0.3, y: 0.36, in: 'left' }).art('local', b * 6 + 0.5, b * 5, { x: -0.43, y: 0.35, scale: 0.14 }).text('Até a próxima!', k.t - b * 5, b * 5, { preset: 'editorial', size: 140, in: 'up' }).done() } },
  { id: 'antes', name: 'Antes e depois', note: 'Compara dois momentos com efeito de virada', w: V[0], h: V[1], slots: 2, build: () => {
    const k = new Kit('Antes e depois', ...V); k.slot(3.2, { next: true, filter: 'pb' }); k.slot(3.8, { trans: 'diag', zoom: [1.08, 1] })
    return k.music('brisa', 0.5, 2).text('ANTES', 0.3, 2.6, { preset: 'cartao', size: 110, y: -0.34, in: 'down' }).text('DEPOIS', 3.5, 3.4, { preset: 'viral', size: 130, y: -0.34, in: 'down' }).art('brilho', 3.7, 2.8, { x: 0.3, y: -0.22, scale: 0.34, a: '#ffffff' }).sound('whoosh', 3, 0.7).sound('certo', 3.6, 0.5).done() } },
  { id: 'top3', name: 'Top 3', note: 'Lista com contagem, do terceiro ao primeiro', w: V[0], h: V[1], slots: 3, build: () => {
    const k = new Kit('Top 3', ...V), n = ['Terceiro lugar', 'Segundo lugar', 'Primeiro lugar'], col = ['#e08a3c', '#9fb0c9', '#ffc928']; for (let i = 0; i < 3; i++) k.slot(3.6, { trans: i ? 'whip' : undefined, next: i < 2, zoom: [1, 1.08] })
    n.forEach((t, i) => { const s = i * 3.6 + 0.35; k.art('placar', s, 3, { x: 0, y: -0.33, scale: 0.34, a: col[i], text: String(3 - i), edge: true }).text(t, s + 0.2, 2.8, { preset: 'viral', size: 100, y: 0.3 }).sound(i === 2 ? 'cinema' : 'impacto', i * 3.6, 0.6) }); return k.art('coroa', 7.8, 2.8, { y: -0.425, scale: 0.22 }).music('pulso', 0.45, 4).done() } },
  { id: 'parabens', name: 'Parabéns', note: 'Homenagem com fotos, confete e corações', w: F[0], h: F[1], slots: 5, build: () => {
    const k = new Kit('Parabéns', ...F), b = 60 / 110, tr = ['', 'heart', 'circle', 'heart', 'fade']; for (let i = 0; i < 5; i++) k.slot(b * 5, { trans: tr[i] || undefined, next: i < 4, zoom: i % 2 ? [1.12, 1] : [1, 1.12] })
    return k.music('sol', 0.7, 2).art('confete', 0, k.t, { y: -0.2, scale: 1.1 }).art('faixa', 0.2, b * 9, { y: 0.32, scale: 0.85, a: '#ff4d6d' }).text('Nome da pessoa', 0.6, b * 8, { preset: 'mao', size: 120, y: 0.44 }).text('Feliz vida!', k.t - b * 8, b * 8, { preset: 'cartum', size: 130, y: 0.34 }).art('coracao', k.t - b * 8, b * 8, { x: 0.34, y: -0.36, scale: 0.24 }).done() } },
  { id: 'produto', name: 'Vitrine', note: 'Mostra um produto com preço e chamada', w: F[0], h: F[1], slots: 4, build: () => {
    const k = new Kit('Vitrine', ...F), b = 60 / 124; for (let i = 0; i < 4; i++) k.slot(b * 5, { trans: i ? 'zoom' : undefined, next: i < 3, zoom: [1, 1.08] })
    return k.music('pulso', 0.55, 4).art('novo', 0.2, b * 9, { x: 0.32, y: -0.36, scale: 0.32 }).text('Nome do produto', 0.3, b * 9, { preset: 'viral', size: 100, y: 0.34 }).art('promo', b * 10, b * 5, { y: 0.32, scale: 0.6 }).art('siga', b * 15, b * 5, { y: 0.32, scale: 0.55, text: 'LINK NA BIO' }).sound('pop', 0.2, 0.6).sound('moeda', b * 10, 0.5).done() } },
  { id: 'abertura', name: 'Abertura de canal', note: 'Entrada curta com nome e impacto', w: H[0], h: H[1], slots: 1, build: () => {
    const k = new Kit('Abertura de canal', ...H), c = k.slot(5.2, { zoom: [1.2, 1], filter: 'noite' }); c.adj.blur = 0.12; c.adj.brightness = -0.25
    return k.music('jornada', 0.7, 8).sound('subida', 0, 0.4).sound('cinema', 1.9, 0.8).fx('flash', 1.95, 0.6, 0.8, [0]).text('NOME DO CANAL', 1.95, 3.1, { preset: 'impacto', size: 190, y: -0.04, in: 'zoom' }).text('Vídeos novos toda semana', 2.7, 2.35, { preset: 'limpo', size: 62, y: 0.15, in: 'up' }).done() } },
]
/** Preenche um modelo pronto com as mídias e cria os sons e figurinhas de que ele precisa. */
export async function useReady(built: { p: Project; need: Need[] }, media: Asset[], texts: Record<string, string>, make: { sound: (id: string) => Promise<Asset>; art: (a: Art) => Promise<Asset> }, on: (k: number) => void): Promise<Project> {
  const p = structuredClone(built.p), done = new Map<string, Asset>(); let i = 0
  for (const n of built.need) {
    const c = T.getClip(p, n.clip) as Clip, key = n.sound ?? JSON.stringify(n.art); let a = done.get(key); if (!a) { a = n.sound ? await make.sound(n.sound) : await make.art(n.art!); done.set(key, a); p.assets.push(a) }
    c.assetId = a.id; c.name = a.name; if (n.sound) c.dur = a.beats ? Math.min(c.dur, a.dur - c.in) : Math.min(a.dur, Math.max(0.2, T.projectDur({ ...p, clips: p.clips.filter(x => x.slot !== undefined) }) - c.start)); on(++i / built.need.length)
  }
  const q = fillTemplate(p, media, texts, p.name); q.tracks.forEach(t => { if (!t.id) t.id = uid() }); return q
}
