import {
  AudioSample, AudioSampleSource, canEncodeAudio, canEncodeVideo, MovOutputFormat, Mp3OutputFormat, Mp4OutputFormat, Output, StreamTarget,
  VideoSample, VideoSampleSource, WavOutputFormat, WebMOutputFormat, type AudioCodec, type OutputFormat, type StreamTargetChunk, type VideoCodec,
} from 'mediabunny'
import type { Project } from '../core/types'
import { hasAudio, isTimed, isVisual, projectDur } from '../core/timeline'
import { Mixer } from './audio'
import { Compositor } from './compositor'
import { ExportProvider } from './providers'
import { SR } from './dsp'
import { guardFlush, Stall, within, type Tap } from './guard'

export interface FormatDef { id: string; name: string; ext: string; mime: string; video?: VideoCodec; audio: AudioCodec[]; make: () => OutputFormat; eff: number }
export const FORMATS: FormatDef[] = [
  { id: 'mp4', name: 'MP4 (H.264)', ext: 'mp4', mime: 'video/mp4', video: 'avc', audio: ['aac', 'opus'], make: () => new Mp4OutputFormat({ fastStart: false }), eff: 1 },
  { id: 'hevc', name: 'MP4 (H.265)', ext: 'mp4', mime: 'video/mp4', video: 'hevc', audio: ['aac', 'opus'], make: () => new Mp4OutputFormat({ fastStart: false }), eff: 0.65 },
  { id: 'av1', name: 'MP4 (AV1)', ext: 'mp4', mime: 'video/mp4', video: 'av1', audio: ['aac', 'opus'], make: () => new Mp4OutputFormat({ fastStart: false }), eff: 0.55 },
  { id: 'mov', name: 'MOV (H.264)', ext: 'mov', mime: 'video/quicktime', video: 'avc', audio: ['aac'], make: () => new MovOutputFormat({ fastStart: false }), eff: 1 },
  { id: 'webm', name: 'WebM (VP9)', ext: 'webm', mime: 'video/webm', video: 'vp9', audio: ['opus'], make: () => new WebMOutputFormat(), eff: 0.7 },
  { id: 'm4a', name: 'Só áudio M4A', ext: 'm4a', mime: 'audio/mp4', audio: ['aac'], make: () => new Mp4OutputFormat({ fastStart: false }), eff: 1 },
  { id: 'mp3', name: 'Só áudio MP3', ext: 'mp3', mime: 'audio/mpeg', audio: ['mp3'], make: () => new Mp3OutputFormat(), eff: 1 },
  { id: 'wav', name: 'Só áudio WAV', ext: 'wav', mime: 'audio/wav', audio: ['pcm-s16'], make: () => new WavOutputFormat(), eff: 1 },
]
export const RESOLUTIONS = [['480p', 480], ['720p', 720], ['1080p', 1080], ['2K', 1440], ['4K', 2160]] as const
export const QUALITIES = [['low', 'Leve', 0.05], ['mid', 'Boa', 0.09], ['high', 'Alta', 0.15], ['max', 'Máxima', 0.25]] as const
export interface ExportSettings { format: string; res: number; fps: number; bitrate: number; captions: boolean; abr?: number; /** só este trecho da linha do tempo, em segundos */ range?: [number, number] }

