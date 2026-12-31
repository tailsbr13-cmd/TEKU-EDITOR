import { CanvasSink, type Input, type WrappedCanvas } from 'mediabunny'
import type { Asset, Clip, Project } from '../core/types'
import { end, getAsset, sourceTime, speedAt } from '../core/timeline'
import { assetUrl, loadImage, openInput, videoTrack } from '../media/assets'
import { mattes } from './matte'
import { Stall, within } from './guard'
import { baseSize, type Frame, type FrameProvider } from './compositor'

let serial = 0
class ImageCache {
  private m = new Map<string, ImageBitmap | null>(); private p = new Map<string, Promise<void>>()
  constructor(private cap: number) {}
  get(id: string) { const b = this.m.get(id); if (b) { this.m.delete(id); this.m.set(id, b) } return b }
  load(a: Asset): Promise<void> {
    if (this.m.has(a.id)) return Promise.resolve()
    let p = this.p.get(a.id)
    if (!p) {
      p = loadImage(a).catch(() => null).then(b => {
        this.m.set(a.id, b); this.p.delete(a.id)
        if (this.m.size > this.cap) { const k = this.m.keys().next().value!; this.m.get(k)?.close(); this.m.delete(k) }
      }); this.p.set(a.id, p)
    }
    return p
  }
  clear() { this.m.forEach(b => b?.close()); this.m.clear() }
}
const imgFrame = (b: ImageBitmap, id: string): Frame => ({ source: b, w: b.width, h: b.height, key: id, mip: true })

/** Decodificador reserva: quando o player nativo não abre o arquivo, busca quadros pelo WebCodecs. */
class SeekDecoder {
  private input?: Input; private sink?: CanvasSink; private busy = false; private want = -1; last?: WrappedCanvas; key = 0
  constructor(private a: Asset, private changed: () => void) {}
  seek(t: number) { if (Math.abs(this.want - t) < 1e-4) return; this.want = t; void this.run() }
  private async run() {
    if (this.busy) return; this.busy = true
    try {
      if (!this.sink) { this.input = await openInput(this.a); this.sink = new CanvasSink((await videoTrack(this.input))!, { poolSize: 2, ...(this.a.w > 1280 ? { width: 1280 } : {}) }) }
      for (let t = -1; t !== this.want;) { t = this.want; const f = await this.sink.getCanvas(t); if (f && f.timestamp !== this.last?.timestamp) { this.last = f; this.key = ++serial; this.changed() } }
    } catch (e) { console.warn('decodificador reserva', e) } finally { this.busy = false }
  }
  close() { this.input?.dispose() }
}

const hdr = new Map<string, boolean | Promise<void>>()
/** Descobre uma vez se o vídeo é HDR. */
const isHdr = (a: Asset, done: () => void) => {
  const v = hdr.get(a.id); if (typeof v === 'boolean') return v
  if (!v) hdr.set(a.id, openInput(a).then(async i => { try { hdr.set(a.id, await (await i.getPrimaryVideoTrack())?.hasHighDynamicRange() ?? false) } finally { i.dispose() } }).catch(() => { hdr.set(a.id, false) }).then(done))
  return false
}
/**
 * HDR na tela comum: enviado direto à placa de vídeo, o navegador estoura as partes claras; passando por um canvas 2D ele
 * comprime o brilho e preserva os detalhes. A exportação já passa por ali, então prévia e arquivo usam o mesmo caminho.
 */
class Flat {
  private c = new OffscreenCanvas(2, 2); private g = this.c.getContext('2d')!; private key = -1
  draw(el: HTMLVideoElement, key: number, max = 1280) {
    if (key !== this.key) { const k = Math.min(1, max / Math.max(el.videoWidth, el.videoHeight)), w = Math.max(2, Math.round(el.videoWidth * k)), h = Math.max(2, Math.round(el.videoHeight * k)); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h } this.g.drawImage(el, 0, 0, w, h); this.key = key }
    return this.c
  }
}
interface Slot { el: HTMLVideoElement; a: Asset; flat?: Flat; asset: string; key: number; want: number; /** segundo do quadro que está de fato na tela */ shown?: number; fallback?: SeekDecoder; used: number }
/** Quadros da prévia: elementos <video> (decodificação por hardware) sincronizados pelo relógio de áudio. */
export class PreviewProvider implements FrameProvider {
  private slots = new Map<string, Slot>(); private images = new ImageCache(16); private playing = false
  constructor(private changed: () => void) {}
  private slot(c: Clip, a: Asset): Slot {
    let s = this.slots.get(c.id)
    if (s && s.asset === a.id) { s.used = performance.now(); return s }
    if (s) this.release(c.id)
    const el = document.createElement('video')
    el.muted = true; el.playsInline = true; el.preload = 'auto'; el.disablePictureInPicture = true
    s = { el, a, asset: a.id, key: ++serial, want: -1, used: performance.now() }
    const slot = s
    el.onerror = () => { slot.fallback ??= new SeekDecoder(a, this.changed); this.changed() }
    el.onloadeddata = el.onseeked = () => {
      slot.key = ++serial
      if (!this.playing && slot.want >= 0 && Math.abs(el.currentTime - slot.want) > 0.002) el.currentTime = slot.want
      this.changed()
    }
    if (el.requestVideoFrameCallback) { const f = (_: number, m: { mediaTime: number }) => { slot.shown = m.mediaTime; if (this.slots.get(c.id) === slot) el.requestVideoFrameCallback(f) }; el.requestVideoFrameCallback(f) }
    void assetUrl(a).then(u => { el.src = u }).catch(() => {})
    this.slots.set(c.id, s); return s
  }
  private release(id: string) { const s = this.slots.get(id); if (!s) return; s.el.onseeked = s.el.onloadeddata = s.el.onerror = null; s.el.pause(); s.el.removeAttribute('src'); s.el.load(); s.fallback?.close(); this.slots.delete(id) }

