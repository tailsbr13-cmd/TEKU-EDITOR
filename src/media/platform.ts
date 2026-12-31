/** Diferenças entre Windows (Electron), Android (Capacitor) e navegador ficam todas aqui. */
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { StreamTargetChunk } from 'mediabunny'

export interface DesktopBridge {
  pathFor(f: File): string
  stat(path: string): Promise<{ size: number } | null>
  relink(name: string): Promise<{ path: string; size: number } | null>
  mediaOpen(name: string): Promise<number>
  exportOpen(name: string, ext: string): Promise<{ id: number; path: string } | null>
  exportBeside(path: string, ext: string): Promise<number | null>
  write(id: number, data: Uint8Array, pos: number): Promise<void>
  close(id: number, keep: boolean): Promise<void>
  mediaDelete(name: string): Promise<void>
  mediaList(): Promise<string[]>
  reveal(path: string): Promise<void>
  transcode(path: string, outName: string): Promise<{ ok: boolean; error?: string }>
  onTranscode(cb: (sec: number) => void): () => void
  cancelTranscode(): Promise<void>
  busy(on: boolean): Promise<void>
  reset(id: number): Promise<void>
}
interface NativePlugin {
  saveBegin(o: { name: string; mime: string }): Promise<{ id: string }>
  saveChunk(o: { id: string; data: string }): Promise<void>
  saveEnd(o: { id: string; ok: boolean }): Promise<{ uri: string; where: string }>
  share(o: { uri: string; mime: string }): Promise<void>
  busy(o: { on: boolean }): Promise<void>
  progress(o: { title: string; text: string; k: number }): Promise<void>
  notify(): Promise<{ ok: boolean }>
}
declare global { interface Window { tekuDesktop?: DesktopBridge } }

export const desktop = typeof window !== 'undefined' ? window.tekuDesktop : undefined
/** Vale também dentro de workers, onde a ponte do Electron não existe. */
export const onDesktop = typeof location !== 'undefined' && location.protocol === 'teku:'
export const isAndroid = Capacitor.getPlatform() === 'android'
export const isTouch = isAndroid || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)
const Native = registerPlugin<NativePlugin>('TekuNative')

/* ---------- arquivos do app (mídia importada no celular e arquivos gerados) ---------- */
async function mediaDir() {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle('media', { create: true })
}
export interface MediaWriter { write(chunk: Uint8Array | Blob, pos?: number): Promise<void>; close(): Promise<void>; abort(): Promise<void> }

