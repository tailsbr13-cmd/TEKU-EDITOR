import type { Art, Asset, Clip, Project } from '../core/types'
import { clipFromAsset, newClip, newEffect, style0, uid } from '../core/factory'
import * as T from '../core/timeline'
import { ACCEPT, importFile, kindOf, assetBlob, assetExists, probe } from '../media/assets'
import { askNotify, deleteMedia, deliver, desktop, mediaWriter, openExport, openMedia, saveBeside, saveBlob, saveMedia, type ExportSink, type Ready } from '../media/platform'
import { del, get, put } from '../media/db'
import { applyPreset } from '../core/presets'
import { artDef, artOf, drawArt, type ArtDef } from '../engine/art'
import { decodeText, parseSrt, toSrt } from '../core/srt'
import { clock, commit, flush, isLocked, lockedMsg, plain, player, rewrite, runJob, st, toast } from './store'
import { covers, PcmStream } from '../engine/audio'
import { exportProject, FORMATS, type ExportSettings, type ExportStats } from '../engine/exporter'
import type { Grouping } from '../ai/segment'
import type { Resume } from '../ai/captions'
import { loadFonts } from './fonts'
import { luts, parseCube } from '../engine/color'

const P = () => st().project!
export const selected = () => T.getClip(P(), st().sel)
export const select = (id: string | null, tool: string | null = null) => { if (!id || T.getClip(P(), id)) st().set({ sel: id, tool, sheet: null, multi: [] }) }
/** Avisa e interrompe quando algum dos clipes está em trilha bloqueada. */
const stuck = (...l: (string | null | undefined)[]) => { const x = l.some(id => isLocked(P(), id)); if (x) toast(lockedMsg, 'erro'); return x }
const mainLocked = () => { const x = P().tracks[0].locked; if (x) toast('A trilha principal está bloqueada. Desbloqueie para adicionar clipes.', 'erro'); return x }
/** Avisa quantas legendas saíram junto com o trecho do vídeo. */
export function captionNote(before: Project, own: string[] = []) { const n = before.clips.filter(c => c.caption && !own.includes(c.id) && !T.getClip(P(), c.id)).length; if (n) toast(n > 1 ? `${n} legendas desse trecho saíram junto. Desfazer traz de volta.` : 'A legenda desse trecho saiu junto. Desfazer traz de volta.') }
const at = () => T.snapFrame(clock.t, P().fps)