  /** Ajusta todos os vídeos para o instante t e prepara os próximos. */
  sync(p: Project, t: number, playing: boolean) {
    this.playing = playing
    const now = performance.now()
    for (const c of p.clips) {
      if (c.type !== 'video' && c.type !== 'image') continue
      const a = getAsset(p, c.assetId); if (!a) continue
      const on = t >= c.start - 1e-6 && t < end(c), soon = !on && c.start > t && c.start - t < (playing ? 1.6 : 0.4)
      if (!on && !soon) { const s = this.slots.get(c.id); if (s && !s.el.paused) s.el.pause(); continue }
      if (c.type === 'image') { if (!this.images.get(a.id)) void this.images.load(a).then(this.changed); continue }
      if (p.tracks.find(x => x.id === c.trackId)?.hidden) continue
      const s = this.slot(c, a), src = Math.min(a.dur - 0.01, Math.max(0, on ? sourceTime(c, t) : c.in)) + 0.0005
      if (s.fallback) { s.fallback.seek(src); continue }
      const el = s.el
      if (playing && on) {
        const rate = Math.min(16, Math.max(0.0625, speedAt(c, t))), drift = el.currentTime - src
        if (el.paused) { if (Math.abs(drift) > 0.06 && !el.seeking) el.currentTime = src; if (el.readyState >= 2) void el.play().catch(() => {}) }
        else if (Math.abs(drift) > 0.25 * Math.max(1, rate) && !el.seeking) el.currentTime = src + 0.05 * rate
        // corrige pequenos atrasos sem saltos visíveis
        const adj = Math.abs(drift) > 0.03 ? Math.max(-0.12, Math.min(0.12, -drift * 0.8)) : 0
        const r = Math.min(16, Math.max(0.0625, rate * (1 + adj)))
        if (Math.abs(el.playbackRate - r) > 0.01) el.playbackRate = r
      } else {
        if (!el.paused) el.pause()
        s.want = src
        if (!el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - src) > 0.002) el.currentTime = src
      }
    }
    for (const [id, s] of this.slots) if (now - s.used > 4000 || (this.slots.size > 6 && now - s.used > 400)) this.release(id)
  }
  frame(c: Clip): Frame | null {
    if (c.type === 'image') { const b = this.images.get(c.assetId!); return b ? imgFrame(b, c.assetId!) : null }
    const s = this.slots.get(c.id); if (!s) return null
    if (s.fallback) { const f = s.fallback.last; return f ? { source: f.canvas, w: f.canvas.width, h: f.canvas.height, key: s.fallback.key, t: f.timestamp } : null }
    if (s.el.readyState < 2) return null
    const key = this.playing ? ++serial : s.key, bright = isHdr(s.a, () => { s.key = ++serial; this.changed() })
    return { source: bright ? (s.flat ??= new Flat()).draw(s.el, key) : s.el, w: s.el.videoWidth, h: s.el.videoHeight, key, t: this.playing ? s.shown ?? s.el.currentTime : s.want >= 0 ? s.want : s.el.currentTime }
  }
  /** verdadeiro quando os quadros do instante atual já chegaram */
  settled(p: Project, t: number) {
    return p.clips.every(c => {
      if (t < c.start || t >= end(c)) return true
      const m = c.matte?.on ? mattes.get(getAsset(p, c.matte.assetId)) : null; if (m && !m.bad && !m.at(sourceTime(c, t))) return false
      if (c.type === 'image') return this.images.get(c.assetId!) !== undefined
      if (c.type !== 'video') return true
      const s = this.slots.get(c.id); if (!s) return false
      return s.fallback ? !!s.fallback.last : s.el.readyState >= 2 && !s.el.seeking && Math.abs(s.el.currentTime - s.want) < 0.01
    })
  }
  dispose() { for (const id of [...this.slots.keys()]) this.release(id); this.images.clear() }
}

