/** Operações puras de linha do tempo. Recebem um projeto mutável (rascunho do immer ou cópia). */
import { newClip, newTrack, uid } from './factory'
import type { Clip, ClipType, Project, Track, TrackKind, Transform, Keyframe, Ease } from './types'
import { advance, span, speedAtSrc, VMAX, VMIN, type Ramp } from './ramp'

export const MIN_DUR = 0.1
const EPS = 1e-4
export const kindFor = (t: ClipType): TrackKind => (t === 'video' || t === 'image' ? 'layer' : t)
export const end = (c: Clip) => c.start + c.dur
export const mainTrack = (p: Project) => p.tracks[0]
export const isMain = (p: Project, c: Clip) => c.trackId === p.tracks[0].id
export const mainClips = (p: Project) => p.clips.filter(c => c.trackId === p.tracks[0].id)
export const trackClips = (p: Project, id: string) => p.clips.filter(c => c.trackId === id).sort((a, b) => a.start - b.start)
export const getClip = (p: Project, id?: string | null) => p.clips.find(c => c.id === id)
export const getAsset = (p: Project, id?: string) => p.assets.find(a => a.id === id)
export const projectDur = (p: Project) => p.clips.reduce((m, c) => Math.max(m, end(c)), 0)
export const isTimed = (c: Clip) => c.type === 'video' || c.type === 'audio'
export const hasAudio = (p: Project, c: Clip) => c.type === 'audio' || (c.type === 'video' && !!getAsset(p, c.assetId)?.hasAudio)
export const isVisual = (c: Clip) => c.type !== 'audio'
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps
/** tempo do arquivo original correspondente a um tempo da linha do tempo */
export const sourceTime = (c: Clip, t: number) => c.ramp ? advance(c.ramp, c.in, t - c.start) : c.in + (t - c.start) * c.speed
/** velocidade no instante t da linha do tempo */
export const speedAt = (c: Clip, t: number) => c.ramp ? speedAtSrc(c.ramp, sourceTime(c, t)) : c.speed
/** instante do clipe (segundos desde o início dele) em que toca o segundo `s` do arquivo */
export const outAt = (c: Clip, s: number) => c.ramp ? span(c.ramp, c.in, s) : (s - c.in) / c.speed
/** Refaz a velocidade média depois de mudar início ou duração de um clipe com velocidade variável. */
export function retune(c: Clip) { if (c.ramp && c.dur > 0) c.speed = (advance(c.ramp, c.in, c.dur) - c.in) / c.dur }

/** A trilha principal é magnética: os clipes ficam em sequência e as transições os sobrepõem. */
export function relayout(p: Project, before?: Map<string, { start: number; dur: number }>, touched: string[] = []) {
  const main = mainClips(p)
  let t = 0
  main.forEach((c, i) => {
    if (i === 0) delete c.trans
    if (c.trans) {
      const max = Math.min(main[i - 1].dur - (main[i - 1].trans?.dur ?? 0), c.dur) * 0.9
      if (max < 0.1) delete c.trans
      else c.trans.dur = Math.min(c.trans.dur, Math.max(0.1, max))
    }
    c.start = Math.max(0, t - (c.trans?.dur ?? 0))
    t = c.start + c.dur
  })
  if (before && p.anchor) {
    const moved: Clip[] = []
    for (const c of p.clips) {
      if (isMain(p, c) || touched.includes(c.id) || c.start < 0.05) continue
      let anchor: Clip | undefined
      for (const m of main) {
        const b = before.get(m.id)
        if (b && c.start >= b.start - EPS && c.start < b.start + b.dur - EPS) anchor = m
      }
      if (!anchor) continue
      const d = anchor.start - before.get(anchor.id)!.start
      if (Math.abs(d) > EPS) { c.start = Math.max(0, c.start + d); moved.push(c) }
    }
    for (const c of moved) if (overlaps(p, c, c.trackId, c.start)) placeOnFreeTrack(p, c)
  }
}
export const mainPositions = (p: Project) => new Map(mainClips(p).map(c => [c.id, { start: c.start, dur: c.dur }]))