export function pickFiles(accept: string, multiple = true) {
  return new Promise<File[]>(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'
    document.body.append(i)
    const end = (f: File[]) => { i.remove(); res(f) }
    i.onchange = () => end([...(i.files ?? [])]); i.addEventListener('cancel', () => end([])); i.click()
  })
}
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
/* ---------- copiar ajustes ---------- */
export type LookPart = 'cor' | 'tela' | 'pos' | 'mov' | 'som' | 'vel' | 'texto' | 'efeito'
const PART: Record<LookPart, { keys: (keyof Clip)[]; auto: RegExp; ok: (c: Clip) => boolean }> = {
  cor: { keys: ['adj', 'filter', 'curves', 'lut'], auto: /^(adj|filter|lut)\./, ok: c => c.type === 'video' || c.type === 'image' || c.type === 'text' }, tela: { keys: ['chroma', 'mask'], auto: /^(chroma|mask)\./, ok: c => c.type === 'video' || c.type === 'image' },
  pos: { keys: ['tf', 'keys', 'crop', 'fit', 'flipH', 'flipV'], auto: /^crop\./, ok: c => T.isVisual(c) }, mov: { keys: ['animIn', 'animOut', 'animLoop', 'blend'], auto: /^$/, ok: c => T.isVisual(c) },
  som: { keys: ['volume', 'muted', 'eq', 'voice', 'fadeIn', 'fadeOut', 'pitch', 'keepPitch'], auto: /^$/, ok: c => T.isTimed(c) }, vel: { keys: [], auto: /^$/, ok: c => T.isTimed(c) },
  texto: { keys: ['style'], auto: /^$/, ok: c => c.type === 'text' }, efeito: { keys: ['effect'], auto: /^effect\./, ok: c => c.type === 'effect' },
}
let look: Clip | null = null
export const lookParts = () => look ? (Object.keys(PART) as LookPart[]).filter(k => PART[k].ok(look!)) : []
export function copyLook() { const c = selected(); if (!c) return; look = structuredClone(c); toast('Ajustes copiados. Selecione outros clipes e toque em Colar ajustes.'); st().set({ tool: null }) }
export function pasteLook(list: string[], parts: LookPart[]) {
  if (!look || stuck(...list)) return; const from = look; let n = 0
  if (!commit(p => {
    for (const id of list) {
      const c = T.getClip(p, id); if (!c || c.id === from.id) continue; let hit = false
      for (const k of parts) {
        const d = PART[k]; if (!d.ok(c) || !d.ok(from)) continue; hit = true
        const o = c as unknown as Record<string, unknown>, s = from as unknown as Record<string, unknown>
        for (const f of d.keys) if (s[f] === undefined) delete o[f]; else o[f] = structuredClone(s[f])
        for (const a of Object.keys(c.auto ?? {})) if (d.auto.test(a)) delete c.auto![a]
        // os pontos no tempo se ajustam à duração do clipe que recebe
        const z = c.dur / from.dur; for (const [a, l] of Object.entries(from.auto ?? {})) if (d.auto.test(a)) (c.auto ??= {})[a] = l.map(x => ({ ...x, t: x.t * z }))
        if (k === 'pos') c.keys = c.keys.map(x => ({ ...x, t: x.t * z }))
        if (k === 'efeito' && c.effect?.beats) delete c.effect.beats
        if (k === 'vel') { if (from.ramp) T.setRamp(p, id, T.rampShape(from)); else { if (c.ramp) T.setRamp(p, id, null); T.setSpeed(p, id, from.speed) } }
      }
      if (c.auto && !Object.keys(c.auto).length) delete c.auto
      if (c.lut && !p.luts?.some(l => l.assetId === c.lut!.assetId)) delete c.lut
      T.clampFades(c); if (hit) n++
    }
  })) return
  toast(n ? `Ajustes aplicados a ${n} ${n > 1 ? 'clipes' : 'clipe'}.` : 'Estes ajustes não servem para este tipo de clipe.', n ? 'ok' : 'erro')
}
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
export function edit(fn: (c: Clip, p: Project) => void, key = '') { const id = st().sel; if (id) commit(p => { const c = T.getClip(p, id); if (c) fn(c, p) }, key && key + id) }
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

/* ---------- ruído ---------- */
export async function denoise(ids: string[], amount: number) {
  if (stuck(...ids)) return
  const todo = ids.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!todo.length) return toast('Este clipe não tem som.', 'erro')
  const { denoiseMedia } = await import('../ai/denoise')
  const made = await runJob(todo.length > 1 ? `Removendo ruído de ${todo.length} clipes` : 'Removendo ruído', async (on, signal) => {
    const out = new Map<string, Asset>(), fresh: Asset[] = []
    for (const [i, c] of todo.entries()) {
      const a = T.getAsset(P(), c.assetId)!
      let d = [...P().assets, ...fresh].find(x => x.denoiseOf?.id === a.id && covers(x, c))
      if (!d) {
        // arquivos longos: trata só o trecho usado, com folga para ajustes de corte
        const whole = a.dur < 900, from = whole ? 0 : Math.max(0, c.in - 30), to = whole ? a.dur : Math.min(a.dur, c.in + c.dur * c.speed + 30)
        d = await denoiseMedia(a, from, to, k => on('Separando a voz do ruído', (i + k) / todo.length), signal); fresh.push(d)
      }
      out.set(c.id, d)
    }
    return { out, fresh }
  })
  if (!made) return
  commit(p => { p.assets.push(...made.fresh); for (const [id, d] of made.out) { const c = T.getClip(p, id); if (c) c.denoise = { on: true, amount, assetId: d.id, in: d.denoiseOf!.in } } })
  toast('Ruído reduzido. Compare com o original no painel.')
}

