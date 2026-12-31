/** Exportação, foto do quadro e pacote .teku. */
import type { Asset, Project } from '../../core/types'
import { uid } from '../../core/factory'
import { assetBlob, assetExists } from '../../media/assets'
import { askNotify, deleteMedia, deliver, mediaWriter, openExport, openMedia, saveBeside, saveBlob, type ExportSink, type Ready } from '../../media/platform'
import { del, get, put } from '../../media/db'
import { toSrt } from '../../core/srt'
import { clock, flush, plain, player, runJob, st, toast } from '../store'
import { exportProject, FORMATS, type ExportSettings, type ExportStats } from '../../engine/exporter'
import { loadFonts } from '../fonts'
import { P } from './base'
import { libraryAssets, loadLuts } from './biblioteca'

/* ---------- saída ---------- */
export async function captureFrame() {
  if (!P().clips.length) return
  await player.settle(); const c = document.querySelector<HTMLCanvasElement>('#preview')!
  const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png')); if (!b) return
  try { const r = await saveBlob(b, `${P().name} ${clock.t.toFixed(2).replace('.', '_')}s.png`, 'image/png'); toast(`Quadro salvo em ${r.where}`, 'ok', r) } catch (e) { if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'erro') }
}
/** Leva o arquivo pronto ao destino. Se a cópia falhar, ele não se perde: dá para tentar de novo agora ou pela tela inicial. */
async function handOver(sink: ExportSink, what: string) {
  if (sink.ready) await put('kv', 'pendente', sink.ready)
  const r = await runJob(`Salvando ${what}`, on => sink.finish(k => on('Copiando', k)))
  if (r) { if (sink.ready) await del('kv', 'pendente'); return r }
  toast(`O arquivo está pronto e guardado no aplicativo. Para salvar depois, volte à tela inicial.`, 'erro')
}
/** Arquivo que ficou pronto e não chegou à galeria. */
export async function pendingExport() { const r = await get<Ready>('kv', 'pendente'); if (r && !(await openMedia(r.tmp).catch(() => null))) { await del('kv', 'pendente'); return } return r }
export async function savePending(r: Ready) { const x = await runJob('Salvando o arquivo pronto', on => deliver(r, k => on('Copiando', k))); if (!x) return false; await del('kv', 'pendente'); toast(`Salvo em ${x.where}`, 'ok', x); return true }
export async function dropPending(r: Ready) { await del('kv', 'pendente'); await deleteMedia(r.tmp) }

