import { CanvasSink } from 'mediabunny'
import type { Asset } from '../core/types'
import { uid } from '../core/factory'
import { looksLikePerson, MatteWriter, Steady } from '../engine/matte'
import { loadImage, openInput, videoTrack } from '../media/assets'
import { saveMedia } from '../media/platform'
import type { Kind } from './matte.worker'

interface Reply { m: Uint8Array; gpu: boolean; ms: number }
class Net {
  private w = new Worker(new URL('./matte.worker.ts', import.meta.url), { type: 'module' }); private n = 0; private wait = new Map<number, { res: (v: Reply) => void; rej: (e: Error) => void }>(); load = 0
  constructor() {
    this.w.onmessage = e => { const p = this.wait.get(e.data.id); this.wait.delete(e.data.id); this.load--; if (e.data.error) p?.rej(new Error(e.data.error)); else p?.res(e.data) }
    this.w.onerror = e => { this.wait.forEach(p => p.rej(new Error(e.message || 'Falha no recorte de fundo'))); this.wait.clear() }
  }
  ask(type: 'choose' | 'run', kind: Kind, f: Shot) { const id = ++this.n, px = type === 'run' ? f.px : f.px.slice(0); this.load++; return new Promise<Reply>((res, rej) => { this.wait.set(id, { res, rej }); this.w.postMessage({ id, type, kind, w: f.w, h: f.h, px }, [px]) }) }
  close() { this.w.terminate(); this.wait.forEach(p => p.rej(new DOMException('', 'AbortError'))); this.wait.clear() }
}
interface Shot { px: ArrayBuffer; w: number; h: number; t: number }
/** Tamanho de análise: a pessoa mantém a proporção do vídeo; o modelo de objetos trabalha sempre em 320×320. */
function sizeFor(kind: Kind, a: Asset, best: boolean): [number, number] {
  if (kind === 'objeto') return [320, 320]
  const k = (best ? 512 : 352) / Math.sqrt(a.w * a.h), r = (x: number) => Math.max(128, Math.round(x * k / 32) * 32); return [r(a.w), r(a.h)]
}
/** Compara amostras espalhadas dos dois quadros. */
function moved(a: Uint8Array, b: Uint8Array) { const st = Math.max(4, Math.round(a.length / 24000) * 4); let n = 0, k = 0; for (let i = 0; i < a.length; i += st) { k++; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 36) n++ } return n > k * 0.003 }
export interface MatteOpts { kind: Kind | 'auto'; best: boolean }
export async function removeBackground(a: Asset, from: number, to: number, o: MatteOpts, on: (step: string, k: number) => void, signal: AbortSignal): Promise<Asset> {
  const input = a.kind === 'video' ? await openInput(a) : null, nets = [new Net()], off = () => nets.forEach(n => n.close()); signal.addEventListener('abort', off)
  try {
    const v = input && await videoTrack(input); if (input && (!v || !(await v.canDecode()))) throw new Error('Este aparelho não consegue ler os quadros deste vídeo.')
    const still = a.kind === 'image' ? await loadImage(a) : null
    const read = (c: CanvasImageSource, w: number, h: number, t: number): Shot => { const q = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; q.imageSmoothingQuality = 'high'; q.drawImage(c, 0, 0, w, h); return { px: q.getImageData(0, 0, w, h).data.buffer as ArrayBuffer, w, h, t } }
    const shot = async (t: number, w: number, h: number) => { if (still) return read(still, w, h, 0); const f = await new CanvasSink(v!, { width: w, height: h, fit: 'fill' }).getCanvas(Math.max(await v!.getFirstTimestamp(), t) + 1e-4); if (!f) throw new Error('Não foi possível ler o vídeo.'); return read(f.canvas, w, h, f.timestamp) }
    on('Preparando o recorte', 0)
    let kind: Kind = o.kind === 'auto' ? 'pessoa' : o.kind
    if (o.kind === 'auto') {
      let yes = 0; const ts = still ? [0] : [0.15, 0.5, 0.85].map(k => from + (to - from) * k), [pw, ph] = sizeFor('pessoa', a, false)
      for (const t of ts) { signal.throwIfAborted(); const A = await nets[0].ask('run', 'pessoa', await shot(t, pw, ph)), B = await nets[0].ask('run', 'objeto', await shot(t, 320, 320)), r = looksLikePerson(A.m, pw, ph, B.m, 320, 320); if (r.iou > 0.6 && r.soft < 0.3 && r.area > 0.01) yes++ }
      kind = yes * 2 > ts.length ? 'pessoa' : 'objeto'; nets.splice(0).forEach(n => n.close()); nets.push(new Net())
    }
    signal.throwIfAborted()
    const [w, h] = sizeFor(kind, a, o.best || !!still), first = await shot(from, w, h), { gpu } = await nets[0].ask('choose', kind, first)
    if (!still && !gpu) { const hc = navigator.hardwareConcurrency || 2, gb = (navigator as { deviceMemory?: number }).deviceMemory ?? 8; while (nets.length < Math.max(1, Math.min(4, Math.floor(hc / 2), gb < 4 ? 1 : gb < 6 ? 2 : 4))) nets.push(new Net()) }
    // vídeos de 50/60 quadros são analisados um quadro sim, um não; no modo rápido, 15 por segundo (10 para objetos, cujo modelo é mais pesado)
    const fps = a.fps || 30, every = still ? 1 : Math.max(1, Math.round(fps / (o.best ? 30 : kind === 'pessoa' ? 15 : 10))), out = new MatteWriter(w, h, every, fps), steady = new Steady((t, m) => out.add(t, m))
    if (still) await steady.push(0, (await nets[0].ask('run', kind, first)).m)
    else {
      const t0 = performance.now(), queue: { t: number; r: Promise<Reply> }[] = []; let i = 0, ref: Uint8Array | null = null, held: Promise<Reply> | null = null
      const pop = async () => { const q = queue.shift()!, { m } = await q.r; signal.throwIfAborted(); await steady.push(q.t, m); const k = Math.min(1, (q.t - from) / Math.max(0.01, to - from)), left = k > 0.03 ? (performance.now() - t0) / k * (1 - k) / 1000 : 0; on(`Recortando ${kind === 'pessoa' ? 'a pessoa' : 'o objeto'}${left > 2 ? ` · faltam ${left > 90 ? Math.ceil(left / 60) + ' min' : Math.ceil(left) + ' s'}` : ''}`, k) }
      for await (const f of new CanvasSink(v!, { width: w, height: h, fit: 'fill', poolSize: 2 }).canvases(from, to)) {
        if (i++ % every) continue; signal.throwIfAborted()
        const s = read(f.canvas, w, h, f.timestamp), px = new Uint8Array(s.px)
        // imagem parada: a máscara do quadro anterior continua valendo
        if (!ref || !held || moved(ref, px)) { ref = px.slice(); held = nets.reduce((x, y) => y.load < x.load ? y : x).ask('run', kind, s); held.catch(() => {}) }
        queue.push({ t: f.timestamp, r: held })
        if (queue.length > nets.length) await pop()
      }
      while (queue.length) await pop()
    }
    await steady.end(); still?.close(); const blob = await out.done(), id = uid(), path = `${id}.mascara`; await saveMedia(path, blob)
    return { id, kind: 'image', name: `${a.name} (recorte)`, size: blob.size, storage: 'app', path, mime: 'application/x-teku-mask', dur: 0, w, h, fps: 0, hasAudio: false, generated: true, matteOf: { id: a.id, in: from, out: to, kind } }
  } catch (e) { signal.throwIfAborted(); throw e } finally { signal.removeEventListener('abort', off); off(); input?.dispose() }
}