export function overlaps(p: Project, c: Clip, trackId: string, start: number, dur = c.dur) {
  return p.clips.some(o => o.id !== c.id && o.trackId === trackId && start < end(o) - EPS && start + dur > o.start + EPS)
}
/** Encontra uma trilha livre do mesmo tipo ou cria outra. */
export function placeOnFreeTrack(p: Project, c: Clip, kind: TrackKind = kindFor(c.type)) {
  let tr = p.tracks.find(t => t.kind === kind && !t.locked && !overlaps(p, c, t.id, c.start))
  if (!tr) { tr = newTrack(kind); addTrack(p, tr) }
  c.trackId = tr.id
}
export function addTrack(p: Project, tr: Track) {
  const n = p.tracks.filter(t => t.kind === tr.kind).length
  if (n > 0 && !/\d$/.test(tr.name)) tr.name = `${tr.name} ${n + 1}`
  // ordem de empilhamento natural: camadas < efeitos < textos; áudio sempre no fim
  const rank: Record<TrackKind, number> = { main: 0, layer: 1, effect: 2, text: 3, audio: 4 }
  let i = p.tracks.length
  while (i > 1 && rank[p.tracks[i - 1].kind] > rank[tr.kind]) i--
  p.tracks.splice(i, 0, tr)
}
export function pruneTracks(p: Project) {
  p.tracks = p.tracks.filter((t, i) => i === 0 || p.clips.some(c => c.trackId === t.id))
}
export function addLayer(p: Project, c: Clip, start: number, trackId?: string) {
  c.start = Math.max(0, start)
  const tr = p.tracks.find(t => t.id === trackId)
  if (tr && tr.kind === kindFor(c.type) && !tr.locked && !overlaps(p, c, tr.id, c.start)) c.trackId = tr.id
  else placeOnFreeTrack(p, c)
  p.clips.push(c)
  return c.id
}
/** Insere na trilha principal, na emenda mais próxima do instante t. */
export function insertMain(p: Project, cs: Clip[], t: number) {
  const before = mainPositions(p)
  const main = mainClips(p)
  let idx = main.length
  for (let i = 0; i < main.length; i++) if (t < main[i].start + main[i].dur / 2) { idx = i; break }
  cs.forEach(c => (c.trackId = p.tracks[0].id))
  spliceMain(p, idx, cs)
  relayout(p, before, cs.map(c => c.id))
}
function spliceMain(p: Project, idx: number, cs: Clip[]) {
  const main = mainClips(p)
  main.splice(idx, 0, ...cs)
  p.clips = [...main, ...p.clips.filter(c => c.trackId !== p.tracks[0].id)]
}

const shiftKeys = (c: Clip, d: number) => {
  c.keys = c.keys.map(k => ({ ...k, t: k.t - d }))
  c.volKeys = c.volKeys.map(k => ({ ...k, t: k.t - d }))
  if (c.words) c.words = c.words.map(w => ({ ...w, t0: w.t0 - d, t1: w.t1 - d }))
  if (c.effect?.beats) c.effect.beats = c.effect.beats.map(t => t - d)
}
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

/** Divide o clipe em dois no instante t. Retorna o id da parte direita. */
export function splitClip(p: Project, id: string, t: number): string | null {
  const c = getClip(p, id)
  if (!c || t < c.start + MIN_DUR || t > end(c) - MIN_DUR) return null
  const d = t - c.start
  const r = clone(c)
  r.id = uid(); r.start = t; r.dur = c.dur - d
  if (isTimed(c)) r.in = sourceTime(c, t)
  // preserva o valor animado na emenda
  if (c.keys.length) { const v = transformAt(c, d); r.keys.push({ ...v, t: d, ease: 'linear' }); c.keys.push({ ...v, t: d, ease: 'linear' }) }
  if (c.volKeys.length) { const v = volumeKeyAt(c, d); r.volKeys.push({ t: d, v }); c.volKeys.push({ t: d, v }) }
  shiftKeys(r, d)
  if (c.words && r.words) {
    const mid = c.words.findIndex(w => (w.t0 + w.t1) / 2 >= d)
    if (mid > 0) { r.words = r.words.slice(mid); c.words = c.words.slice(0, mid); r.text = r.words.map(w => w.w).join(' '); c.text = c.words.map(w => w.w).join(' ') }
  } else if (c.caption && c.text) {
    const ws = c.text.split(/\s+/); const k = Math.max(1, Math.min(ws.length - 1, Math.round(ws.length * d / c.dur)))
    if (ws.length > 1) { c.text = ws.slice(0, k).join(' '); r.text = ws.slice(k).join(' ') }
  }
  c.dur = d; retune(c); retune(r)
  c.keys = dedupe(c.keys.filter(k => k.t <= d + EPS)); r.keys = dedupe(r.keys.filter(k => k.t >= -EPS))
  c.volKeys = dedupe(c.volKeys.filter(k => k.t <= d + EPS)); r.volKeys = dedupe(r.volKeys.filter(k => k.t >= -EPS))
  c.fadeOut = 0; r.fadeIn = 0
  c.animOut.id = 'none'; r.animIn.id = 'none'
  delete r.trans
  p.clips.splice(p.clips.findIndex(x => x.id === id) + 1, 0, r)
  if (isMain(p, c)) relayout(p)
  return r.id
}
function dedupe<K extends { t: number }>(ks: K[]): K[] {
  const s = [...ks].sort((a, b) => a.t - b.t)
  return s.filter((k, i) => i === 0 || k.t - s[i - 1].t > 0.005)
}

