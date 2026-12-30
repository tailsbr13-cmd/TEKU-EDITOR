/** Ações do editor. As de cada assunto ficam em ./acts; aqui estão as da linha do tempo, e tudo é reexportado. */
import type { Asset, Clip } from '../core/types'
import { clipFromAsset, newClip, newEffect, style0, uid } from '../core/factory'
import * as T from '../core/timeline'
import { ACCEPT, importFile, kindOf, probe } from '../media/assets'
import { desktop, saveMedia } from '../media/platform'
import { clock, commit, flush, isLocked, player, rewrite, runJob, st, toast } from './store'
import { P, at, captionNote, edit, ids, mainLocked, pickFiles, select, selectMany, selected, stuck } from './acts/base'
import { importSrt } from './acts/legendas'
export * from './acts/base'
export * from './acts/som'
export * from './acts/legendas'
export * from './acts/saida'
export * from './acts/biblioteca'
export * from './acts/ajustes'
export { kindOf }

export type Dest = 'main' | 'layer' | 'audio' | 'auto' | 'lib'
/** Importa arquivos e coloca na linha do tempo. */
export async function importFiles(files: File[], dest: Dest, time = at()) {
  if ((dest === 'main' || dest === 'auto' || (dest === 'layer' && !T.mainClips(P()).length)) && files.some(f => kindOf(f.name, f.type) !== 'audio' && !/\.(srt|vtt|teku)$/i.test(f.name)) && mainLocked()) return
  const srt = files.filter(f => /\.(srt|vtt)$/i.test(f.name)); for (const f of srt) await importSrt(f)
  const proj = files.find(f => /\.teku$/i.test(f.name)); if (proj) toast('Projetos .teku são abertos na tela inicial.', 'erro')
  files = files.filter(f => !/\.(srt|vtt|teku)$/i.test(f.name)); if (!files.length) return
  const pid = P().id
  const assets = await runJob(files.length > 1 ? `Importando ${files.length} arquivos` : 'Importando arquivo', async (on, signal) => {
    const out: Asset[] = []
    for (const [i, f] of files.entries()) {
      signal.throwIfAborted(); on(f.name, i / files.length)
      try { out.push(await importFile(f, (k, s) => on(`${s}: ${f.name}`, (i + k) / files.length), signal)) }
      catch (e) { if (signal.aborted) throw e; toast((e as Error).message, 'erro') }
    }
    return out
  })
  if (!assets?.length || st().project?.id !== pid) return
  for (const a of assets) if (a.cut) toast(`"${a.name}" está incompleto: só os primeiros ${a.dur.toFixed(1).replace('.', ',')} s podem ser usados. Copie o arquivo de novo, se puder.`, 'erro')
  let last = ''
  commit(p => {
    p.assets.push(...assets); if (dest === 'lib') return
    const vis = assets.filter(a => a.kind !== 'audio'), aud = assets.filter(a => a.kind === 'audio')
    if (dest === 'layer' && T.mainClips(p).length) { let t = time; for (const a of vis) { const c = clipFromAsset(a, p.imageDur); c.tf.scale = 0.5; last = T.addLayer(p, c, t); t += c.dur } }
    else if (dest === 'audio') for (const a of vis.filter(a => a.hasAudio)) aud.push(a)
    else if (vis.length) { const cs = vis.map(a => clipFromAsset(a, p.imageDur)); T.insertMain(p, cs, time); last = cs[0].id }
    let t = time
    for (const a of aud) { const c = newClip('audio', { assetId: a.id, name: a.name, dur: a.dur }); last = T.addLayer(p, c, t); t += c.dur }
  })
  if (last) select(last)
}
export async function addMedia(dest: Dest, accept: string) { const f = await pickFiles(accept); if (f.length) await importFiles(f, dest) }

export function addText(text = 'Seu texto') {
  const c = newClip('text', { text, name: 'Texto', dur: 4, style: style0() }); let id = ''
  commit(p => { id = T.addLayer(p, c, at()) }); select(id, 'text')
}
export function addEffect(id: string, name: string, region: boolean) { const c = newEffect(id, name, region); let n = ''; commit(p => { n = T.addLayer(p, c, at()) }); select(n, 'effect') }