/** Alinha o áudio selecionado com o som do vídeo pela semelhança das ondas. */
export async function autoSync() {
  const p = P(), a = selected(); if (!a) return
  const v = p.clips.filter(c => c.type === 'video' && T.hasAudio(p, c) && c.start < T.end(a) + 10 && T.end(c) > a.start - 10).sort((x, y) => Math.min(T.end(y), T.end(a)) - Math.max(y.start, a.start) - (Math.min(T.end(x), T.end(a)) - Math.max(x.start, a.start)))[0]
  if (!v) return toast('Não há vídeo com som perto deste áudio.', 'erro')
  const r = await runJob('Sincronizando com o vídeo', async (on, sig) => {
    const env = async (c: Clip) => {
      const s = new PcmStream(T.getAsset(p, c.assetId)!, c.in), n = Math.floor(Math.min(120, c.dur * c.speed) * 100), e = new Float32Array(n); let prev = 0
      for (let i = 0; i < n; i++) { const [l] = await s.read(480); let q = 0; for (const x of l) q += x * x; const v = Math.log(1e-5 + q / 480); e[i] = i ? Math.max(0, v - prev) : 0; prev = v; if (i % 500 === 0) { sig.throwIfAborted(); on('Comparando os sons', i / n) } }
      s.close(); return e
    }
    const x = await env(v), y = await env(a); let best = -1, lag = 0, sum = 0, cnt = 0
    for (let d = -y.length + 100; d < x.length - 100; d++) { let xy = 0, xx = 1e-9, yy = 1e-9; for (let i = Math.max(0, -d); i < y.length && i + d < x.length; i++) { xy += x[i + d] * y[i]; xx += x[i + d] ** 2; yy += y[i] ** 2 } const ov = Math.min(y.length, x.length - d) - Math.max(0, -d), s = xy / Math.sqrt(xx * yy) * Math.min(1, ov / 300); sum += s; cnt++; if (s > best) { best = s; lag = d } }
    return { lag: lag / 100, ok: best > 0.25 && best > (sum / cnt) * 2 }
  })
  if (!r) return
  if (!r.ok) return toast('Os sons não parecem ser da mesma gravação. Ajuste manualmente.', 'erro')
  const start = v.start + r.lag / v.speed
  commit(d => { const c = T.getClip(d, a.id)!; if (start < 0) { c.in += -start * c.speed; c.dur += start; T.moveClip(d, a.id, 0, c.trackId) } else T.moveClip(d, a.id, start, c.trackId) })
  toast('Áudio sincronizado.')
}

/* ---------- remover fundo ---------- */
/** A máscara pronta cobre todo o trecho usado pelo clipe? */
export const matteCovers = (a: Asset | undefined, c: Clip) => !!a?.matteOf && (c.type === 'image' || (c.in >= a.matteOf.in - 0.12 && c.in + c.dur * c.speed <= a.matteOf.out + 0.12))
export async function removeBg(id: string, kind: 'auto' | 'pessoa' | 'objeto', best: boolean) {
  const c = T.getClip(P(), id); if (!c || (c.type !== 'video' && c.type !== 'image') || stuck(id)) return
  const a = T.getAsset(P(), c.assetId)!, { removeBackground } = await import('../ai/matte'); player.pause()
  // uma folga nas pontas permite aparar um pouco depois sem refazer
  const from = Math.max(0, c.in - 0.5), to = c.type === 'image' ? 0 : Math.min(a.dur, c.in + c.dur * c.speed + 0.5)
  const m = await runJob('Removendo o fundo', (on, s) => removeBackground(a, from, to, { kind, best }, on, s)); if (!m) return
  commit(p => { const x = T.getClip(p, id); if (!x) return; const old = x.matte?.assetId; p.assets.push(m); x.matte = { edge: 0, soft: 0.8, invert: false, bg: 'none', color: '#111111', blur: 0.5, ...x.matte, on: true, assetId: m.id }; if (old && !p.clips.some(q => q.matte?.assetId === old)) p.assets = p.assets.filter(q => q.id !== old) })
  toast(m.matteOf!.kind === 'pessoa' ? 'Fundo removido: pessoa encontrada.' : 'Fundo removido: objeto principal encontrado.')
}

