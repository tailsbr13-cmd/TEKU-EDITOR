import { AudioSampleSink, type AudioSample, type Input } from 'mediabunny'
import type { Asset, Clip, Project } from '../core/types'
import { end, gainAt, getAsset, hasAudio, isTimed, partner, sourceTime, speedAt } from '../core/timeline'
import { EQ_FREQS } from '../core/factory'
import { openInput } from '../media/assets'
import { VoiceEnhancer, Equalizer, Limiter, LOOK, Resampler, silence, SR, varispeed, type Source, type Stereo } from './dsp'

/** Lê o áudio de um arquivo em sequência, em 48 kHz estéreo, sem carregar tudo na memória. */
export class PcmStream implements Source {
  private input?: Input; private it?: AsyncGenerator<AudioSample, void, unknown>
  private cur?: Stereo; private off = 0; private pos = 0; private done = false; private rs?: Resampler; private sr = SR
  constructor(private asset: Asset, private from: number) {}
  private async open() {
    this.input = await openInput(this.asset)
    const tr = await this.input.getPrimaryAudioTrack()
    if (!tr) { this.done = true; return }
    this.sr = await tr.getSampleRate()
    this.pos = Math.round(this.from * this.sr)
    this.it = new AudioSampleSink(tr).samples(this.from)
    if (this.sr !== SR) this.rs = new Resampler({ read: n => this.raw(n) }, this.sr / SR)
  }
  private async next() {
    const r = await this.it!.next()
    if (r.done) { this.done = true; return }
    const s = r.value, n = s.numberOfFrames, ch = s.numberOfChannels
    const l = new Float32Array(n); let rr = l
    s.copyTo(l, { planeIndex: 0, format: 'f32-planar' })
    if (ch > 1) { rr = new Float32Array(n); s.copyTo(rr, { planeIndex: 1, format: 'f32-planar' }) }
    if (ch >= 6) { const c = new Float32Array(n); s.copyTo(c, { planeIndex: 2, format: 'f32-planar' }); for (let i = 0; i < n; i++) { l[i] = l[i] * 0.7 + c[i] * 0.5; rr[i] = rr[i] * 0.7 + c[i] * 0.5 } }
    const at = Math.round(s.timestamp * this.sr); s.close()
    // alinha pelo carimbo de tempo: preenche lacunas e descarta o que veio antes
    let gap = at - this.pos
    if (Math.abs(gap) < 4) gap = 0
    if (gap > 0) { const a = silence(n + gap); a[0].set(l, gap); a[1].set(rr, gap); this.cur = a; this.off = 0 }
    else { this.cur = [l, rr]; this.off = Math.min(n, -gap) }
  }
  private async raw(n: number): Promise<Stereo> {
    const out = silence(n); let k = 0
    while (k < n) {
      if (!this.cur || this.off >= this.cur[0].length) { if (this.done) break; this.cur = undefined; await this.next(); continue }
      const m = Math.min(n - k, this.cur[0].length - this.off)
      out[0].set(this.cur[0].subarray(this.off, this.off + m), k); out[1].set(this.cur[1].subarray(this.off, this.off + m), k)
      k += m; this.off += m; this.pos += m
    }
    return out
  }
  async read(n: number) { if (!this.input) await this.open(); return this.rs ? this.rs.read(n) : this.raw(n) }
  /** verdadeiro quando o arquivo acabou */
  get ended() { return this.done && (!this.cur || this.off >= this.cur[0].length) }
  close() { void this.it?.return?.(); this.it = undefined; this.done = true; this.cur = undefined; this.input?.dispose() }
}

/** O arquivo tratado cobre todo o trecho usado pelo clipe? */
export const covers = (x: Asset, c: Clip) => { const o = x.denoiseOf?.in ?? 0; return c.in >= o - 0.05 && c.in + c.dur * c.speed <= o + x.dur + 0.1 }
const soundKey = (c: Clip) => JSON.stringify([c.assetId, c.start, c.in, c.speed, c.ramp, c.keepPitch, c.pitch, c.denoise, c.eq, c.voice])