/** Arquivos gravados que ainda não constam em nenhum projeto salvo. A limpeza automática não toca neles. */
export const unsaved = new Set<string>()
export async function mediaWriter(name: string): Promise<MediaWriter> {
  unsaved.add(name)
  if (desktop) {
    const id = await desktop.mediaOpen(name); let p = 0
    return {
      async write(c, pos) {
        const u = c instanceof Blob ? new Uint8Array(await c.arrayBuffer()) : c
        await desktop.write(id, u, pos ?? p); p = (pos ?? p) + u.byteLength
      },
      close: () => desktop.close(id, true), abort: () => desktop.close(id, false),
    }
  }
  const dir = await mediaDir()
  const h = await dir.getFileHandle(name, { create: true })
  const w = await h.createWritable(); let p = 0
  return {
    async write(c, pos) { const at = pos ?? p; await w.write({ type: 'write', position: at, data: c as Blob }); p = at + (c instanceof Blob ? c.size : c.byteLength) },
    close: () => w.close(),
    abort: async () => { await w.abort().catch(() => {}); await dir.removeEntry(name).catch(() => {}) },
  }
}
export async function saveMedia(name: string, blob: Blob, onProgress?: (k: number) => void) {
  const w = await mediaWriter(name)
  try {
    const step = 4 << 20
    for (let o = 0; o < blob.size; o += step) { await w.write(blob.slice(o, o + step), o); onProgress?.(Math.min(1, (o + step) / blob.size)) }
    await w.close()
  } catch (e) { await w.abort(); throw e }
}
export async function deleteMedia(name: string) {
  unsaved.delete(name)
  urls.delete(name)
  if (desktop) return desktop.mediaDelete(name)
  await (await mediaDir()).removeEntry(name).catch(() => {})
}
export async function listMedia(): Promise<string[]> {
  if (desktop) return desktop.mediaList()
  const out: string[] = []
  for await (const k of (await mediaDir() as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(k)
  return out
}
export async function openMedia(name: string): Promise<File> { return (await (await mediaDir()).getFileHandle(name)).getFile() }

const urls = new Map<string, string>()
export const desktopUrl = (kind: 'app' | 'path', ref: string) => `${location.origin}/__media/${kind}/${encodeURIComponent(ref)}`
export async function mediaUrl(kind: 'app' | 'path', ref: string): Promise<string> {
  if (desktop) return desktopUrl(kind, ref)
  let u = urls.get(ref)
  if (!u) { u = URL.createObjectURL(await openMedia(ref)); urls.set(ref, u) }
  return u
}

/* ---------- saída de exportação ---------- */
export interface SaveResult { where: string; open?: () => void; share?: () => void; label?: string }
/** Arquivo pronto dentro do aplicativo, à espera de ser copiado para a galeria ou para Downloads. */
export interface Ready { tmp: string; name: string; ext: string; mime: string }
/** `finish` pode ser chamado de novo se a cópia final falhar: o arquivo pronto continua guardado até dar certo. */
export interface ExportSink { writable: WritableStream<StreamTargetChunk>; /** joga fora o que foi gravado e recomeça no mesmo destino */ restart(): Promise<void>; ready?: Ready; finish(onCopy?: (k: number) => void): Promise<SaveResult>; abort(): Promise<void> }
export async function deliver(r: Ready, onCopy?: (k: number) => void): Promise<SaveResult> {
  const x = await saveBlob(await openMedia(r.tmp), `${r.name}.${r.ext}`, r.mime, onCopy)
  // no navegador o download ainda está lendo o arquivo; ele é apagado na próxima abertura do app
  if (isAndroid) await deleteMedia(r.tmp); else unsaved.delete(r.tmp)
  return x
}
const clean = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'video'

export async function openExport(name: string, ext: string, mime: string): Promise<ExportSink | null> {
  name = clean(name)
  if (desktop) {
    const f = await desktop.exportOpen(name, ext); if (!f) return null
    const out = () => new WritableStream<StreamTargetChunk>({ write: c => desktop!.write(f.id, c.data, c.position) })
    const sink: ExportSink = {
      writable: out(),
      async restart() { await desktop!.reset(f.id); sink.writable = out() },
      async finish() { await desktop!.close(f.id, true); return { where: f.path, open: () => desktop!.reveal(f.path), label: 'Mostrar na pasta' } },
      abort: () => desktop!.close(f.id, false),
    }
    return sink
  }
  const ready: Ready = { tmp: `export-${Date.now()}.${ext}`, name, ext, mime }; let w = await mediaWriter(ready.tmp), closed = false
  const out = () => { const to = w; return new WritableStream<StreamTargetChunk>({ write: c => to.write(c.data, c.position) }) }
  const sink: ExportSink = {
    writable: out(), ready,
    async restart() { await w.abort(); w = await mediaWriter(ready.tmp); sink.writable = out() },
    async finish(onCopy) { if (!closed) { await w.close(); closed = true } return deliver(ready, onCopy) },
    abort: () => w.abort(),
  }
  return sink
}
export async function saveBlob(blob: Blob, filename: string, mime: string, onProgress?: (k: number) => void): Promise<SaveResult> {
  const dot = filename.lastIndexOf('.')
  if (desktop) {
    const f = await desktop.exportOpen(clean(filename.slice(0, dot)), filename.slice(dot + 1))
    if (!f) throw new DOMException('Cancelado', 'AbortError')
    const step = 4 << 20
    for (let o = 0; o < blob.size; o += step) { await desktop.write(f.id, new Uint8Array(await blob.slice(o, o + step).arrayBuffer()), o); onProgress?.(o / blob.size) }
    await desktop.close(f.id, true)
    return { where: f.path, open: () => desktop!.reveal(f.path), label: 'Mostrar na pasta' }
  }
  if (isAndroid) {
    const { id } = await Native.saveBegin({ name: filename, mime })
    try {
      const step = 3 * (512 << 10)
      for (let o = 0; o < blob.size; o += step) {
        await Native.saveChunk({ id, data: await b64(blob.slice(o, o + step)) }); onProgress?.(Math.min(1, (o + step) / blob.size))
      }
      const { uri, where } = await Native.saveEnd({ id, ok: true })
      return { where, share: () => void Native.share({ uri, mime }) }
    } catch (e) { await Native.saveEnd({ id, ok: false }).catch(() => {}); throw e }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return { where: `Downloads/${filename}` }
}
/** Salva um arquivo ao lado de outro que acabou de ser exportado, com o mesmo nome e sem nova janela. */
export async function saveBeside(b: Blob, path: string, name: string, ext: string) {
  const id = desktop && path ? await desktop.exportBeside(path, ext) : null
  if (desktop && id) { try { await desktop.write(id, new Uint8Array(await b.arrayBuffer()), 0) } catch (e) { await desktop.close(id, false); throw e } await desktop.close(id, true); return }
  await saveBlob(b, `${clean(name)}.${ext}`, b.type)
}
const b64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res((r.result as string).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(b)
})

/** No Android 13 ou mais novo, pede para mostrar o andamento com o aplicativo em segundo plano. Depois de duas recusas o próprio Android não pergunta mais. Responde falso uma única vez, para a dica aparecer só uma vez. */
export async function askNotify() {
  if (!isAndroid) return true
  try { const { ok } = await Native.notify(); if (ok || localStorage.getItem('teku-aviso-dica')) return true; localStorage.setItem('teku-aviso-dica', '1'); return false } catch { return true }
}
let told = 0
/** Leva o andamento à notificação, no máximo uma vez por segundo. */
export function tellProgress(title: string, text: string, k: number) { if (!isAndroid || Date.now() - told < 1000) return; told = Date.now(); void Native.progress({ title, text, k }).catch(() => {}) }
let lock: WakeLockSentinel | null = null
/** Mantém o aparelho acordado durante tarefas longas. */
export async function setBusy(on: boolean) {
  try {
    if (desktop) await desktop.busy(on)
    else if (isAndroid) await Native.busy({ on })
    else if (on) lock = await navigator.wakeLock?.request('screen')
    else { await lock?.release(); lock = null }
  } catch { /* opcional */ }
}