/* ---------- ritmo ---------- */
export async function detectBeats(id: string) {
  const c = T.getClip(P(), id); if (!c || !T.hasAudio(P(), c)) return toast('Este clipe não tem som.', 'erro')
  const a = T.getAsset(P(), c.assetId)!, whole = a.dur < 1200, from = whole ? 0 : c.in, len = whole ? a.dur : Math.min(1200, c.dur * c.speed)
  const { Onsets, findBeats } = await import('../core/rhythm')
  const b = await runJob('Ouvindo a música', async (on, sig) => {
    const s = new PcmStream(a, from), o = new Onsets(), n = Math.floor(len * 100)
    try { for (let i = 0; i < n; i++) { const [l, r] = await s.read(480); o.push(l, r); if (i % 400 === 0) { sig.throwIfAborted(); on('Procurando a batida', i / n); await new Promise(q => setTimeout(q)) } } } finally { s.close() }
    return { b: findBeats(o, from) }
  }); if (!b) return
  if (!b.b) return toast('Não encontrei uma batida clara. Funciona melhor com músicas que têm percussão.', 'erro')
  commit(p => { T.getAsset(p, a.id)!.beats = b.b! }); toast(`${b.b.times.length} batidas encontradas, ${String(b.b.bpm).replace('.', ',')} por minuto.`)
}

