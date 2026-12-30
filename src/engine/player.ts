import type { Project } from '../core/types'
import { projectDur } from '../core/timeline'
import { Compositor } from './compositor'
import { PreviewProvider } from './providers'
import { SR } from './dsp'

const CHUNK = 9600 // 0,2 s
class RemoteMixer {
  private w = new Worker(new URL('./mixer.worker.ts', import.meta.url), { type: 'module' }); private n = 0; private sent: Project | null = null
  private wait = new Map<number, (v: [Float32Array, Float32Array]) => void>()
  constructor() { this.w.onmessage = e => { if (e.data.warn) console.warn('áudio', e.data.warn); const f = this.wait.get(e.data.id); this.wait.delete(e.data.id); f?.([e.data.l, e.data.r]) } }
  render(p: Project, from: number, n: number) {
    const id = ++this.n, project = p === this.sent ? undefined : p; this.sent = p
    return new Promise<[Float32Array, Float32Array]>(r => { this.wait.set(id, r); this.w.postMessage({ id, project, from, n }) })
  }
  reset() { this.w.postMessage({ reset: true }) }
}
/** Reprodução da prévia. O relógio é o do áudio, para o som nunca falhar. */
export class Player {
  playing = false; time = 0; level = 0
  /** o aparelho não acompanha a prévia na resolução normal; vale até fechar o aplicativo */
  slow: 0 | 1 | 2 = 0; onSlow?: () => void
  /** segundos de som prontos à frente; dobra no aparelho que já atrasou uma vez */
  private reserve = 1
  private pace = 0; private lastTick = 0; private late = 0
  onTime?: (t: number) => void; onState?: (playing: boolean) => void; onError?: (m: string) => void
  private comp?: Compositor; private prov = new PreviewProvider(() => this.invalidate())
  private ctx?: AudioContext; private master?: GainNode; private mixer = new RemoteMixer(); private started = false; private waiting = 0; private ready = 0; private drawn = 0; private timer = 0
  private t0 = 0; private c0 = 0; private next = 0; private raf = 0; private dirty = false; private run = 0
  private sources = new Set<AudioBufferSourceNode>(); private levels: { at: number; v: number }[] = []
  constructor(private getProject: () => Project | null) {}

