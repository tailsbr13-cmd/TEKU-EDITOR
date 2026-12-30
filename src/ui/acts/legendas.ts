/** Legendas automáticas, SRT e estilo em todas. */
import type { Clip, Project } from '../../core/types'
import { newClip, style0, uid } from '../../core/factory'
import * as T from '../../core/timeline'
import { saveBlob } from '../../media/platform'
import { applyPreset } from '../../core/presets'
import { decodeText, parseSrt, toSrt } from '../../core/srt'
import { commit, isLocked, player, runJob, toast } from '../store'
import type { Grouping } from '../../ai/segment'
import type { Resume } from '../../ai/captions'
import { P, at, select, selected } from './base'

/* ---------- legendas ---------- */
const resume: Resume = { key: '', done: new Map() }
export interface CaptionOpts { clipId: string | null; model: string; language: string; grouping: Grouping; preset: string; replace: boolean }
export async function autoCaptions(o: CaptionOpts) {
  const [{ transcribe, NO_SPACE }, { buildCues }] = await Promise.all([import('../../ai/captions'), import('../../ai/segment')])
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
