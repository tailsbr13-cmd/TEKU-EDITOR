/** Figurinhas, sons, marcadores, biblioteca, LUTs e fontes. */
import type { Art, Asset, Project } from '../../core/types'
import { clipFromAsset, newClip, uid } from '../../core/factory'
import * as T from '../../core/timeline'
import { assetBlob } from '../../media/assets'
import { deleteMedia, saveMedia } from '../../media/platform'
import { artDef, artOf, drawArt, type ArtDef } from '../../engine/art'
import { clock, commit, player, runJob, st, toast } from '../store'
import { luts, parseCube } from '../../engine/color'
import { P, at, edit, mainLocked, pickFiles, select } from './base'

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
  const S = await import('../../engine/synth'), t = S.TRACKS.find(x => x.id === id), s = S.SOUNDS.find(x => x.id === id)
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

export async function addFont() {
  const [f] = await pickFiles('.ttf,.otf,.woff,.woff2,font/*', false); if (!f) return
  const family = f.name.replace(/\.[^.]+$/, '').replace(/["\\]/g, '')
  try { await new FontFace(family, await f.arrayBuffer()).load() } catch { return toast('Arquivo de fonte inválido.', 'erro') }
  const id = uid(), path = `${id}.${f.name.split('.').pop()}`; await saveMedia(path, f)
  commit(p => { p.assets.push({ id, kind: 'image', name: f.name, size: f.size, storage: 'app', path, mime: 'font/ttf', dur: 0, w: 0, h: 0, fps: 0, hasAudio: false }); p.fonts.push({ family, assetId: id }) })
  edit(c => { c.style!.font = family; delete c.style!.weight })
}