export function split() {
  const p = P(), t = at(); let c = selected()
  if (!c || t <= c.start || t >= T.end(c)) c = T.mainClips(p).filter(x => t > x.start && t < T.end(x)).at(-1)
  if (!c) return toast('Coloque o marcador sobre um clipe para dividir.', 'erro'); if (stuck(c.id)) return
  let r: string | null = null; const id = c.id
  commit(d => { r = T.splitClip(d, id, t) })
  if (r) select(r); else toast('Muito perto da borda para dividir.', 'erro')
}
export function trimTo(edge: 'l' | 'r') { const c = selected(), t = at(); if (!c || t <= c.start || t >= T.end(c)) return toast('Selecione um clipe e coloque o marcador sobre ele.', 'erro'); if (stuck(c.id)) return; const was = P(); commit(p => T.trimClip(p, c.id, edge, t)); captionNote(was); if (edge === 'l' && T.isMain(P(), c)) player.seek(T.getClip(P(), c.id)!.start) }
export function remove() {
  const all = ids(), l = all.filter(id => !isLocked(P(), id)); if (!all.length) return; if (!l.length) return void stuck(...all)
  const was = P(); st().set({ sel: null, multi: [] }); if (!commit(p => T.deleteClips(p, l))) return
  st().set({ picking: false }); select(null); captionNote(was, l); if (l.length < all.length) toast('O que está em trilha bloqueada foi mantido.')
}
export function duplicate() {
  const l = ids(); if (stuck(...l)) return
  if (l.length > 1) {
    const cs = P().clips.filter(c => l.includes(c.id)), end = Math.max(...cs.map(T.end)), last = T.mainClips(P()).filter(c => l.includes(c.id)).at(-1); let n: string[] = []
    commit(p => { n = T.pasteClips(p, structuredClone(cs), end, last?.id) }); selectMany(n); return
  }
  const id = st().sel; if (!id) return; let n: string | null = null; commit(p => { n = T.duplicateClip(p, id) }); if (n) select(n) }