export function exportSize(p: Project, res: number): [number, number] {
  const k = res / Math.min(p.w, p.h), ev = (x: number) => Math.max(2, Math.round(x * k / 2) * 2)
  return [ev(p.w), ev(p.h)]
}
export function suggestBitrate(p: Project, res: number, fps: number, quality: string, format: string) {
  const [w, h] = exportSize(p, res), q = QUALITIES.find(x => x[0] === quality)![2]
  return Math.max(500_000, Math.round(w * h * Math.pow(fps / 30, 0.75) * 30 * q * (FORMATS.find(f => f.id === format)?.eff ?? 1) / 1e5) * 1e5)
}
let encodersReady: Promise<void> | null = null
/** Onde o sistema não oferece AAC/MP3, usa codificadores embutidos. */
export const ensureAudioEncoders = () => (encodersReady ??= (async () => {
  if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR, bitrate: 192000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder()
  if (!(await canEncodeAudio('mp3'))) (await import('@mediabunny/mp3-encoder')).registerMp3Encoder()
})())
type Accel = 'prefer-hardware' | 'prefer-software' | 'no-preference'
export async function pickAccel(codec: VideoCodec, w: number, h: number, fps: number, bitrate: number): Promise<Accel | null> {
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const)
    if (await canEncodeVideo(codec, { width: w, height: h, frameRate: fps, bitrate, hardwareAcceleration }).catch(() => false)) return hardwareAcceleration
  return null
}
export const canExport = async (p: Project, s: ExportSettings) => {
  const f = FORMATS.find(x => x.id === s.format)!; if (!f.video) return true
  const [w, h] = exportSize(p, s.res); return !!(await pickAccel(f.video, w, h, s.fps, s.bitrate))
}
export interface ExportStats { frames: number; seconds: number; hw: boolean; w: number; h: number; audio: string | null; /** travou na primeira vez e foi refeito */ again?: boolean }
type OnProgress = (k: number, fps: number, step?: string) => void