/* ---------- legendas ---------- */
const resume: Resume = { key: '', done: new Map() }
export interface CaptionOpts { clipId: string | null; model: string; language: string; grouping: Grouping; preset: string; replace: boolean }
export async function autoCaptions(o: CaptionOpts) {
  const [{ transcribe, NO_SPACE }, { buildCues }] = await Promise.all([import('../ai/captions'), import('../ai/segment')])
  const src = P()
  const words = await runJob('Legendas automáticas', (on, s) => transcribe(src, o.clipId, o.model, o.language, on, s, resume)); if (!words) return
  if (!words.length) return toast('Nenhuma fala foi reconhecida neste trecho.', 'erro')
  const cues = buildCues(words, o.grouping, NO_SPACE.has(o.language) ? '' : ' '); let first = ''
  const a = words[0].t0, b = words.at(-1)!.t1
  commit(p => {
    if (o.replace) { p.clips = p.clips.filter(c => !c.caption || T.end(c) < a || c.start > b || isLocked(p, c.id)); T.pruneTracks(p) }
    addCues(p, cues.map(c => ({ a: c.a, b: c.b, text: c.text, words: NO_SPACE.has(o.language) ? undefined : c.words.map(w => ({ ...w, t0: w.t0 - c.a, t1: w.t1 - c.a })) })), o.preset, id => { first ||= id })
  })
  select(first, 'text'); player.seek(cues[0].a + 0.01); toast(`${cues.length} legendas criadas. Revise os textos antes de exportar.`)
}
function addCues(p: Project, cues: { a: number; b: number; text: string; words?: Clip['words'] }[], preset: string, each?: (id: string) => void) {
  let track = p.tracks.find(t => t.kind === 'text' && !t.locked && p.clips.some(c => c.trackId === t.id && c.caption))?.id
  if (!track) { const t = { id: uid(), kind: 'text' as const, name: 'Legendas', muted: false, hidden: false, locked: false }; T.addTrack(p, t); track = t.id }
  for (const q of cues) {
    const c = newClip('text', { caption: true, name: 'Legenda', text: q.text, dur: Math.max(T.MIN_DUR, q.b - q.a), words: q.words, style: style0() })
    c.tf.y = p.h > p.w ? 0.24 : 0.36; applyPreset(c, preset); each?.(T.addLayer(p, c, q.a, track))
  }
  T.pruneTracks(p)
}
export async function importSrt(f: File) {
  const cues = parseSrt(decodeText(await f.arrayBuffer())); if (!cues.length) return toast(`"${f.name}" não tem legendas válidas.`, 'erro')
  let first = ''; commit(p => addCues(p, cues, 'limpo', id => { first ||= id })); select(first); toast(`${cues.length} legendas importadas.`)
}
export function addCaption() { let id = ''; commit(p => addCues(p, [{ a: at(), b: at() + 2, text: 'Nova legenda' }], 'limpo', x => { id = x })); select(id, 'text') }
export async function exportSrt() { try { const s = toSrt(P().clips); if (!s) return toast('Não há legendas para exportar.', 'erro'); const r = await saveBlob(new Blob([s], { type: 'application/x-subrip' }), `${P().name}.srt`, 'application/x-subrip'); toast(`Legendas salvas em ${r.where}`, 'ok', r) } catch (e) { if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'erro') } }
/** Copia aparência, posição e animação da legenda selecionada para todas as outras. */
export function styleToAll() { const c = selected(); if (!c) return; commit(p => p.clips.forEach(x => { if (x.caption && x.id !== c.id && !isLocked(p, x.id)) { x.style = structuredClone(c.style); x.tf = { ...c.tf }; x.animIn = { ...c.animIn }; x.animOut = { ...c.animOut }; x.animLoop = { ...c.animLoop }; x.keys = [] } })); toast('Estilo aplicado a todas as legendas.') }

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
  await askNotify(); await loadFonts(p); await loadLuts(p); let sink: ExportSink | null = null
  const stats = await runJob('Exportando', async (on, signal) => {
    sink = await openExport(p.name, f.ext, f.mime); if (!sink) throw new DOMException('', 'AbortError')
    try {
      const t0 = performance.now()
      return await exportProject(p, s, sink.writable, (k, fps) => {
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
export async function addFont() {
  const [f] = await pickFiles('.ttf,.otf,.woff,.woff2,font/*', false); if (!f) return
  const family = f.name.replace(/\.[^.]+$/, '').replace(/["\\]/g, '')
  try { await new FontFace(family, await f.arrayBuffer()).load() } catch { return toast('Arquivo de fonte inválido.', 'erro') }
  const id = uid(), path = `${id}.${f.name.split('.').pop()}`; await saveMedia(path, f)
  commit(p => { p.assets.push({ id, kind: 'image', name: f.name, size: f.size, storage: 'app', path, mime: 'font/ttf', dur: 0, w: 0, h: 0, fps: 0, hasAudio: false }); p.fonts.push({ family, assetId: id }) })
  edit(c => { c.style!.font = family; delete c.style!.weight })
}
export { kindOf }

/* ---------- figurinhas e sons próprios ---------- */
export async function artAsset(art: Art): Promise<Asset> {
  const c = await drawArt(art), b = await c.convertToBlob({ type: 'image/png' }), id = uid(), path = `${id}.png`; await saveMedia(path, b)
  return { id, kind: 'image', name: artDef(art.id)!.name, size: b.size, storage: 'app', path, mime: 'image/png', dur: 0, w: c.width, h: c.height, fps: 0, hasAudio: false, generated: true, art }
}
export function artClip(d: ArtDef, a: Asset, p: Project) {
  const c = newClip('image', { assetId: a.id, name: d.name, dur: 3, animIn: { id: d.full ? 'none' : 'pop', dur: 0.35 }, animOut: { id: 'fade', dur: 0.2 }, animLoop: { id: d.loop ?? 'none', dur: 1.2 } })
  if (d.full) c.fit = 'cover'; else c.tf.scale = p.h > p.w ? 0.45 : 0.4; return c
}
export async function addArt(id: string) {
  const d = artDef(id)!, pid = P().id, t = at()
  try { const a = await artAsset(artOf(d)); if (st().project?.id !== pid) return; let n = ''; commit(p => { p.assets.push(a); n = T.addLayer(p, artClip(d, a, p), t) }); select(n, 'art') } catch (e) { toast(`Não foi possível criar a figurinha: ${(e as Error).message}`, 'erro') }
}
let artTurn = 0
/** Redesenha a figurinha com outra cor ou texto. Em mudanças seguidas, só a última vale. */
export async function restyleArt(clipId: string, art: Art) {
  const turn = ++artTurn; await new Promise(r => setTimeout(r, 60)); if (turn !== artTurn) return
  const a = await artAsset(art); if (turn !== artTurn) { void deleteMedia(a.path!); return }
  commit(p => { const c = T.getClip(p, clipId); if (!c) return; const old = c.assetId; p.assets.push(a); c.assetId = a.id; if (!p.clips.some(x => x.assetId === old)) p.assets = p.assets.filter(x => x.id !== old) }, 'art' + clipId)
}
/** Cria o arquivo de um som ou trilha do próprio aplicativo. */
export async function synthAsset(id: string, on: (k: number) => void = () => {}): Promise<Asset> {
  const S = await import('../engine/synth'), t = S.TRACKS.find(x => x.id === id), s = S.SOUNDS.find(x => x.id === id)
  const buf = t ? await S.renderTrack(id, async k => { on(k); await new Promise(r => setTimeout(r)) }) : S.renderSound(id), b = S.wav(buf), aid = uid(), path = `${aid}.wav`; await saveMedia(path, b)
  return { id: aid, kind: 'audio', name: t ? `Trilha ${t.name}` : s!.name, size: b.size, storage: 'app', path, mime: 'audio/wav', dur: buf[0].length / S.RATE, w: 0, h: 0, fps: 0, hasAudio: true, synth: id, ...(t ? { beats: S.trackBeats(t) } : {}) }
}
export async function addSound(id: string) {
  const old = P().assets.find(a => a.synth === id), t = at(), pid = P().id, a = old ?? await runJob('Criando som', on => synthAsset(id, k => on('Compondo', k))); if (!a || st().project?.id !== pid) return
  let n = ''; commit(p => { if (!old) p.assets.push(a); n = T.addLayer(p, newClip('audio', { assetId: a.id, name: a.name, dur: a.dur, ...(a.beats ? { volume: 0.6, fadeOut: 1 } : {}) }), t) }); select(n)
}

/* ---------- marcadores ---------- */
export const MARK_COLORS = ['#ffd23f', '#29b6ff', '#e86bff', '#2fd6c3', '#ff4d6d']
export function toggleMarker() {
  const t = at()
  commit(p => { p.markers ??= []; const i = p.markers.findIndex(m => Math.abs(m.t - t) < 0.5 / p.fps); if (i >= 0) p.markers.splice(i, 1); else { p.markers.push({ id: uid(), t, label: '', color: MARK_COLORS[0] }); p.markers.sort((a, b) => a.t - b.t) } })
}
export function goMarker(d: 1 | -1) { const ms = P().markers ?? [], m = d > 0 ? ms.find(x => x.t > clock.t + 0.01) : ms.filter(x => x.t < clock.t - 0.01).at(-1); if (m) { player.pause(); player.seek(m.t) } }
/** Texto de capítulos no formato que o YouTube reconhece na descrição. */
export function chapters(p: Project) {
  const ms = [...(p.markers ?? [])].sort((a, b) => a.t - b.t), f = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
  const l = ms.map((m, i) => ({ t: m.t, s: m.label || `Capítulo ${i + 1}` })); if (l.length && l[0].t >= 1) l.unshift({ t: 0, s: 'Início' })
  return l.map(x => `${f(x.t)} ${x.s}`).join('\n')
}

/* ---------- biblioteca ---------- */
/** Mídias que o usuário reconhece como suas (sem fontes, LUTs e arquivos gerados). */
export const libraryAssets = (p: Project) => p.assets.filter(a => !a.generated && !/^font\/|x-cube/.test(a.mime))
export const inUse = (p: Project, id: string) => p.clips.some(c => c.assetId === id || c.reversed?.assetId === id)
export function placeAsset(id: string, dest: 'main' | 'layer' = 'main', time = at()) {
  const a = T.getAsset(P(), id); if (!a) return; let n = ''; if (a.kind !== 'audio' && (dest === 'main' || !T.mainClips(P()).length) && mainLocked()) return
  commit(p => { const c = clipFromAsset(a, p.imageDur); if (a.kind === 'audio') n = T.addLayer(p, c, time); else if (dest === 'layer' && T.mainClips(p).length) { c.tf.scale = 0.5; n = T.addLayer(p, c, time) } else { T.insertMain(p, [c], time); n = c.id } }); select(n)
}
export function forgetAsset(id: string) { if (inUse(P(), id)) return toast('Esta mídia está em uso na linha do tempo.', 'erro'); commit(p => { p.assets = p.assets.filter(a => a.id !== id && a.denoiseOf?.id !== id && a.matteOf?.id !== id) }) }

/* ---------- cor ---------- */
export async function addLut() {
  const [f] = await pickFiles('.cube', false); if (!f) return
  try { parseCube(await f.text()) } catch (e) { return toast((e as Error).message, 'erro') }
  const id = uid(), path = `${id}.cube`; await saveMedia(path, f); luts.set(id, parseCube(await f.text()))
  commit(p => { p.assets.push({ id, kind: 'image', name: f.name, size: f.size, storage: 'app', path, mime: 'application/x-cube', dur: 0, w: 0, h: 0, fps: 0, hasAudio: false }); (p.luts ??= []).push({ assetId: id, name: f.name.replace(/\.cube$/i, '') }) })
  edit(c => { c.lut = { assetId: id, amount: 1 } })
}
export async function loadLuts(p: Project) {
  let fresh = false
  for (const l of p.luts ?? []) if (!luts.has(l.assetId)) { const a = T.getAsset(p, l.assetId); if (a) try { luts.set(l.assetId, parseCube(await (await assetBlob(a)).text())); fresh = true } catch (e) { console.warn('LUT', l.name, e) } }
  return fresh
}

/* ---------- vários clipes ---------- */
/** Clipes selecionados: o grupo, ou só o clipe atual. */
export const ids = () => { const s = st(); return s.multi.length ? s.multi : s.sel ? [s.sel] : [] }
export function toggleSelect(id: string) {
  const s = st(), cur = ids(), next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]
  s.set({ sel: next.includes(id) ? id : next.at(-1) ?? null, multi: next.length > 1 ? next : [], tool: null, sheet: null })
}
export function selectMany(list: string[]) { list = list.filter(id => T.getClip(P(), id)); st().set({ sel: list.at(-1) ?? null, multi: list.length > 1 ? list : [], tool: null, sheet: null }) }
export const selectAll = () => selectMany(P().clips.map(c => c.id))
/** Seleciona tudo o que começa a partir do marcador, para abrir ou fechar espaço. */
export const selectAfter = () => { const l = P().clips.filter(c => c.start >= clock.t - 0.01).map(c => c.id); if (l.length) selectMany(l); else toast('Não há clipes depois do marcador.', 'erro') }
export function editMany(fn: (c: Clip, p: Project) => void, key = '') { const l = ids(); commit(p => { for (const id of l) { const c = T.getClip(p, id); if (c) fn(c, p) } }, key && key + l.length + l[0]) }
let board: { pid: string; clips: Clip[] } | null = null
export function copy() { const p = P(), l = ids(), cs = p.clips.filter(c => l.includes(c.id)); if (!cs.length) return; board = { pid: p.id, clips: structuredClone(cs) }; toast(cs.length > 1 ? `${cs.length} clipes copiados.` : 'Clipe copiado.') }
export function cut() { if (!ids().length || stuck(...ids())) return; copy(); remove() }
export function paste() {
  const p = P(); if (!board) return toast('Copie um clipe primeiro.', 'erro'); if (board.pid !== p.id) return toast('Só é possível colar no mesmo projeto.', 'erro')
  // a mídia pode ter sido retirada da biblioteca depois da cópia
  const src = board.clips.filter(c => !c.assetId || T.getAsset(p, c.assetId)); if (!src.length) return toast('A mídia copiada não está mais no projeto.', 'erro')
  let l: string[] = []; commit(d => { l = T.pasteClips(d, src, at()) }); selectMany(l)
}

/* ---------- silêncios, cenas e voz ---------- */
export async function analyzeSound(list: string[]) {
  const cs = list.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!cs.length) { toast('Este clipe não tem som.', 'erro'); return false }
  const { mapSound } = await import('../ai/analyze')
  return !!(await runJob('Ouvindo o clipe', async (on, s) => { for (const [i, c] of cs.entries()) await mapSound(T.getAsset(P(), c.assetId)!, c, k => on('Procurando a fala', (i + k) / cs.length), s); return true }))
}
export async function analyzeScenes(id: string) {
  const c = T.getClip(P(), id)!; const { mapScenes } = await import('../ai/analyze')
  return !!(await runJob('Procurando cenas', async (on, s) => { await mapScenes(T.getAsset(P(), c.assetId)!, c, k => on('Comparando as imagens', k), s); return true }))
}
export function cutSilence(id: string, ranges: T.Range[]) {
  const d0 = T.projectDur(P()); let n = 0; commit(p => { n = T.cutRanges(p, id, ranges) }); st().set({ preview: null }); if (!n) return toast('Nada para cortar com estes ajustes.', 'erro')
  select(null); player.seek(Math.min(clock.t, T.projectDur(P()))); toast(`${n} ${n > 1 ? 'silêncios cortados' : 'silêncio cortado'}. O vídeo ficou ${(d0 - T.projectDur(P())).toFixed(1).replace('.', ',')} s mais curto.`)
}
export function splitScenes(id: string, times: number[]) { let l: string[] = []; commit(p => { l = T.splitMany(p, id, times) }); st().set({ preview: null }); select(l[0] ?? null); toast(`Clipe dividido em ${l.length} cenas.`) }
export function markScenes(id: string, times: number[]) { const c = T.getClip(P(), id)!; commit(p => { p.markers ??= []; for (const [i, t] of times.entries()) if (!p.markers.some(m => Math.abs(m.t - c.start - t) < 0.02)) p.markers.push({ id: uid(), t: c.start + t, label: `Cena ${i + 2}`, color: MARK_COLORS[1] }); p.markers.sort((a, b) => a.t - b.t) }); st().set({ preview: null }); toast(`${times.length} cenas marcadas.`) }
/** Limpa o ruído, leva a fala ao volume de referência e liga o tratamento de voz. */
export async function enhanceVoice(list: string[], amount: number, clean: boolean) {
  const cs = () => list.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!cs().length) return toast('Este clipe não tem som.', 'erro')
  if (clean && cs().some(c => !c.denoise?.on)) { await denoise(cs().filter(c => !c.denoise?.on).map(c => c.id), 0.85); if (cs().some(c => !c.denoise)) return }
  if (!(await analyzeSound(list))) return
  const { cachedSound, gainTo } = await import('../ai/analyze')
  commit(p => { for (const id of list) { const c = T.getClip(p, id), m = c && cachedSound(c); if (c && m) c.voice = { on: true, amount, gain: gainTo(m.lufs, -20) } } })
  toast('Voz tratada. Compare com o original no painel.')
}
/** Iguala o volume percebido, medido depois dos tratamentos do clipe. -14 LUFS é a referência usada pelo YouTube. */
export async function levelVolume(list: string[], target = -14) {
  const [{ Mixer }, { Loudness, SR }, { gainTo }] = await Promise.all([import('../engine/audio'), import('../engine/dsp'), import('../ai/analyze')])
  const cs = list.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!cs.length) return toast('Este clipe não tem som.', 'erro')
  const got = await runJob('Medindo o volume', async (on, s) => {
    const out = new Map<string, number>()
    for (const [i, c] of cs.entries()) {
      const p = P(), q: Project = { ...p, tracks: p.tracks.map(t => ({ ...t, muted: false })), clips: [{ ...c, muted: false, volume: 1, volKeys: [], fadeIn: 0, fadeOut: 0, trans: undefined }] }, m = new Mixer(), l = new Loudness(), a = Math.round(c.start * SR), n = Math.round(c.dur * SR)
      try { for (let k = 0; k < n; k += 24000) { s.throwIfAborted(); l.add(await m.render(q, a + k, Math.min(24000, n - k))); on('Ouvindo o clipe', (i + k / n) / cs.length) } } finally { m.reset() }
      if (Number.isFinite(l.value)) out.set(c.id, Math.round(gainTo(l.value, target, 3) * 100) / 100)
    }
    return out
  })
  if (!got) return; if (!got.size) return toast('O som está em silêncio.', 'erro')
  commit(p => { for (const [id, v] of got) { const c = T.getClip(p, id); if (c) c.volume = v } }); toast('Volume igualado.')
}