export function unlink(id: string) { if (stuck(id)) return; if (commit(p => T.unlink(p, id))) toast('Som e imagem desligados. Agora cada um é editado sozinho.') }
export function link(l: string[]) { if (stuck(...l)) return; let ok = false; if (commit(p => { ok = T.linkClips(p, l) }) && ok) toast('Som ligado ao vídeo. Os dois agora são editados juntos.') }
/* ---------- grupos e teclado ---------- */
export const matesOf = (id: string) => { const p = P(), g = T.getClip(p, id)?.group; return g ? p.clips.filter(c => c.group === g).map(c => c.id) : [] }
/** Toque em um clipe: seleciona o grupo inteiro; um segundo toque escolhe só aquele clipe. */
export function pick(id: string) { const g = matesOf(id), s = st(); if (g.length > 1 && !(s.multi.includes(id) && s.sel === id) && s.sel !== id) { selectMany([...g.filter(x => x !== id), id]); return } select(id, s.sel === id && !s.multi.length ? s.tool : null) }
export function setGroup(l: string[], on: boolean) { if (stuck(...l)) return; const g = uid(); commit(p => p.clips.forEach(c => { if (l.includes(c.id)) { if (on) c.group = g; else delete c.group } })); toast(on ? 'Clipes agrupados.' : 'Grupo desfeito.') }
/** Teclas com um clipe em foco: Enter seleciona; Alt e as setas movem (na principal, trocam de lugar com o vizinho). */
export function stepClip(id: string, e: { key: string; altKey: boolean; shiftKey: boolean }) {
  const p = P(), c = T.getClip(p, id); if (!c) return false
  if (e.key === 'Enter') { pick(id); if (clock.t < c.start || clock.t > T.end(c)) player.seek(c.start); return true }
  const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (!e.altKey || !d) return false
  if (stuck(id)) return true
  if (T.isMain(p, c)) { const m = T.mainClips(p), i = m.indexOf(c); if (m[i + d]) commit(q => T.moveMainBlock(q, [id], i + d)) }
  else commit(q => T.moveClip(q, id, Math.max(0, c.start + d * (e.shiftKey ? 10 : 1) / p.fps), c.trackId), 'passo' + id)
  return true
}
/** Junta com o clipe seguinte; se ele tiver ajustes próprios, explica o que se perderia em vez de apagar. */
export function join(id: string) {
  const p = P(), a = T.getClip(p, id), b = a && T.nextOnTrack(p, a); if (!a || !b || stuck(id)) return
  const loss = T.joinLoss(a, b); if (loss.length) return toast(`Estes clipes têm ajustes diferentes (${loss.join(', ')}). Deixe os dois iguais para juntar.`, 'erro')
  commit(d => { T.joinNext(d, id) })
}
export function transform(patch: Partial<Clip['tf']>, key = 'tf') { edit(c => T.setTransform(c, patch, clock.t - c.start), key) }
export function toggleKey() {
  edit(c => {
    const t = Math.min(c.dur, Math.max(0, clock.t - c.start)), k = T.keyNear(c, t)
    if (k) { if (c.keys.length === 1) c.tf = T.transformAt(c, t); c.keys = c.keys.filter(x => Math.abs(x.t - k.t) > 1e-6) }
    else { c.keys.push({ ...T.transformAt(c, t), t, ease: 'inout' }); c.keys.sort((a, b) => a.t - b.t) }
  })
}
export function extractAudio() { const id = st().sel!; if (stuck(id)) return; let n: string | null = null; commit(p => { n = T.extractAudio(p, id) }); if (n) { select(n); toast('Som separado em uma trilha própria e ligado ao vídeo: os dois são editados juntos.') } else toast('Este clipe não tem som.', 'erro') }
export async function freeze() {
  const c = selected(); if (!c || c.type !== 'video' || stuck(c.id)) return
  const t = Math.min(T.end(c) - 1 / P().fps, Math.max(c.start, at())), a = T.getAsset(P(), c.assetId)!
  const { grabFrame } = await import('../engine/derive')
  const img = await runJob('Congelando quadro', () => grabFrame(a, T.sourceTime(c, t))); if (!img) return
  let n: string | null = null; commit(p => { p.assets.push(img); n = T.insertFreeze(p, c.id, t, img.id, 2) }); if (n) select(n)
}
/** A curva de velocidade acompanha o vídeo quando ele é invertido. */
const flip = (r: [number, number][], end: number) => r.map(([s, v]) => [end - s, v] as [number, number]).reverse()
export async function reverse() {
  const c = selected(); if (!c || !T.isTimed(c) || stuck(c.id)) return
  if (c.reversed) {
    edit(x => { const r = x.reversed!; x.assetId = r.assetId; x.in = Math.max(0, r.in + r.len - (x.in + x.dur * x.speed)); delete x.reversed; delete x.denoise; delete x.matte; x.ramp = x.ramp && flip(x.ramp, r.in + r.len) }); return
  }
  const a = T.getAsset(P(), c.assetId)!, from = c.in, len = c.dur * c.speed
  const { reverseMedia } = await import('../engine/derive')
  const r = await runJob('Invertendo o clipe', (on, s) => reverseMedia(a, from, Math.min(a.dur, from + len), k => on('Gerando cópia invertida', k), s)); if (!r) return
  commit(p => { const x = T.getClip(p, c.id); if (!x) return; p.assets.push(r); x.reversed = { assetId: a.id, in: from, len }; x.assetId = r.id; x.in = 0; x.ramp = x.ramp && flip(x.ramp, from + len); if (!x.ramp) x.dur = Math.min(x.dur, r.dur / x.speed); delete x.denoise; delete x.matte })
  toast('Clipe invertido.')
}
export async function replaceMedia(accept: string) {
  const c = selected(); if (!c || stuck(c.id)) return; const [f] = await pickFiles(accept, false); if (!f) return
  const a = await runJob('Substituindo mídia', on => importFile(f, (k, s) => on(s, k))); if (!a) return
  commit(p => {
    const x = T.getClip(p, c.id); if (!x) return
    if ((x.type === 'audio') !== (a.kind === 'audio') && !(x.type === 'audio' && a.hasAudio)) { toast('Escolha um arquivo do mesmo tipo.', 'erro'); return }
    const before = T.mainPositions(p)
    p.assets.push(a); x.assetId = a.id; x.name = a.name; delete x.reversed; delete x.denoise; delete x.matte; if (x.ramp) { delete x.ramp; x.speed = 1 } x.in = 0
    if (x.type !== 'audio') x.type = a.kind
    if (a.kind !== 'image') x.dur = Math.min(x.dur, a.dur / x.speed)
    T.relayout(p, before)
  })
}
/**
 * Aponta uma mídia ausente para o arquivo certo. A mídia ganha um identificador novo em todo o projeto e no histórico:
 * prévia, som e miniaturas passam a ler o novo arquivo na hora, sem reabrir o editor.
 */