export function canJoin(p: Project, a?: Clip, b?: Clip) {
  if (!a || !b || a.type !== b.type || a.trackId !== b.trackId) return false
  if (Math.abs(end(a) - b.start) > 0.05) return a.caption && b.caption ? b.start - end(a) < 2 : false
  if (a.type === 'text') return !!a.caption && !!b.caption
  if (a.type === 'effect') return a.effect!.id === b.effect!.id
  if (a.assetId !== b.assetId || !!a.ramp !== !!b.ramp || (a.ramp ? JSON.stringify(a.ramp) !== JSON.stringify(b.ramp) : a.speed !== b.speed)) return false
  return a.type === 'image' || Math.abs(a.in + a.dur * a.speed - b.in) < 0.05
}
export const nextOnTrack = (p: Project, c: Clip) => trackClips(p, c.trackId).find(o => o.start > c.start + EPS)
/** Junta o clipe com o seguinte (o inverso de dividir). */
export function joinNext(p: Project, id: string) {
  const a = getClip(p, id); const b = a && nextOnTrack(p, a)
  if (!a || !b || !canJoin(p, a, b)) return false
  const before = mainPositions(p)
  const off = b.start - a.start
  if (a.caption) {
    if (a.words && b.words) a.words = [...a.words, ...b.words.map(w => ({ ...w, t0: w.t0 + off, t1: w.t1 + off }))]
    else delete a.words
    a.text = `${a.text} ${b.text}`.replace(/\s+/g, ' ')
  }
  a.keys = dedupe([...a.keys, ...b.keys.map(k => ({ ...k, t: k.t + off }))])
  a.volKeys = dedupe([...a.volKeys, ...b.volKeys.map(k => ({ ...k, t: k.t + off }))])
  a.dur = end(b) - a.start; retune(a); a.fadeOut = b.fadeOut; a.animOut = b.animOut
  p.clips = p.clips.filter(c => c.id !== b.id)
  if (isMain(p, a)) relayout(p, before)
  return true
}

/** Apara uma borda. `t` é o novo instante da borda na linha do tempo. */
export function trimClip(p: Project, id: string, edge: 'l' | 'r', t: number) {
  const c = getClip(p, id); if (!c) return
  const a = getAsset(p, c.assetId)
  const before = mainPositions(p)
  const sib = trackClips(p, c.trackId).filter(o => o.id !== id)
  if (edge === 'l') {
    let d = Math.min(t - c.start, c.dur - MIN_DUR)
    if (isTimed(c)) d = Math.max(d, outAt(c, 0))
    if (!isMain(p, c)) {
      const prev = sib.filter(o => o.start < c.start).at(-1)
      d = Math.max(d, (prev ? end(prev) : 0) - c.start)
    }
    if (isTimed(c)) c.in = Math.max(0, sourceTime(c, c.start + d))
    c.dur -= d; retune(c)
    if (!isMain(p, c)) c.start += d
    shiftKeys(c, d)
  } else {
    let dur = Math.max(MIN_DUR, t - c.start)
    if (isTimed(c) && a) dur = Math.min(dur, outAt(c, a.dur))
    if (!isMain(p, c)) { const nx = sib.find(o => o.start > c.start); if (nx) dur = Math.min(dur, nx.start - c.start) }
    c.dur = Math.max(MIN_DUR, dur); retune(c)
  }
  clampFades(c)
  if (isMain(p, c)) relayout(p, before)
}
export function clampFades(c: Clip) {
  c.fadeIn = Math.min(c.fadeIn, c.dur); c.fadeOut = Math.min(c.fadeOut, c.dur - c.fadeIn)
}

