import { ALL_FORMATS, AudioSampleSink, BlobSource, CanvasSink, EncodedPacketSink, Input, UrlSource, type InputVideoTrack } from 'mediabunny'
import type { Asset, Project } from '../core/types'
import { uid } from '../core/factory'
import { deleteMedia, desktop, desktopUrl, onDesktop, listMedia, mediaUrl, openMedia, saveMedia, unsaved, type Ready } from './platform'
import { all, del, get, put, templates } from './db'

export async function assetUrl(a: Asset) { return mediaUrl(a.storage, a.path!) }
export async function openInput(a: Asset): Promise<Input> {
  const source = onDesktop ? new UrlSource(desktopUrl(a.storage, a.path!)) : new BlobSource(await openMedia(a.path!))
  return new Input({ source, formats: ALL_FORMATS })
}
/**
 * Trilha de vídeo com a cor igual à da prévia. Quando a marcação de cor do arquivo falta ou está incompleta, o player
 * do sistema a ignora e decide pelo tamanho: menos de 720 linhas é SD (BT.601), o resto é HD (BT.709). O decodificador
 * da exportação completava de outro jeito, e o mesmo verde saía diferente no arquivo.
 */
export async function videoTrack(input: Input) {
  const v = await input.getPrimaryVideoTrack(); if (!v) return v
  const get = v.getDecoderConfig.bind(v); let c: Awaited<ReturnType<typeof get>> | undefined
  v.getDecoderConfig = async () => {
    if (c === undefined) { c = await get(); const k = c?.colorSpace; if (c && !(k?.matrix && k.primaries && k.transfer)) { const n = (c.codedHeight ?? 720) < 720 ? 'smpte170m' : 'bt709'; c = { ...c, colorSpace: { primaries: n, transfer: n, matrix: n, fullRange: k?.fullRange ?? false } } } }
    return c
  }
  return v
}
export async function assetBlob(a: Asset): Promise<Blob> {
  return onDesktop ? (await fetch(desktopUrl(a.storage, a.path!))).blob() : openMedia(a.path!)
}
export async function assetExists(a: Asset) {
  try { return a.storage === 'path' ? !!(await desktop?.stat(a.path!)) : desktop ? (await fetch(desktopUrl('app', a.path!), { method: 'HEAD' })).ok : !!(await openMedia(a.path!)) } catch { return false }
}

export class UnsupportedMedia extends Error {}
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpe?g|ts|mts|m2ts|3gp|ogv)$/i
const AUDIO = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|wma|aiff?)$/i
const IMAGE = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i
export const kindOf = (name: string, mime: string): Asset['kind'] | null =>
  IMAGE.test(name) || mime.startsWith('image/') ? 'image' : AUDIO.test(name) || mime.startsWith('audio/') ? 'audio' : VIDEO.test(name) || mime.startsWith('video/') ? 'video' : null
export const ACCEPT = { video: 'video/*,image/*,.mkv,.avi,.mov,.ts,.flv,.wmv', audio: 'audio/*,video/*,.m4a,.flac,.opus', any: 'video/*,image/*,audio/*,.mkv' }

export async function importFile(f: File, onProgress?: (k: number, step: string) => void, signal?: AbortSignal): Promise<Asset> {
  const kind = kindOf(f.name, f.type)
  if (!kind) throw new UnsupportedMedia(`"${f.name}" não é um vídeo, imagem ou áudio reconhecido.`)
  const id = uid()
  const a: Asset = { id, kind, name: f.name, size: f.size, storage: 'app', mime: f.type, dur: 0, w: 0, h: 0, fps: 0, hasAudio: false }
  const real = desktop?.pathFor(f)
  if (real) { a.storage = 'path'; a.path = real }
  else {
    const est = await navigator.storage?.estimate?.().catch(() => null)
    if (est?.quota && est.quota - (est.usage ?? 0) < f.size * 1.02) throw new Error(`Espaço insuficiente para importar "${f.name}". Libere armazenamento e tente de novo.`)
    a.path = `${id}.${(f.name.split('.').pop() || 'bin').toLowerCase()}`
    try { await saveMedia(a.path, f, k => onProgress?.(k, 'Copiando')) } catch (e) { throw (e as Error).name === 'QuotaExceededError' ? new Error(`Espaço insuficiente para importar "${f.name}". Libere armazenamento e tente de novo.`) : e }
  }
  signal?.throwIfAborted()
  try { await probe(a) }
  catch (e) {
    // formatos antigos (AVI, WMV, FLV…): no computador são convertidos para uma cópia MP4
    if (desktop && kind !== 'image') {
      const out = `${id}.mp4`
      const off = desktop.onTranscode(s => onProgress?.(0, `Convertendo ${Math.floor(s)} s`))
      signal?.addEventListener('abort', () => void desktop!.cancelTranscode())
      const r = await desktop.transcode(a.path!, out); off()
      signal?.throwIfAborted()
      if (r.ok) { if (a.storage === 'app') await deleteMedia(a.path!); a.storage = 'app'; a.path = out; a.mime = 'video/mp4'; await probe(a); return a }
    }
    if (a.storage === 'app') await deleteMedia(a.path!)
    throw e instanceof UnsupportedMedia ? e : new UnsupportedMedia(`Este aparelho não consegue abrir "${f.name}".`)
  }
  return a
}