export async function relink(assetId: string) {
  const a = T.getAsset(P(), assetId); if (!a) return; const pid = P().id
  let n: Asset
  if (/^font\/|x-cube/.test(a.mime)) {
    const [f] = await pickFiles(/^font/.test(a.mime) ? '.ttf,.otf,.woff,.woff2' : '.cube', false); if (!f) return
    const id = uid(), path = `${id}.${f.name.split('.').pop()}`; await saveMedia(path, f); n = { ...a, id, storage: 'app', path, size: f.size }
  } else {
    let r: Asset | null | undefined
    if (desktop) {
      const x = await desktop.relink(a.name); if (!x) return; r = { ...a, id: uid(), storage: 'path', name: x.path.split(/[\\/]/).pop()!, path: x.path, size: x.size }
      try { await probe(r) } catch (e) { return toast((e as Error).message, 'erro') }
    } else {
      const [f] = await pickFiles(a.kind === 'video' ? ACCEPT.video : a.kind === 'audio' ? ACCEPT.audio : 'image/*', false); if (!f) return
      r = await runJob('Localizando arquivo', (on, s) => importFile(f, (k, t) => on(t, k), s)); if (!r) return
    }
    if (r.kind !== a.kind) return toast(`Escolha um arquivo do mesmo tipo de "${a.name}".`, 'erro')
    n = { ...a, ...r, name: r.name }
  }
  if (st().project?.id !== pid) return
  const m = (x: string) => (x === assetId ? n.id : x)
  rewrite(p => {
    p.assets = p.assets.map(x => x.id === assetId ? { ...n, beats: x.beats } : x)
    for (const x of p.assets) { if (x.denoiseOf) x.denoiseOf.id = m(x.denoiseOf.id); if (x.matteOf) x.matteOf.id = m(x.matteOf.id) }
    for (const c of p.clips) { if (c.assetId) c.assetId = m(c.assetId); for (const q of [c.denoise, c.matte, c.lut, c.reversed]) if (q) q.assetId = m(q.assetId) }
    p.fonts.forEach(x => { x.assetId = m(x.assetId) }); p.luts?.forEach(x => { x.assetId = m(x.assetId) })
  })
  st().set({ missing: st().missing.filter(x => x !== assetId) }); await flush()
  const short = n.kind !== 'image' && P().clips.some(c => c.assetId === n.id && c.in + c.dur * c.speed > n.dur + 0.1)
  toast(short ? 'Arquivo localizado, mas ele é mais curto que o original: confira o fim dos clipes.' : 'Arquivo localizado.', short ? 'erro' : 'ok')
}

/* ---------- vários clipes ---------- */
export function toggleSelect(id: string) {
  const s = st(), cur = ids(), next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]
  s.set({ sel: next.includes(id) ? id : next.at(-1) ?? null, multi: next.length > 1 ? next : [], tool: null, sheet: null })
}
export const selectAll = () => selectMany(P().clips.map(c => c.id))
/** Seleciona tudo o que começa a partir do marcador, para abrir ou fechar espaço. */
export const selectAfter = () => { const l = P().clips.filter(c => c.start >= clock.t - 0.01).map(c => c.id); if (l.length) selectMany(l); else toast('Não há clipes depois do marcador.', 'erro') }
let board: { pid: string; clips: Clip[] } | null = null
export function copy() { const p = P(), l = ids(), cs = p.clips.filter(c => l.includes(c.id)); if (!cs.length) return; board = { pid: p.id, clips: structuredClone(cs) }; toast(cs.length > 1 ? `${cs.length} clipes copiados.` : 'Clipe copiado.') }
export function cut() { if (!ids().length || stuck(...ids())) return; copy(); remove() }
export function paste() {
  const p = P(); if (!board) return toast('Copie um clipe primeiro.', 'erro'); if (board.pid !== p.id) return toast('Só é possível colar no mesmo projeto.', 'erro')
  // a mídia pode ter sido retirada da biblioteca depois da cópia
  const src = board.clips.filter(c => !c.assetId || T.getAsset(p, c.assetId)); if (!src.length) return toast('A mídia copiada não está mais no projeto.', 'erro')
  let l: string[] = []; commit(d => { l = T.pasteClips(d, src, at()) }); selectMany(l)
}
