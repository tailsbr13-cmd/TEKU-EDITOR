import type { Asset } from '../core/types'
import { uid } from '../core/factory'
import { PcmStream } from '../engine/audio'
import { SR } from '../engine/dsp'
import { mediaWriter } from '../media/platform'

export class NoiseEngine {
  private w = new Worker(new URL('./denoise.worker.ts', import.meta.url), { type: 'module' }); private n = 0; private wait = new Map<number, { res: (v: { ch: Float32Array[]; vad: Float32Array }) => void; rej: (e: Error) => void }>(); private first = true
  constructor() {
    this.w.onmessage = e => { const p = this.wait.get(e.data.id); this.wait.delete(e.data.id); if (e.data.error) p?.rej(new Error(e.data.error)); else p?.res(e.data) }
    this.w.onerror = e => { this.wait.forEach(p => p.rej(new Error(e.message || 'Falha no processador de ruído'))); this.wait.clear() }
  }
  /** O tamanho dos blocos precisa ser múltiplo de 480 amostras. */
  run(ch: Float32Array[]) {
    const id = ++this.n, reset = this.first; this.first = false
    return new Promise<{ ch: Float32Array[]; vad: Float32Array }>((res, rej) => { this.wait.set(id, { res, rej }); this.w.postMessage({ id, ch, reset }, ch.map(c => c.buffer) as Transferable[]) })
  }
  close() { this.w.terminate() }
}
/** Atraso da RNNoise, medido nos testes, compensado para o som tratado casar com o original. */
export const RN_DELAY = 960

export function wavHeader(frames: number, ch: number) {
  const b = new DataView(new ArrayBuffer(44)), s = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))), len = frames * ch * 2
  s(0, 'RIFF'); b.setUint32(4, 36 + len, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, ch, true)
  b.setUint32(24, SR, true); b.setUint32(28, SR * ch * 2, true); b.setUint16(32, ch * 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, len, true)
  return new Uint8Array(b.buffer)
}
export async function denoiseMedia(a: Asset, from: number, to: number, onProgress: (k: number) => void, signal: AbortSignal): Promise<Asset> {
  const frames = Math.round((to - from) * SR), id = uid(), path = `${id}.wav`, eng = new NoiseEngine(), src = new PcmStream(a, from), out = await mediaWriter(path)
  try {
    const block = SR // 1 s
    let done = 0, skip = RN_DELAY, mono: boolean | null = null, bytes = 44
    while (done < frames) {
      signal.throwIfAborted()
      const [l, r] = await src.read(block)
      if (mono === null || mono) { let same = true; for (let i = 0; i < block; i += 7) if (Math.abs(l[i] - r[i]) > 1e-4) { same = false; break } if (mono === null) mono = same }
      // clipes "estéreo" com os dois canais iguais são tratados uma vez só
      const { ch } = await eng.run(mono ? [l] : [l, r])
      const n = Math.min(block - skip, frames - done), pcm = new Int16Array(n * 2)
      for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) pcm[i * 2 + c] = Math.max(-32768, Math.min(32767, Math.round((ch[c] ?? ch[0])[skip + i] * 32767)))
      await out.write(new Uint8Array(pcm.buffer), bytes); bytes += pcm.byteLength
      done += n; skip = 0; onProgress(done / frames)
    }
    await out.write(wavHeader(frames, 2), 0); await out.close()
    return { id, kind: 'audio', name: `${a.name} (sem ruído)`, size: bytes, storage: 'app', path, mime: 'audio/wav', dur: frames / SR, w: 0, h: 0, fps: 0, hasAudio: true, generated: true, denoiseOf: { id: a.id, in: from } }
  } catch (e) { await out.abort().catch(() => {}); throw e } finally { src.close(); eng.close() }
}