/** Quadros exatos para exportação, decodificados em ordem pelo WebCodecs. */
export class ExportProvider implements FrameProvider {
  private its = new Map<string, { it?: AsyncGenerator<WrappedCanvas | null, void, unknown>; input?: Input; el?: HTMLVideoElement }>()
  private cur = new Map<string, Frame>(); private images = new ImageCache(12)
  constructor(private p: Project, private times: number[], private W: number, private H: number, private simple = false) {}
  /** Leitura pelo player do sistema: mais lenta, mas funciona quando o decodificador direto falha ou trava. */
  private async byPlayer(a: Asset) {
    const el = document.createElement('video'); el.muted = true; el.preload = 'auto'; el.src = await assetUrl(a)
    await new Promise((r, j) => { el.onloadeddata = r; el.onerror = () => j(new Error(`Não foi possível ler "${a.name}".`)) })
    return { el }
  }
  private async open(c: Clip, a: Asset) {
    const input = await openInput(a), v = await videoTrack(input)
    if (!v || this.simple || !(await v.canDecode())) { input.dispose(); return this.byPlayer(a) }
    const s = Math.max(c.tf.scale, ...c.keys.map(k => k.scale)) * 1.3, [bw] = baseSize(this.p, c, this.W, this.H)
    const need = Math.ceil(bw * s / (c.auto?.['crop.l'] || c.auto?.['crop.r'] ? 0.25 : 1 - c.crop.l - c.crop.r) / 2) * 2
    const first = await v.getFirstTimestamp()
    const sink = new CanvasSink(v, { poolSize: 1, ...(need < a.w * 0.8 ? { width: need } : {}) })
    const ts = this.times.filter(t => t >= c.start - 1e-6 && t < end(c) - 1e-6).map(t => Math.max(first, Math.min(a.dur - 1e-3, sourceTime(c, t)) + 1e-4))
    return { it: sink.canvasesAtTimestamps(ts), input }
  }
  /** Deve ser chamado uma vez por quadro, na ordem de `times`. */
  async prepare(t: number) {
    const p = this.p
    await Promise.all(p.clips.map(async c => {
      const on = t >= c.start - 1e-6 && t < end(c) - 1e-6
      if (!on) { if (t >= end(c) && this.its.has(c.id)) this.close(c.id); return }
      const a = getAsset(p, c.assetId)
      if (!a || (c.type !== 'video' && c.type !== 'image') || p.tracks.find(x => x.id === c.trackId)?.hidden) return
      if (c.type === 'image') { await this.images.load(a); const b = this.images.get(a.id); if (!b) throw new Error(`Não foi possível ler "${a.name}".`); this.cur.set(c.id, imgFrame(b, a.id)); if (c.matte?.on) await mattes.get(getAsset(p, c.matte.assetId))?.prepare(0); return }
      let s = this.its.get(c.id)
      if (!s) this.its.set(c.id, (s = await this.open(c, a)))
      let r: IteratorResult<WrappedCanvas | null, void> | undefined
      if (s.it) {
        try { r = await within(s.it.next(), 25, 'leitura') } catch (e) {
          if (!(e instanceof Stall)) throw e
          console.warn('decodificador parou; segue pelo player', a.name); void s.it.return?.().catch(() => {}); this.its.set(c.id, (s = await this.byPlayer(a)))
        }
      }
      if (r) {
        if (!r.done && r.value) this.cur.set(c.id, { source: r.value.canvas, w: r.value.canvas.width, h: r.value.canvas.height, key: r.value.timestamp, t: r.value.timestamp })
      } else {
        const el = s.el!, want = Math.min(a.dur - 0.01, sourceTime(c, t)) + 0.0005
        if (Math.abs(el.currentTime - want) > 1e-3) await new Promise<void>(r => { el.onseeked = () => r(); el.currentTime = want })
        this.cur.set(c.id, { source: el, w: el.videoWidth, h: el.videoHeight, key: ++serial, t: want })
      }
      if (c.matte?.on) await mattes.get(getAsset(p, c.matte.assetId))?.prepare(this.cur.get(c.id)?.t ?? sourceTime(c, t))
    }))
  }
  frame(c: Clip) { return this.cur.get(c.id) ?? null }
  private close(id: string) { const s = this.its.get(id); void s?.it?.return?.(); s?.input?.dispose(); s?.el?.removeAttribute('src'); this.its.delete(id); this.cur.delete(id) }
  dispose() { for (const id of [...this.its.keys()]) this.close(id); this.images.clear() }
}