/** Exporta. Se uma peça do aparelho parar de responder, refaz uma vez pelo caminho mais compatível, em um arquivo novo. */
export async function exportProject(src: Project, s: ExportSettings, open: () => WritableStream<StreamTargetChunk> | Promise<WritableStream<StreamTargetChunk>>, onProgress: OnProgress, signal: AbortSignal): Promise<ExportStats> {
  try { return await attempt(src, s, await open(), onProgress, signal, false) }
  catch (e) {
    if (!(e instanceof Stall) || signal.aborted) throw e
    console.warn('exportação refeita', e.where); onProgress(0, 0, 'O aparelho parou de responder. Refazendo de outro jeito')
    return { ...await attempt(src, s, await open(), onProgress, signal, true), again: true }
  }
}
async function attempt(src: Project, s: ExportSettings, writable: WritableStream<StreamTargetChunk>, onProgress: OnProgress, signal: AbortSignal, safe: boolean): Promise<ExportStats> {
  const p: Project = s.captions ? src : { ...src, clips: src.clips.filter(c => !c.caption) }
  const f = FORMATS.find(x => x.id === s.format)!, full = projectDur(p), from = Math.min(full, Math.max(0, s.range?.[0] ?? 0)), dur = Math.min(full, s.range?.[1] ?? full) - from
  if (full > 0 && dur <= 0.01) throw new Error('O trecho escolhido está vazio.')
  if (dur <= 0) throw new Error('A linha do tempo está vazia.')
  await ensureAudioEncoders()
  const [W, H] = exportSize(p, s.res), began = performance.now()
  const output = new Output({ format: f.make(), target: new StreamTarget(writable, { chunked: true, chunkSize: 4 << 20 }) })
  const total = Math.max(1, Math.round(dur * s.fps))
  // na segunda tentativa aceita-se perder até meio segundo de quadros finais, em vez de perder o vídeo inteiro
  const vt: Tap = { count: 0, end: 0, complete: () => vt.count >= total - (safe ? Math.round(s.fps / 2) : 0) }, at: Tap = { count: 0, end: 0, complete: () => at.end >= dur - 0.05 }
  const undo = [guardFlush(globalThis.VideoEncoder, () => vt), guardFlush(globalThis.AudioEncoder, () => at)]
  let comp: Compositor | undefined, vs: VideoSampleSource | undefined, prov: ExportProvider | undefined, hw = false
  const mixer = new Mixer(); let audioErr: unknown
  mixer.onError = (c, e) => { audioErr ??= Object.assign(new Error(`Não foi possível ler o som de "${c.name}". Confira se o arquivo ainda existe.`), { cause: e }) }
  try {
    if (f.video) {
      const soft = safe && await canEncodeVideo(f.video, { width: W, height: H, frameRate: s.fps, bitrate: s.bitrate, hardwareAcceleration: 'prefer-software' }).catch(() => false)
      const accel: Accel | null = soft ? 'prefer-software' : await pickAccel(f.video, W, H, s.fps, s.bitrate)
      if (!accel) throw new Error(`Este aparelho não consegue codificar ${f.name} em ${W}×${H}. Tente outra resolução ou formato.`)
      hw = accel === 'prefer-hardware'
      const canvas = new OffscreenCanvas(W, H)
      comp = new Compositor(canvas, true)
      vs = new VideoSampleSource({ codec: f.video, bitrate: s.bitrate, keyFrameInterval: 2, hardwareAcceleration: accel, latencyMode: 'quality', onEncodedPacket: () => { vt.count++ } })
      output.addVideoTrack(vs, { frameRate: s.fps })
      prov = new ExportProvider(p, Array.from({ length: total }, (_, i) => from + i / s.fps), W, H, safe)
      if (!p.clips.some(isVisual) ) throw new Error('Não há imagem na linha do tempo. Escolha um formato só de áudio.')
    }
    const sound = !f.video || p.clips.some(c => isTimed(c) && !c.muted && hasAudio(p, c) && !p.tracks.find(t => t.id === c.trackId)?.muted)
    const abr = (s.abr ?? 192) * 1000
    let as: AudioSampleSource | undefined, codec: AudioCodec | null = null
    if (sound) {
      for (const c of f.audio) if (await canEncodeAudio(c, { numberOfChannels: 2, sampleRate: SR, bitrate: abr }).catch(() => false)) { codec = c; break }
      if (!codec) throw new Error('Nenhum codificador de áudio compatível foi encontrado.')
      as = new AudioSampleSource({ codec, ...(codec.startsWith('pcm') ? {} : { bitrate: abr }), onEncodedPacket: k => { at.count++; at.end = Math.max(at.end, k.timestamp + k.duration) } }); output.addAudioTrack(as)
    }
    output.setMetadataTags({ title: p.name })
    await output.start()
    const samples = Math.round(dur * SR), first = Math.round(from * SR); let apos = 0
    const audioTo = async (end: number) => {
      while (as && apos < end) {
        const n = Math.min(24000, samples - apos); if (n <= 0) return
        const [l, r] = await mixer.render(p, first + apos, n)
        if (audioErr) throw audioErr
        const data = new Float32Array(n * 2); data.set(l); data.set(r, n)
        const smp = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: SR, timestamp: apos / SR })
        await within(as.add(smp), 40, 'som', signal); smp.close(); apos += n
        if (!vs) { signal.throwIfAborted(); onProgress(apos / samples, 0) }
      }
    }
    // até 2 quadros ficam em leitura enquanto o seguinte é desenhado: a placa de vídeo e o codificador trabalham juntos
    const line: { q: ReturnType<Compositor['pack']>; t: number }[] = []
    const send = async () => {
      const { q, t } = line.shift()!, { data, layout } = await comp!.unpack(q)
      const v = new VideoSample(data, { format: 'I420', codedWidth: q.w, codedHeight: q.h, layout, timestamp: t, duration: 1 / s.fps, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } })
      try { await within(vs!.add(v), 40, 'vídeo', signal) } finally { v.close() }
    }
    if (vs && comp && prov) for (let i = 0; i < total; i++) {
      signal.throwIfAborted()
      const t = i / s.fps
      await within(prov.prepare(from + t), 90, 'leitura', signal)
      if (comp.lost) throw new Error('A placa de vídeo interrompeu a renderização. Tente novamente com resolução menor.')
      comp.render(p, from + t, prov)
      line.push({ q: comp.pack(), t }); if (line.length > 2 || i === total - 1) await send()
      await audioTo(Math.min(samples, Math.round((t + 0.5) * SR)))
      if (i % 5 === 0) { onProgress((i + 1) / total, (i + 1) / ((performance.now() - began) / 1000)); if (i % 30 === 0) await new Promise(r => setTimeout(r)) }
    }
    while (line.length) await send()
    await audioTo(samples)
    signal.throwIfAborted()
    onProgress(1, 0, 'Finalizando')
    await within(output.finalize(), 120, 'ao finalizar', signal); onProgress(1, 0, 'Finalizando')
    return { frames: f.video ? total : 0, seconds: (performance.now() - began) / 1000, hw, w: W, h: H, audio: codec }
  } catch (e) { await within(output.cancel(), 3, 'ao cancelar').catch(() => {}); throw e } finally { undo.forEach(f => f()); prov?.dispose(); comp?.dispose(); mixer.reset() }
}
