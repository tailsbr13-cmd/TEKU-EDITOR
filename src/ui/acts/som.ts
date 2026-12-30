/** Som, fala, ritmo, cenas e recorte de fundo. */
import type { Asset, Clip, Project } from '../../core/types'
import { uid } from '../../core/factory'
import * as T from '../../core/timeline'
import { clock, commit, player, runJob, st, toast } from '../store'
import { covers, PcmStream } from '../../engine/audio'
import { P, select, selected, stuck } from './base'
import { MARK_COLORS } from './biblioteca'

/* ---------- ruído ---------- */
export async function denoise(ids: string[], amount: number) {
  if (stuck(...ids)) return
  const todo = ids.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!todo.length) return toast('Este clipe não tem som.', 'erro')
  const { denoiseMedia } = await import('../../ai/denoise')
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
  const a = T.getAsset(P(), c.assetId)!, { removeBackground } = await import('../../ai/matte'); player.pause()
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
  const { Onsets, findBeats } = await import('../../core/rhythm')
  const b = await runJob('Ouvindo a música', async (on, sig) => {
    const s = new PcmStream(a, from), o = new Onsets(), n = Math.floor(len * 100)
    try { for (let i = 0; i < n; i++) { const [l, r] = await s.read(480); o.push(l, r); if (i % 400 === 0) { sig.throwIfAborted(); on('Procurando a batida', i / n); await new Promise(q => setTimeout(q)) } } } finally { s.close() }
    return { b: findBeats(o, from) }
  }); if (!b) return
  if (!b.b) return toast('Não encontrei uma batida clara. Funciona melhor com músicas que têm percussão.', 'erro')
  commit(p => { T.getAsset(p, a.id)!.beats = b.b! }); toast(`${b.b.times.length} batidas encontradas, ${String(b.b.bpm).replace('.', ',')} por minuto.`)
}

/* ---------- silêncios, cenas e voz ---------- */
export async function analyzeSound(list: string[]) {
  const cs = list.map(id => T.getClip(P(), id)!).filter(c => c && T.hasAudio(P(), c)); if (!cs.length) { toast('Este clipe não tem som.', 'erro'); return false }
  const { mapSound } = await import('../../ai/analyze')
  return !!(await runJob('Ouvindo o clipe', async (on, s) => { for (const [i, c] of cs.entries()) await mapSound(T.getAsset(P(), c.assetId)!, c, k => on('Procurando a fala', (i + k) / cs.length), s); return true }))
}
export async function analyzeScenes(id: string) {
  const c = T.getClip(P(), id)!; const { mapScenes } = await import('../../ai/analyze')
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
  const { cachedSound, gainTo } = await import('../../ai/analyze')
  commit(p => { for (const id of list) { const c = T.getClip(p, id), m = c && cachedSound(c); if (c && m) c.voice = { on: true, amount, gain: gainTo(m.lufs, -20) } } })
  toast('Voz tratada. Compare com o original no painel.')
}
/** Iguala o volume percebido, medido depois dos tratamentos do clipe. -14 LUFS é a referência usada pelo YouTube. */
export async function levelVolume(list: string[], target = -14) {
  const [{ Mixer }, { Loudness, SR }, { gainTo }] = await Promise.all([import('../../engine/audio'), import('../../engine/dsp'), import('../../ai/analyze')])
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