/** Mídias que o projeto usa de verdade e que não foram encontradas. */
async function lost(p: Project) {
  const hidden = new Set(p.tracks.filter(t => t.hidden && t.kind !== 'audio').map(t => t.id)), used = new Set(p.clips.flatMap(c => [!(hidden.has(c.trackId) && c.muted) && c.assetId, c.denoise?.on && c.denoise.assetId, c.matte?.on && c.matte.assetId, c.lut?.assetId]))
  const out: Asset[] = []; for (const a of p.assets) if (used.has(a.id) && !(await assetExists(a))) out.push(a); return out
}
export async function exportVideo(s: ExportSettings, srt: boolean): Promise<ExportStats | undefined> {
  const p = P(), f = FORMATS.find(x => x.id === s.format)!; player.pause(); await flush()
  const no = await lost(p); if (no.length) { st().set({ missing: no.map(a => a.id), sheet: null }); return void toast(`${no.length > 1 ? 'Faltam arquivos' : 'Falta um arquivo'} para exportar: ${no.slice(0, 3).map(a => `"${a.name}"`).join(', ')}${no.length > 3 ? ` e mais ${no.length - 3}` : ''}. Use Localizar ou exclua os clipes.`, 'erro') }
  if (!await askNotify()) toast('Para acompanhar a exportação fora do app, permita as notificações do TEKU EDITOR nas configurações do Android.')
  await loadFonts(p); await loadLuts(p); let sink: ExportSink | null = null
  const stats = await runJob('Exportando', async (on, signal) => {
    sink = await openExport(p.name, f.ext, f.mime); if (!sink) throw new DOMException('', 'AbortError')
    let first = true; const fresh = async () => { if (!first) await sink!.restart(); first = false; return sink!.writable }
    try {
      let t0 = performance.now()
      return await exportProject(p, s, fresh, (k, fps, step) => {
        if (step) { if (!k) t0 = performance.now(); return on(step, k) }
        const left = k > 0.02 ? (performance.now() - t0) / k * (1 - k) / 1000 : 0
        on(`${Math.round(k * 100)}%${fps ? ` · ${fps.toFixed(0)} quadros/s` : ''}${left > 1 ? ` · faltam ${left > 90 ? Math.ceil(left / 60) + ' min' : Math.ceil(left) + ' s'}` : ''}`, k)
      }, signal)
    } catch (e) { await sink.abort().catch(() => {}); throw e }
  })
  if (!stats || !sink) return
  const r = await handOver(sink, 'o vídeo'); if (r) toast(`Exportado em ${r.where}`, 'ok', r)
  if (srt) { const t = toSrt(p.clips, s.range); if (!t) toast('Não há legendas neste trecho.', 'erro'); else try { await saveBeside(new Blob([t], { type: 'application/x-subrip' }), r?.where ?? '', p.name, 'srt') } catch (e) { toast(`O vídeo foi salvo, mas o arquivo de legendas não: ${plain(e as Error)}`, 'erro') } }
  return stats
}
/** Pacote .teku: projeto e mídias em um único arquivo, para backup ou outro aparelho. */
export async function packProject(p: Project) {
  const { ZipWriter, BlobReader, TextReader, configure } = await import('@zip.js/zip.js'); configure({ useWebWorkers: false })
  let sink: ExportSink | null = null
  const done = await runJob('Exportando projeto', async (on, signal) => {
    sink = await openExport(p.name, 'teku', 'application/zip'); if (!sink) throw new DOMException('', 'AbortError')
    const w = sink.writable.getWriter(); let pos = 0
    try {
      const z = new ZipWriter(new WritableStream<Uint8Array>({ write: async d => { await w.write({ type: 'write', data: d as Uint8Array<ArrayBuffer>, position: pos }); pos += d.byteLength } }), { level: 0, signal })
      const used = new Set(p.clips.flatMap(c => [c.assetId, c.denoise?.assetId, c.matte?.assetId, c.reversed?.assetId]).concat(p.fonts.map(f => f.assetId), (p.luts ?? []).map(l => l.assetId), libraryAssets(p).map(a => a.id)))
      const assets = p.assets.filter(a => used.has(a.id)), out: Project = { ...p, assets: assets.map(a => ({ ...a, storage: 'app', path: `${a.id}.${(a.path!.split('.').pop() ?? 'bin').toLowerCase()}` })) }
      await z.add('projeto.json', new TextReader(JSON.stringify(out)))
      for (const [i, a] of assets.entries()) await z.add(`media/${out.assets[i].path}`, new BlobReader(await assetBlob(a)), { onprogress: async (n: number, m: number) => on(a.name, (i + n / m) / assets.length) })
      await z.close(); await w.close().catch(() => {}); return true
    } catch (e) { await sink.abort().catch(() => {}); throw e }
  })
  if (!done || !sink) return
  const r = await handOver(sink, 'o projeto'); if (r) toast(`Projeto salvo em ${r.where}`, 'ok', r)
}
export async function unpackProject(f: File): Promise<Project | undefined> {
  const { ZipReader, BlobReader, TextWriter, configure } = await import('@zip.js/zip.js'); configure({ useWebWorkers: false })
  return runJob('Abrindo projeto', async (on, signal) => {
    const z = new ZipReader(new BlobReader(f)), files = (await z.getEntries()).filter(e => !e.directory), made: string[] = []
    try {
      const pj = files.find(e => e.filename === 'projeto.json'); if (!pj || pj.directory) throw new Error('Este arquivo não é um projeto do TEKU EDITOR.')
      const p = JSON.parse(await pj.getData!(new TextWriter())) as Project
      if (p.version !== 1 || !Array.isArray(p.clips) || !Array.isArray(p.tracks) || !Array.isArray(p.assets)) throw new Error('Projeto incompatível ou corrompido.')
      p.id = uid(); p.created = p.updated = Date.now()
      const ids = new Map(p.assets.map(a => [a.id, uid()]))
      for (const [i, a] of p.assets.entries()) {
        const e = files.find(x => x.filename === `media/${a.path}`); const ext = /\.([a-z0-9]{1,5})$/i.exec(a.path ?? '')?.[1] ?? 'bin'
        a.id = ids.get(a.id)!; a.storage = 'app'; a.path = `${a.id}.${ext}`; if (a.denoiseOf) a.denoiseOf.id = ids.get(a.denoiseOf.id) ?? a.denoiseOf.id; if (a.matteOf) a.matteOf.id = ids.get(a.matteOf.id) ?? a.matteOf.id
        if (!e || e.directory) continue
        const w = await mediaWriter(a.path); made.push(a.path)
        await e.getData!(new WritableStream<Uint8Array>({ write: d => w.write(d) }), { signal, onprogress: async (n: number, m: number) => on(a.name, (i + n / m) / p.assets.length) }); await w.close()
      }
      const m = (x?: string) => (x && ids.get(x)) || x
      for (const c of p.clips) { c.assetId = m(c.assetId); if (c.denoise) c.denoise.assetId = m(c.denoise.assetId)!; if (c.matte) c.matte.assetId = m(c.matte.assetId)!; if (c.lut) c.lut.assetId = m(c.lut.assetId)!; if (c.reversed) c.reversed.assetId = m(c.reversed.assetId)! }
      p.fonts.forEach(x => { x.assetId = m(x.assetId)! }); p.luts?.forEach(x => { x.assetId = m(x.assetId)! })
      return p
    } catch (e) { for (const x of made) await deleteMedia(x); throw e }
  })
}