class Voice {
  key: string; pos: number
  private dry: PcmStream; private wet?: PcmStream; private chain: Source; private eq: Equalizer; private fx?: VoiceEnhancer
  constructor(p: Project, public clip: Clip, at: number) {
    this.key = soundKey(clip); this.pos = at
    const src = sourceTime(clip, at / SR)
    this.dry = new PcmStream(getAsset(p, clip.assetId)!, src)
    let s: Source = this.dry
    const d = clip.denoise, x = d?.on && d.amount > 0 ? getAsset(p, d.assetId) : undefined
    const w = x && covers(x, clip) ? x : undefined
    if (w && d) {
      const wet = (this.wet = new PcmStream(w, src - d.in)), dry = this.dry, k = d.amount
      s = { async read(n) { const [a, b] = await Promise.all([dry.read(n), wet.read(n)]); for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) a[c][i] += (b[c][i] - a[c][i]) * k; return a } }
    }
    this.chain = varispeed(s, clip.speed, clip.pitch, clip.keepPitch, clip.ramp && (i => speedAt(clip, (at + i) / SR)))
    this.eq = new Equalizer(clip.eq, EQ_FREQS)
    if (clip.voice?.on) this.fx = new VoiceEnhancer(clip.voice.amount, clip.voice.gain)
  }
  async read(n: number) { const o = await this.chain.read(n); this.fx?.process(o); this.eq.process(o); this.pos += n; return o }
  close() { this.dry.close(); this.wet?.close() }
}

/** Mistura todas as trilhas. Posições em amostras de 48 kHz para emendas perfeitas. */
export class Mixer {
  private voices = new Map<string, Voice>()
  onError?: (c: Clip, e: unknown) => void
  private lim = new Limiter(); private at = -1
  /** Som final a partir da amostra `from`. O limitador lê um instante à frente, então a mistura corre LOOK amostras adiantada. */
  async render(p: Project, from: number, n: number): Promise<Stereo> {
    if (this.at !== from) { this.lim = new Limiter(); this.lim.process(await this.mix(p, from, LOOK)) }
    this.at = from + n; const out = await this.mix(p, from + LOOK, n); this.lim.process(out); return out
  }
  private async mix(p: Project, from: number, n: number): Promise<Stereo> {
    const out = silence(n), live = new Set<string>()
    await Promise.all(p.clips.map(async c => {
      if (!isTimed(c) || c.muted || !hasAudio(p, c)) return
      if (p.tracks.find(t => t.id === c.trackId)?.muted) return
      const a = Math.max(from, Math.round(c.start * SR)), b = Math.min(from + n, Math.round(end(c) * SR))
      if (b <= a) return
      live.add(c.id)
      let v = this.voices.get(c.id)
      if (!v || v.pos !== a || v.key !== soundKey(c)) { v?.close(); this.voices.set(c.id, (v = new Voice(p, c, a))) }
      let s: Stereo
      try { s = await v.read(b - a) } catch (e) { this.onError?.(c, e); return }
      const o = a - from, B = 64, tr = transGain(p, c)
      for (let i = 0; i < b - a; i += B) {
        const m = Math.min(B, b - a - i), t0 = (a + i) / SR, t1 = (a + i + m) / SR
        const g0 = gainAt(c, t0 - c.start) * tr(t0), g1 = gainAt(c, Math.min(c.dur, t1 - c.start)) * tr(t1), dg = (g1 - g0) / m
        for (let j = 0; j < m; j++) { const g = g0 + dg * j; out[0][o + i + j] += s[0][i + j] * g; out[1][o + i + j] += s[1][i + j] * g }
      }
    }))
    for (const [id, v] of this.voices) if (!live.has(id)) { v.close(); this.voices.delete(id) }
    return out
  }
  reset() { this.at = -1; this.voices.forEach(v => v.close()); this.voices.clear() }
}
/** Durante uma transição de vídeo o som dos dois clipes se cruza. */
function transGain(p: Project, c: Clip): (t: number) => number {
  // o som separado segue a transição do vídeo a que está ligado
  if (c.trackId !== p.tracks[0].id) { const v = partner(p, c); if (!v || v.trackId !== p.tracks[0].id || Math.abs(v.start - c.start) > 0.02 || Math.abs(v.dur - c.dur) > 0.02) return () => 1; c = v }
  const main = p.clips.filter(x => x.trackId === c.trackId), i = main.findIndex(x => x.id === c.id), nx = main[i + 1]
  const di = c.trans?.dur ?? 0, dn = nx?.trans?.dur ?? 0
  if (!di && !dn) return () => 1
  return t => {
    let g = 1
    if (di && t < c.start + di) g *= Math.sin(Math.max(0, (t - c.start) / di) * Math.PI / 2)
    if (dn && t > nx.start) g *= Math.cos(Math.min(1, (t - nx.start) / dn) * Math.PI / 2)
    return g
  }
}
