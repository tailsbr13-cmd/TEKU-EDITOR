/** Arquivos derivados: vídeo invertido e quadro congelado. O original nunca é alterado. */
import { AudioSample, AudioSampleSource, CanvasSink, CanvasSource, Mp4OutputFormat, Output, StreamTarget, WavOutputFormat, WebMOutputFormat, canEncodeAudio } from 'mediabunny'
import type { Asset } from '../core/types'
import { uid } from '../core/factory'
import { assetUrl, openInput, probe } from '../media/assets'
import { mediaWriter, saveMedia } from '../media/platform'
import { ensureAudioEncoders, pickAccel } from './exporter'
import { PcmStream } from './audio'
import { SR } from './dsp'

export async function reverseMedia(a: Asset, from: number, to: number, onProgress: (k: number) => void, signal: AbortSignal): Promise<Asset> {
  await ensureAudioEncoders()
  const len = to - from, video = a.kind === 'video', fps = a.fps || 30
  const w = Math.floor(a.w / 2) * 2, h = Math.floor(a.h / 2) * 2, bitrate = Math.round(w * h * Math.min(60, fps) * 0.25)
  const avc = video ? await pickAccel('avc', w, h, fps, bitrate) : null
  const ext = !video ? 'wav' : avc ? 'mp4' : 'webm'
  const out: Asset = { ...a, id: uid(), name: `${a.name} (invertido)`, storage: 'app', dur: len, generated: true, mime: video ? `video/${ext}` : 'audio/wav' }
  out.path = `${out.id}.${ext}`
  const file = await mediaWriter(out.path), input = await openInput(a)
  const output = new Output({ format: !video ? new WavOutputFormat() : avc ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target: new StreamTarget(new WritableStream({ write: c => file.write(c.data, c.position) }), { chunked: true }) })
  try {
    let vs: CanvasSource | undefined, as: AudioSampleSource | undefined
    const canvas = new OffscreenCanvas(w || 2, h || 2), g = canvas.getContext('2d', { alpha: false })!
    if (video) { vs = new CanvasSource(canvas, avc ? { codec: 'avc', bitrate, keyFrameInterval: 0.5, hardwareAcceleration: avc } : { codec: 'vp8', bitrate, keyFrameInterval: 0.5 }); output.addVideoTrack(vs) }
    if (a.hasAudio) {
      const codec = !video ? 'pcm-s16' as const : avc && await canEncodeAudio('aac') ? 'aac' as const : 'opus' as const
      as = new AudioSampleSource({ codec, ...(codec === 'pcm-s16' ? {} : { bitrate: 192000 }) }); output.addAudioTrack(as)
    }
    await output.start()
    let ap = 0; const total = Math.round(len * SR)
    const audioTo = async (end: number) => {
      while (as && ap < Math.min(end, total)) {
        const n = Math.min(2 * SR, total - ap), s = new PcmStream(a, to - (ap + n) / SR), [l, r] = await s.read(n); s.close()
        const data = new Float32Array(n * 2); for (let i = 0; i < n; i++) { data[i] = l[n - 1 - i]; data[n + i] = r[n - 1 - i] }
        const smp = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: SR, timestamp: ap / SR }); await as.add(smp); smp.close(); ap += n
        signal.throwIfAborted(); if (!video) onProgress(ap / total)
      }
    }
    if (vs) {
      const sink = new CanvasSink((await input.getPrimaryVideoTrack())!, { poolSize: 0, width: w, height: h, fit: 'fill' })
      // decodifica blocos do fim para o começo; o tamanho do bloco respeita a memória
      const block = Math.max(4, Math.min(45, Math.floor(180e6 / (w * h * 4)))) / fps
      for (let b = to; b > from + 1e-4;) {
        const s = Math.max(from, b - block), fr: { canvas: HTMLCanvasElement | OffscreenCanvas; ts: number; d: number }[] = []
        for await (const x of sink.canvases(s, b)) { const ts = Math.max(x.timestamp, s), e = Math.min(b, x.timestamp + x.duration); if (e - ts > 1e-4) fr.push({ canvas: x.canvas, ts, d: e - ts }); signal.throwIfAborted() }
        for (const x of fr.reverse()) { g.drawImage(x.canvas, 0, 0, w, h); await vs.add(Math.max(0, to - x.ts - x.d), x.d) }
        await audioTo((to - s) * SR); b = s; onProgress((to - s) / len)
      }
    }
    await audioTo(total); await output.finalize(); await file.close(); await probe(out)
    return out
  } catch (e) { await output.cancel().catch(() => {}); await file.abort().catch(() => {}); throw e } finally { input.dispose() }
}

export async function grabFrame(a: Asset, t: number): Promise<Asset> {
  const input = await openInput(a); let blob: Blob, w: number, h: number
  try {
    const v = await input.getPrimaryVideoTrack()
    const c = new OffscreenCanvas(a.w, a.h), g = c.getContext('2d')!; w = a.w; h = a.h
    if (v && await v.canDecode()) {
      const f = await new CanvasSink(v).getCanvas(Math.min(a.dur - 1e-3, Math.max(await v.getFirstTimestamp(), t)) + 1e-4)
      if (!f) throw new Error('Não foi possível ler o quadro.'); g.drawImage(f.canvas, 0, 0, w, h)
    } else {
      const el = document.createElement('video'); el.muted = true; el.src = await assetUrl(a)
      await new Promise((r, j) => { el.onloadeddata = () => { el.onseeked = r; el.currentTime = t + 0.0005 }; el.onerror = j }); g.drawImage(el, 0, 0, w, h)
    }
    blob = await c.convertToBlob({ type: 'image/png' })
  } finally { input.dispose() }
  const id = uid(), path = `${id}.png`; await saveMedia(path, blob)
  return { id, kind: 'image', name: 'Quadro congelado.png', size: blob.size, storage: 'app', path, mime: 'image/png', dur: 0, w, h, fps: 0, hasAudio: false, generated: true }
}