export async function probe(a: Asset) {
  if (a.kind === 'image') {
    const bmp = await loadImage(a); a.w = bmp.width; a.h = bmp.height; bmp.close(); return
  }
  const input = await openInput(a)
  try {
    const v = await input.getPrimaryVideoTrack(), s = await input.getPrimaryAudioTrack()
    if (!v && !s) throw new UnsupportedMedia(`"${a.name}" não tem vídeo nem áudio.`)
    if (!v) a.kind = 'audio'
    a.hasAudio = !!s && await s.canDecode()
    if (v && a.kind === 'video') {
      if (!(await v.canDecode()) && !(await nativePlays(a))) throw new UnsupportedMedia(`O formato de vídeo de "${a.name}" não é suportado neste aparelho.`)
      a.w = await v.getDisplayWidth(); a.h = await v.getDisplayHeight()
      a.dur = await v.computeDuration(); await intact(a, v)
      a.fps = Math.round((await v.computePacketStats(120)).averagePacketRate * 100) / 100
    } else {
      if (!a.hasAudio) throw new UnsupportedMedia(`O áudio de "${a.name}" não é suportado neste aparelho.`)
      a.kind = 'audio'; a.dur = await s!.computeDuration()
    }
    if (!(a.dur > 0.02)) throw new UnsupportedMedia(`"${a.name}" está vazio ou corrompido.`)
  } finally { input.dispose() }
}
/** Cópia interrompida: o arquivo promete mais vídeo do que tem. Acha até onde dá para ler e usa só essa parte. */
async function intact(a: Asset, v: InputVideoTrack) {
  const sink = new EncodedPacketSink(v), reads = async (t: number) => { try { const p = await sink.getPacket(t); return !!p && p.data.byteLength > 0 } catch { return false } }
  const said = await v.getDurationFromMetadata().catch(() => null) ?? a.dur; if (said > a.dur + 0.5 && said > a.dur * 1.03) a.cut = true
  if (a.dur < 0.2 || await reads(a.dur)) return
  let lo = 0, hi = a.dur; if (!(await reads(0))) throw new UnsupportedMedia(`"${a.name}" está incompleto ou corrompido.`)
  while (hi - lo > 0.05) { const m = (lo + hi) / 2; if (await reads(m)) lo = m; else hi = m }
  a.dur = Math.max(0.1, lo); a.cut = true
}
async function nativePlays(a: Asset) {
  const v = document.createElement('video'); v.preload = 'metadata'; v.src = await assetUrl(a)
  return new Promise<boolean>(r => { v.onloadedmetadata = () => r(v.videoWidth > 0); v.onerror = () => r(false); setTimeout(() => r(false), 5000) })
}
export async function loadImage(a: Asset): Promise<ImageBitmap> {
  const blob = await assetBlob(a)
  try {
    const b = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    const m = 4096 / Math.max(b.width, b.height)
    if (m >= 1) return b
    const s = await createImageBitmap(b, { resizeWidth: Math.round(b.width * m), resizeHeight: Math.round(b.height * m), resizeQuality: 'high' }); b.close(); return s
  } catch {
    const img = new Image(); img.src = await assetUrl(a); await img.decode()
    const c = new OffscreenCanvas(img.naturalWidth || 1024, img.naturalHeight || 1024); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.transferToImageBitmap()
  }
}

/* ---------- miniaturas e forma de onda ---------- */
export interface Derived { strip?: Blob; n: number; tw: number; th: number; peaks?: Uint8Array; pps: number }
export interface Visuals { img?: ImageBitmap; n: number; tw: number; th: number; peaks?: Uint8Array; pps: number }
const visuals = new Map<string, Visuals>()
const pending = new Map<string, Promise<void>>()
export const getVisuals = (id: string) => visuals.get(id)
const listeners = new Set<() => void>()
export const onVisuals = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** A interface informa quando a prévia está tocando; miniaturas e ondas então cedem a vez. */
export const background = { busy: () => false }
let lastPause = 0
async function breathe() {
  if (background.busy()) await new Promise(r => setTimeout(r, 120))
  else if (performance.now() - lastPause > 12) await new Promise(r => setTimeout(r))
  else return
  lastPause = performance.now()
}
let queue: Promise<unknown> = Promise.resolve()