/** Move para outra posição e/ou trilha. */
export function moveClip(p: Project, id: string, start: number, trackId: string) {
  const c = getClip(p, id); const target = p.tracks.find(t => t.id === trackId)
  if (!c || !target) return
  const before = mainPositions(p)
  const wasMain = isMain(p, c)
  if (target.kind === 'main') {
    if (c.type !== 'video' && c.type !== 'image') return
    const rest = mainClips(p).filter(o => o.id !== id)
    let idx = rest.length, acc = 0
    const mid = start + c.dur / 2
    for (let i = 0; i < rest.length; i++) { if (mid < acc + rest[i].dur / 2) { idx = i; break } acc += rest[i].dur - (rest[i].trans?.dur ?? 0) }
    if (!wasMain) { c.tf = { ...c.tf, x: 0, y: 0, scale: 1 }; c.keys = [] }
    p.clips = p.clips.filter(o => o.id !== id)
    c.trackId = target.id
    spliceMain(p, idx, [c])
    relayout(p, before, [id])
    return
  }
  if (kindFor(c.type) !== target.kind || target.locked) return
  if (wasMain) { delete c.trans; c.tf = { ...c.tf, scale: 0.5 } }
  c.start = Math.max(0, start)
  c.trackId = target.id
  if (overlaps(p, c, target.id, c.start)) {
    // tenta encostar no vizinho; se não couber, usa outra trilha
    const sib = trackClips(p, target.id).filter(o => o.id !== id)
    const opts = sib.flatMap(o => [end(o), o.start - c.dur]).filter(s => s >= 0 && !overlaps(p, c, target.id, s)).sort((a, b) => Math.abs(a - start) - Math.abs(b - start))
    if (opts.length && Math.abs(opts[0] - start) < Math.max(0.6, c.dur * 0.5)) c.start = opts[0]
    else placeOnFreeTrack(p, c)
  }
  if (wasMain) relayout(p, before, [id])
}
export function deleteClips(p: Project, ids: string[]) {
  const before = mainPositions(p)
  p.clips = p.clips.filter(c => !ids.includes(c.id))
  relayout(p, before)
  pruneTracks(p)
}
export function duplicateClip(p: Project, id: string): string | null {
  const c = getClip(p, id); if (!c) return null
  const n = clone(c); n.id = uid(); delete n.trans
  if (isMain(p, c)) {
    const before = mainPositions(p)
    p.clips.splice(p.clips.indexOf(c) + 1, 0, n)
    relayout(p, before)
  } else {
    n.start = end(c)
    p.clips.push(n)
    if (overlaps(p, n, n.trackId, n.start)) placeOnFreeTrack(p, n)
  }
  return n.id
}
export function setSpeed(p: Project, id: string, speed: number) {
  const c = getClip(p, id); if (!c || !isTimed(c)) return
  const before = mainPositions(p)
  speed = Math.min(16, Math.max(0.1, speed))
  const k = c.speed / speed
  c.dur *= k; c.speed = speed
  if (c.ramp) c.ramp = c.ramp.map(([s, v]) => [s, Math.min(VMAX, Math.max(VMIN, v / k))]), c.dur = span(c.ramp, c.in, c.in + c.dur * speed), retune(c)
  c.keys.forEach(x => (x.t *= k)); c.volKeys.forEach(x => (x.t *= k))
  clampFades(c)
  if (isMain(p, c)) relayout(p, before)
  else if (overlaps(p, c, c.trackId, c.start)) placeOnFreeTrack(p, c)
}
/** Aplica uma curva de velocidade ao trecho usado; `shape` em frações do trecho. Sem `shape`, volta à velocidade constante. */
export function setRamp(p: Project, id: string, shape: Ramp | null) {
  const c = getClip(p, id); if (!c || !isTimed(c)) return
  if (!shape) { if (c.ramp) { const len = c.dur * c.speed; delete c.ramp; c.speed = 1; resize(p, c, len) } return }
  const len = c.dur * c.speed
  c.ramp = shape.map(([x, v]) => [c.in + x * len, Math.min(VMAX, Math.max(VMIN, v))]); resize(p, c, span(c.ramp, c.in, c.in + len)); c.speed = len / c.dur
}
/** A curva atual de volta em frações do trecho usado. */
export function rampShape(c: Clip): Ramp | null {
  if (!c.ramp) return null
  const len = c.dur * c.speed, r = c.ramp, x = (s: number) => (s - c.in) / len
  return [[0, speedAtSrc(r, c.in)], ...r.filter(([s]) => x(s) > 1e-4 && x(s) < 1 - 1e-4).map(([s, v]) => [x(s), v] as [number, number]), [1, speedAtSrc(r, c.in + len)]]
}
function resize(p: Project, c: Clip, dur: number) {
  const before = mainPositions(p), k = dur / c.dur
  c.dur = dur; c.keys.forEach(x => (x.t *= k)); c.volKeys.forEach(x => (x.t *= k)); clampFades(c)
  if (isMain(p, c)) relayout(p, before); else if (overlaps(p, c, c.trackId, c.start)) placeOnFreeTrack(p, c)
}
/** Separa o som do vídeo em um clipe de áudio próprio e silencia o vídeo. */
export function extractAudio(p: Project, id: string): string | null {
  const c = getClip(p, id); if (!c || c.type !== 'video' || !hasAudio(p, c)) return null
  const a = newClip('audio', { ...clone(c), id: uid(), type: 'audio', name: `Som de ${c.name}`, keys: [], muted: false })
  delete a.trans
  addLayer(p, a, c.start)
  c.muted = true
  return a.id
}
/** Insere uma imagem estática no meio do clipe. */
export function insertFreeze(p: Project, id: string, t: number, imageAssetId: string, dur: number): string | null {
  const c = getClip(p, id); if (!c) return null
  const before = mainPositions(p)
  const img = newClip('image', { ...clone(c), id: uid(), type: 'image', ramp: undefined, matte: undefined, name: 'Quadro congelado', assetId: imageAssetId, dur, in: 0, speed: 1, keys: [], volKeys: [], fadeIn: 0, fadeOut: 0 })
  img.tf = transformAt(c, Math.min(c.dur, Math.max(0, t - c.start)))
  img.animIn.id = img.animOut.id = 'none'
  delete img.trans; delete img.reversed; delete img.denoise
  const right = splitClip(p, id, t)
  const at = p.clips.findIndex(x => x.id === (right ?? id))
  const atEnd = !right && t > c.start + c.dur / 2
  if (isMain(p, c)) { p.clips.splice(atEnd ? at + 1 : at, 0, img); relayout(p, before, [img.id]) }
  else {
    img.start = right || atEnd ? t : c.start
    for (const o of trackClips(p, c.trackId)) if (o.start >= img.start - EPS) o.start += dur
    p.clips.push(img)
  }
  return img.id
}
export function moveTrack(p: Project, id: string, dir: -1 | 1) {
  const i = p.tracks.findIndex(t => t.id === id), j = i + dir
  if (i < 1 || j < 1 || j >= p.tracks.length) return
  ;[p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]]
}