  attach(canvas: HTMLCanvasElement) {
    this.comp?.dispose(); this.comp = undefined
    try { this.comp = new Compositor(canvas, true) } catch (e) { this.onError?.((e as Error).message) }
    canvas.addEventListener('webglcontextrestored', () => this.invalidate())
    this.invalidate()
  }
  resize(w: number, h: number) { const c = this.comp?.canvas; if (c && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; this.draw() } }
  invalidate() { if (this.playing || this.dirty) return; this.dirty = true; requestAnimationFrame(() => { this.dirty = false; if (!this.playing) this.draw() }) }
  private draw() {
    const p = this.getProject(); if (!p || !this.comp) return
    const d = projectDur(p), t = Math.min(this.time, Math.max(0, d - 0.5 / p.fps))
    this.prov.sync(p, t, this.playing)
    try { this.comp.render(p, t, this.prov) } catch (e) { console.error(e) }
  }
  /** Cópia pequena do quadro atual, na proporção do projeto. `hide` tira um clipe da cena (o efeito que está sendo trocado). */
  still(short: number, hide?: string): OffscreenCanvas | null {
    const p = this.getProject(); if (!p || !this.comp || !projectDur(p)) return null
    const cv = this.comp.canvas, t = Math.min(this.time, Math.max(0, projectDur(p) - 0.5 / p.fps)), k = short / Math.min(p.w, p.h), o = new OffscreenCanvas(Math.max(2, Math.round(p.w * k)), Math.max(2, Math.round(p.h * k)))
    try { this.comp.render(hide ? { ...p, clips: p.clips.filter(c => c.id !== hide) } : p, t, this.prov); o.getContext('2d')!.drawImage(cv as HTMLCanvasElement, 0, 0, o.width, o.height) } catch (e) { console.error(e); return null }
    if (hide) this.invalidate(); return o
  }
  /** Garante que a prévia do instante atual está pronta (usado em capturas). */
  async settle(ms = 4000) {
    const end = performance.now() + ms, p = this.getProject()
    while (p && performance.now() < end) { this.draw(); const t = Math.min(this.time, projectDur(p) - 0.5 / p.fps); if (this.prov.settled(p, t)) break; await new Promise(r => setTimeout(r, 25)) }
    this.draw()
  }
  seek(t: number, notify = true) {
    const p = this.getProject(); if (!p) return
    this.time = Math.min(projectDur(p), Math.max(0, t))
    if (this.playing) { this.stopAudio(); this.startAudio() }
    if (notify) this.onTime?.(this.time)
    this.invalidate()
  }
  async play() {
    const p = this.getProject(); if (!p || this.playing) return
    const d = projectDur(p); if (d <= 0) return
    if (this.time >= d - 0.05) this.time = 0
    if (!this.ctx) { this.ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination) }
    if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 1000))])
    this.playing = true; this.lastTick = 0; this.pace = 16; this.late = 0; this.onState?.(true)
    this.startAudio(); this.loop()
  }
  private startAudio() {
    this.run++; this.started = false
    this.t0 = this.time; this.c0 = 0; this.next = Math.round(this.time * SR)
    this.waiting = 0; this.ready = this.next; this.pump(this.run)
    clearInterval(this.timer); this.timer = window.setInterval(() => this.pump(this.run), 80)
  }
  /**
   * Mantém ~1 s de som encomendado à frente. Os pedidos vão em paralelo para o processo de áudio:
   * mesmo com a tela lenta, vários trechos chegam de uma vez e o som não falha.
   */
  private pump(run: number) {
    const p = this.getProject(), c = this.ctx
    if (!p || !c || !this.playing || run !== this.run) return
    const now = this.started ? this.t0 + c.currentTime - this.c0 : this.t0
    while (this.waiting < 12 && this.next / SR - now < this.reserve) {
      const from = this.next, asked = performance.now(); this.next += CHUNK; this.waiting++
      void this.mixer.render(p, from, CHUNK).then(d => { if (run !== this.run) return; this.waiting--; this.schedule(from, d, (performance.now() - asked) / 1000); this.pump(run) })
    }
  }
  private schedule(from: number, [l, r]: [Float32Array, Float32Array], took: number) {
    const c = this.ctx!, b = c.createBuffer(2, CHUNK, SR); b.copyToChannel(l as Float32Array<ArrayBuffer>, 0); b.copyToChannel(r as Float32Array<ArrayBuffer>, 1)
    const at = this.c0 + from / SR - this.t0
    // o relógio só parte quando o primeiro som está pronto; se o aparelho atrasar, ele espera em vez de cortar
    if (!this.started) { this.started = true; this.c0 = c.currentTime + 0.1 + Math.min(0.4, Math.max(0, took - 0.1)) }
    else if (at < c.currentTime) { this.c0 += c.currentTime - at + 0.25; this.late += 500; this.reserve = 2 }
    const s = c.createBufferSource(); s.buffer = b; s.connect(this.master!); s.onended = () => this.sources.delete(s)
    const when = this.c0 + from / SR - this.t0
    s.start(when); this.sources.add(s); this.ready = from + CHUNK
    let pk = 0; for (let i = 0; i < CHUNK; i += 8) pk = Math.max(pk, Math.abs(l[i]), Math.abs(r[i]))
    this.levels.push({ at: when, v: pk })
  }
  /** momento (performance.now) em que o som de `time` ao dar play sai do aparelho; nulo enquanto não começou */
  soundAt(): number | null { return this.playing && this.started && this.ctx ? performance.now() + (this.c0 - this.ctx.currentTime) * 1000 : null }
  get outLag() { return this.ctx ? (this.ctx.outputLatency || this.ctx.baseLatency || 0) : 0 }
  private stopAudio() { this.run++; clearInterval(this.timer); this.sources.forEach(s => { try { s.stop() } catch { /* já parou */ } }); this.sources.clear(); this.levels = [] }
  private loop = () => {
    if (!this.playing) return
    const p = this.getProject(); if (!p) return this.pause()
    const now = this.ctx!.currentTime
    if (this.started) this.time = Math.max(this.time, this.t0 + now - this.c0)
    while (this.levels.length > 1 && this.levels[1].at <= now) this.levels.shift()
    this.level = this.levels[0]?.v ?? 0
    if (this.time >= projectDur(p)) { this.time = projectDur(p); this.pause(); this.onTime?.(this.time); return }
    // menos de ~14 quadros por segundo, ou som atrasado, por mais de 1 s: reduz a resolução da prévia
    const tick = performance.now(), gap = this.lastTick ? Math.min(1000, tick - this.lastTick) : 16; this.lastTick = tick
    if (gap > 150) this.reserve = 2 // tela lenta: mais som pronto antes que ele falte
    this.pace += (gap - this.pace) * 0.15; this.late = this.pace > 72 ? this.late + gap : 0
    if (this.slow < 2 && this.late > 1000) { this.slow = this.slow ? 2 : 1; this.late = 0; this.onSlow?.() }
    // som primeiro: com pouca reserva, a imagem abre mão de quadros para o processador dar conta do áudio
    const ahead = this.started ? this.c0 + this.ready / SR - this.t0 - now : 0, t = performance.now()
    if (ahead > 0.4 || t - this.drawn > (ahead > 0.15 ? 180 : 400)) { this.draw(); this.drawn = t }
    this.onTime?.(this.time)
    this.raf = requestAnimationFrame(this.loop)
  }
  pause() {
    if (!this.playing) return
    this.playing = false; cancelAnimationFrame(this.raf); this.stopAudio(); this.level = 0; this.onState?.(false); this.invalidate()
  }
  toggle() { if (this.playing) this.pause(); else void this.play() }
  setMonitor(v: number) { if (this.master) this.master.gain.value = v }
  dispose() { this.pause(); this.mixer.reset(); this.prov.dispose(); this.comp?.dispose(); void this.ctx?.close() }
}