export function ensureVisuals(a: Asset) {
  if (visuals.has(a.id) || pending.has(a.id)) return
  const job = async () => {
    let d = await get<Derived>('derived', a.id)
    if (!d) {
      const partial = (x: Visuals) => { visuals.set(a.id, x); listeners.forEach(f => f()) }
      d = await buildDerived(a, partial); await put('derived', a.id, d)
    }
    visuals.set(a.id, { ...d, img: d.strip && await createImageBitmap(d.strip) })
    listeners.forEach(f => f())
  }
  const p = (queue = queue.then(job, job).catch(e => console.warn('miniaturas', a.name, e)))
  pending.set(a.id, p as Promise<void>)
  void p.finally(() => pending.delete(a.id))
}
async function buildDerived(a: Asset, partial: (v: Visuals) => void): Promise<Derived> {
  const th = 72
  const d: Derived = { n: 0, tw: 0, th, pps: 50 }
  if (a.kind === 'image') {
    const b = await loadImage(a); d.tw = Math.max(8, Math.round(th * b.width / b.height)); d.n = 1
    const c = new OffscreenCanvas(d.tw, th); c.getContext('2d')!.drawImage(b, 0, 0, d.tw, th); b.close()
    d.strip = await c.convertToBlob({ type: 'image/webp', quality: 0.8 }); return d
  }
  const input = await openInput(a)
  try {
    const v = a.kind === 'video' ? await videoTrack(input) : null
    if (v && await v.canDecode()) {
      d.tw = Math.min(192, Math.max(8, Math.round(th * a.w / a.h)))
      d.n = Math.min(Math.floor(8000 / d.tw), 90, Math.max(1, Math.ceil(a.dur)))
      const c = new OffscreenCanvas(d.tw * d.n, th), g = c.getContext('2d')!
      const sink = new CanvasSink(v, { width: d.tw, height: th, fit: 'fill', poolSize: 2 })
      const t0 = await v.getFirstTimestamp()
      const ts = Array.from({ length: d.n }, (_, i) => t0 + (i + 0.5) * a.dur / d.n)
      let i = 0
      for await (const f of sink.canvasesAtTimestamps(ts)) { if (f) g.drawImage(f.canvas, i * d.tw, 0); i++; await breathe() }
      d.strip = await c.convertToBlob({ type: 'image/webp', quality: 0.75 })
      partial({ ...d, img: await createImageBitmap(d.strip) })
    }
    const s = a.hasAudio ? await input.getPrimaryAudioTrack() : null
    if (s) {
      const peaks = new Uint8Array(Math.ceil(a.dur * d.pps) + 1)
      let buf = new Float32Array(0), n = 0
      for await (const x of new AudioSampleSink(s).samples()) {
        if (buf.length < x.numberOfFrames) buf = new Float32Array(x.numberOfFrames)
        x.copyTo(buf, { planeIndex: 0, format: 'f32-planar' })
        for (let i = 0; i < x.numberOfFrames; i += 4) {
          const k = Math.floor((x.timestamp + i / x.sampleRate) * d.pps), p = Math.min(255, Math.abs(buf[i]) * 255)
          if (k >= 0 && k < peaks.length && p > peaks[k]) peaks[k] = p
        }
        x.close(); if (++n % 24 === 0) await breathe()
      }
      d.peaks = peaks
    }
  } finally { input.dispose() }
  return d
}

/** Apaga cópias internas que nenhum projeto (ou versão de recuperação) usa mais. */
export async function collectGarbage() {
  // a lista vem antes: o que for importado durante a limpeza nem entra nela
  const files = await listMedia()
  const used = new Set<string>(), ids = new Set<string>()
  const add = (p: Project) => p.assets.forEach(a => { ids.add(a.id); if (a.storage === 'app') used.add(a.path!) })
  ;(await all<Project>('projects')).forEach(add)
  ;(await all<{ project: Project }[]>('history')).flat().forEach(v => add(v.project))
  ;(await templates()).forEach(t => add(t.project))
  const wait = await get<Ready>('kv', 'pendente'); if (wait) used.add(wait.tmp)
  for (const f of files) if (!used.has(f) && !unsaved.has(f)) { await deleteMedia(f); await del('derived', f.split('.')[0]) }
}