/* ---------- animação ---------- */
export const ease = (k: number, e: Ease) => e === 'in' ? k * k : e === 'out' ? 1 - (1 - k) * (1 - k) : e === 'inout' ? k * k * (3 - 2 * k) : k
const FIELDS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const
export function transformAt(c: Clip, t: number): Transform {
  if (!c.keys.length) return { ...c.tf }
  const ks = c.keys.length > 1 ? [...c.keys].sort((a, b) => a.t - b.t) : c.keys
  if (t <= ks[0].t) return pick(ks[0])
  for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) {
    const a = ks[i - 1], b = ks[i], k = ease((t - a.t) / Math.max(1e-6, b.t - a.t), a.ease)
    const o = {} as Transform
    for (const f of FIELDS) o[f] = a[f] + (b[f] - a[f]) * k
    return o
  }
  return pick(ks[ks.length - 1])
}
const pick = (k: Transform): Transform => ({ x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, opacity: k.opacity })
export const keyNear = (c: Clip, t: number, tol = 0.04) => c.keys.find(k => Math.abs(k.t - t) <= tol)
/** Altera a transformação; com keyframes ativos grava no instante atual. */
export function setTransform(c: Clip, patch: Partial<Transform>, t: number) {
  if (!c.keys.length) { Object.assign(c.tf, patch); return }
  t = Math.min(c.dur, Math.max(0, t))
  const k = keyNear(c, t)
  if (k) Object.assign(k, patch)
  else { const n: Keyframe = { ...transformAt(c, t), ...patch, t, ease: 'inout' }; c.keys.push(n); c.keys.sort((a, b) => a.t - b.t) }
}
export function volumeKeyAt(c: Clip, t: number) {
  const ks = c.volKeys
  if (!ks.length) return 1
  if (t <= ks[0].t) return ks[0].v
  for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) return ks[i - 1].v + (ks[i].v - ks[i - 1].v) * (t - ks[i - 1].t) / Math.max(1e-6, ks[i].t - ks[i - 1].t)
  return ks[ks.length - 1].v
}
export function gainAt(c: Clip, t: number) {
  if (t < 0 || t > c.dur) return 0
  let g = c.volume * volumeKeyAt(c, t)
  if (c.fadeIn > 0 && t < c.fadeIn) g *= t / c.fadeIn
  if (c.fadeOut > 0 && t > c.dur - c.fadeOut) g *= (c.dur - t) / c.fadeOut
  return g
}

