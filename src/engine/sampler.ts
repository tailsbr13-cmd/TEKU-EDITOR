/** Amostras da biblioteca: o mesmo motor da prévia e da exportação, em tamanho pequeno e com uma imagem parada. */
import type { Asset, Clip, Project } from '../core/types'
import { clipFromAsset, newEffect, newProject, newTrack } from '../core/factory'
import { Compositor, type FrameProvider } from './compositor'

export type Still = OffscreenCanvas | HTMLCanvasElement | ImageBitmap
const asset = (id: string, w: number, h: number): Asset => ({ id, kind: 'image', name: id, size: 0, storage: 'app', mime: '', dur: 0, w, h, fps: 0, hasAudio: false })
/** Duração do ciclo da amostra, em segundos. */
export const LOOP = 3
export class Sampler {
  readonly canvas: OffscreenCanvas; private comp: Compositor; private pics: [Still, Still] | null = null; private n = 0
  private fp: FrameProvider = { frame: c => { const s = this.pics?.[c.assetId === 'b' ? 1 : 0]; return s ? { source: s, w: s.width, h: s.height, key: this.n, mip: true } : null } }
  constructor(w: number, h: number) { this.canvas = new OffscreenCanvas(w, h); this.comp = new Compositor(this.canvas, true) }
  stills(a: Still, b: Still = a) { this.pics = [a, b]; this.n++ }
  private base(a: Partial<Clip>, b?: Partial<Clip>): Project {
    const p = newProject('', this.canvas.width, this.canvas.height), [x, y] = this.pics!
    p.assets = [asset('a', x.width, x.height), asset('b', y.width, y.height)]
    p.clips = [a, b].flatMap((o, i) => o ? [{ ...clipFromAsset(p.assets[i], LOOP), id: 'ab'[i], trackId: p.tracks[0].id, fit: 'cover' as const, ...o }] : []); return p
  }
  private memo = new Map<string, Project>()
  /** Efeito no instante t do ciclo. A imagem passeia um pouco, para os efeitos de rastro terem movimento. */
  effect(e: Partial<NonNullable<Clip['effect']>> & { id: string }, t: number, move = false) {
    if (!this.pics) return
    const key = `${this.n}${move}${JSON.stringify(e)}`; let p = this.memo.get(key)
    if (!p) {
      p = this.base({}); const tr = newTrack('effect'), c = newEffect(e.id, '', false); Object.assign(c.effect!, e); c.id = 'fx' + e.id; c.trackId = tr.id; c.dur = LOOP
      p.tracks.push(tr); p.clips.push(c)
      if (move) p.clips[0].keys = [-1, 1, -1, 1, -1].map((s, i) => ({ t: i * LOOP / 4, x: s * 0.17, y: 0, scale: 1.4, rotation: 0, opacity: 1, ease: 'inout' as const }))
      if (this.memo.size > 240) this.memo.clear(); this.memo.set(key, p)
    }
    this.comp.render(p, Math.min(LOOP - 0.001, t), this.fp)
  }
  trans(id: string, k: number) {
    if (!this.pics) return
    const key = `t${this.n}${id}`; let p = this.memo.get(key)
    if (!p) { p = this.base({ dur: 1 }, { dur: 1, start: 0, trans: { type: id, dur: 1 } }); this.memo.set(key, p) }
    this.comp.render(p, Math.min(0.99999, k), this.fp)
  }
  dispose() { this.comp.dispose() }
}