/* ---------- cortes por trechos e grupos de clipes ---------- */
export type Range = [number, number]
/** Une trechos próximos e descarta sobras curtas demais para virar clipe. `rs` em segundos relativos ao clipe. */
export function tidyRanges(rs: Range[], dur: number, keep = MIN_DUR): Range[] {
  const s = rs.map(([a, b]) => [Math.max(0, a), Math.min(dur, b)] as Range).filter(([a, b]) => b - a >= MIN_DUR).sort((x, y) => x[0] - y[0]), out: Range[] = []
  for (const r of s) { const l = out.at(-1); if (l && r[0] - l[1] < keep) l[1] = Math.max(l[1], r[1]); else out.push([...r]) }
  if (out.length && out[0][0] < keep) out[0][0] = 0
  if (out.length && dur - out.at(-1)![1] < keep) out.at(-1)![1] = dur
  return out
}
/** Clipes que são o mesmo som/imagem em sincronia com `c` (som separado do vídeo, por exemplo). */
export const twins = (p: Project, c: Clip) => p.clips.filter(o => o.id !== c.id && !isMain(p, o) && isTimed(o) && o.assetId === c.assetId && (c.ramp ? JSON.stringify(o.ramp) === JSON.stringify(c.ramp) && Math.abs(sourceTime(o, o.start) - sourceTime(c, o.start)) < 0.03 : !o.ramp && Math.abs(o.speed - c.speed) < 1e-6 && Math.abs((o.start - o.in / o.speed) - (c.start - c.in / c.speed)) < 0.03))
/** Retira trechos de um clipe e fecha os espaços. Legendas, camadas e marcadores acompanham. Retorna quantos trechos saíram. */
export function cutRanges(p: Project, id: string, ranges: Range[]): number {
  const c = getClip(p, id); if (!c) return 0
  const rs = tidyRanges(ranges, c.dur); if (!rs.length || (rs.length === 1 && rs[0][0] === 0 && rs[0][1] === c.dur)) return 0
  const t0 = c.start, t1 = end(c), main = isMain(p, c), abs = rs.map(([a, b]) => [a + t0, b + t0] as Range), linked = main ? twins(p, c) : [], trans = c.trans
  const map = (t: number) => abs.reduce((n, [a, b]) => n - Math.max(0, Math.min(t, b) - a), t)
  const carve = (x: Clip) => {
    const gone: string[] = []; let cur = x.id
    for (const [a, b] of abs) {
      const k = getClip(p, cur)!; if (b <= k.start + EPS || a >= end(k) - EPS) continue
      let mid = cur
      if (a > k.start + EPS) { const r = splitClip(p, cur, a); if (!r) continue; mid = r }
      const m = getClip(p, mid)!
      if (b < end(m) - EPS) { const r = splitClip(p, mid, b); if (r) cur = r } else cur = mid
      gone.push(mid); if (cur === mid) break
    }
    p.clips = p.clips.filter(o => !gone.includes(o.id))
  }
  const others = p.clips.filter(o => o.id !== c.id && !isMain(p, o) && !linked.includes(o)).map(o => ({ id: o.id, start: o.start, end: end(o) }))
  const track = c.trackId, before = new Set(p.clips.map(o => o.id))
  // enquanto divide, a trilha principal não se move: nada saiu ainda
  carve(c); const parts = p.clips.filter(o => o.trackId === track && (o.id === id || !before.has(o.id)) && o.start >= t0 - EPS && end(o) <= t1 + EPS)
  for (const l of linked) { const seen = new Set(p.clips.map(o => o.id)); carve(l); for (const o of p.clips) if (o.id === l.id || !seen.has(o.id)) o.start = map(o.start) }
  if (main) {
    if (trans && parts.length) { parts[0].trans = trans }
    relayout(p)
    for (const o of others) {
      const x = getClip(p, o.id); if (!x) continue
      if (x.caption) { const ns = map(o.start), ne = map(o.end); if (ne - ns < 0.08) { p.clips = p.clips.filter(q => q.id !== x.id); continue } if (x.words) x.words = x.words.map(w => ({ ...w, t0: map(o.start + w.t0) - ns, t1: map(o.start + w.t1) - ns })); x.start = ns; x.dur = ne - ns }
      else if (p.anchor && x.start >= 0.05) x.start = map(o.start)
    }
    for (const o of others) { const x = getClip(p, o.id); if (x && overlaps(p, x, x.trackId, x.start)) placeOnFreeTrack(p, x) }
    p.markers?.forEach(m => { m.t = map(m.t) })
  } else for (const o of parts) o.start = map(o.start)
  pruneTracks(p)
  return rs.length
}
/** Divide um clipe em vários instantes (segundos relativos ao clipe). Retorna os ids das partes. */
export function splitMany(p: Project, id: string, times: number[]): string[] {
  const c = getClip(p, id); if (!c) return []
  const t0 = c.start, ids = [id]; let cur = id
  for (const t of [...times].sort((a, b) => a - b)) { const r = splitClip(p, cur, t0 + t); if (r) { ids.push(r); cur = r } }
  return ids
}
/** Move vários clipes livres juntos, mantendo a distância entre eles. */
export function shiftClips(p: Project, ids: string[], delta: number) {
  const cs = p.clips.filter(c => ids.includes(c.id) && !isMain(p, c) && !p.tracks.find(t => t.id === c.trackId)?.locked); if (!cs.length) return
  delta = Math.max(delta, -Math.min(...cs.map(c => c.start)))
  cs.forEach(c => { c.start += delta })
  for (const c of cs) if (p.clips.some(o => !cs.includes(o) && o.trackId === c.trackId && c.start < end(o) - EPS && end(c) > o.start + EPS)) placeOnFreeTrack(p, c)
}
/** Leva vários clipes da trilha principal, em bloco, para antes da posição `idx` entre os demais. */
export function moveMainBlock(p: Project, ids: string[], idx: number) {
  const before = mainPositions(p), main = mainClips(p), block = main.filter(c => ids.includes(c.id)), rest = main.filter(c => !ids.includes(c.id))
  rest.splice(idx, 0, ...block); p.clips = [...rest, ...p.clips.filter(c => !isMain(p, c))]; relayout(p, before, ids)
}
/** Cola cópias a partir do instante t. Clipes da trilha principal entram nela em sequência. */
export function pasteClips(p: Project, src: Clip[], t: number, afterMain?: string): string[] {
  const cs = src.map(c => { const n = clone(c); n.id = uid(); return n }), main = cs.filter((_, i) => src[i].trackId === p.tracks[0].id), free = cs.filter(c => !main.includes(c)), t0 = Math.min(...src.map(c => c.start))
  main.forEach(c => { delete c.trans })
  if (main.length) {
    const before = mainPositions(p), at = afterMain ? mainClips(p).findIndex(c => c.id === afterMain) + 1 : -1
    if (at > 0) { spliceMain(p, at, main); relayout(p, before, main.map(c => c.id)) } else insertMain(p, main, t)
    t = main[0].start - Math.max(0, src.find(c => c.trackId === p.tracks[0].id)!.start - t0)
  }
  for (const c of free) addLayer(p, c, t + c.start - t0, c.trackId)
  return cs.map(c => c.id)
}
