import { create } from 'zustand'
import { enablePatches, produce, setAutoFreeze } from 'immer'
import type { Project } from '../core/types'
import { getClip, projectDur } from '../core/timeline'
import { Player } from '../engine/player'
import { put, del, pushVersion, saveProject } from '../media/db'
import { ensureVisuals } from '../media/assets'
import { loadFonts } from './fonts'
import type { SaveResult } from '../media/platform'
enablePatches(); setAutoFreeze(true)

export interface Job { title: string; step: string; k: number; error?: string; cancel?: () => void; retry?: () => void }
export interface Toast { id: number; text: string; kind: 'ok' | 'erro'; action?: SaveResult }
export type Sheet = null | 'media' | 'audio' | 'layer' | 'effect' | 'record' | 'captions' | 'settings' | 'export' | 'keys'
interface S {
  project: Project | null; past: Project[]; future: Project[]
  sel: string | null; tool: string | null; sheet: Sheet
  playing: boolean; pps: number; job: Job | null; toasts: Toast[]; missing: string[]; saved: boolean
  set(p: Partial<S>): void
}
export const useStore = create<S>(set => ({
  project: null, past: [], future: [], sel: null, tool: null, sheet: null, playing: false, pps: 60, job: null, toasts: [], missing: [], saved: true,
  set,
}))
export const st = () => useStore.getState()
/** Relógio separado do estado para não redesenhar a interface a cada quadro. */
export const clock = { t: 0, subs: new Set<(t: number) => void>() }
export const player = new Player(() => st().project)
player.onTime = t => { clock.t = t; clock.subs.forEach(f => f(t)) }
player.onState = playing => st().set({ playing })
player.onError = m => toast(m, 'erro')

let tid = 0
export function toast(text: string, kind: Toast['kind'] = 'ok', action?: SaveResult) {
  const id = ++tid; st().set({ toasts: [...st().toasts.slice(-2), { id, text, kind, action }] })
  setTimeout(() => dropToast(id), action ? 12000 : kind === 'erro' ? 8000 : 3500)
}
export const dropToast = (id: number) => st().set({ toasts: st().toasts.filter(t => t.id !== id) })

/* ---------- edição, desfazer e salvamento ---------- */
let lastKey = '', lastAt = 0
/** Aplica uma alteração. Alterações seguidas com a mesma `key` viram um único passo de desfazer. */
export function commit(fn: (p: Project) => void, key = '') {
  const s = st(); if (!s.project) return
  const next = produce(s.project, d => { fn(d as Project) })
  if (next === s.project) return
  const now = Date.now(), merge = key !== '' && key === lastKey && now - lastAt < 900
  lastKey = key; lastAt = now
  s.set({ project: next, past: merge ? s.past : [...s.past, s.project].slice(-200), future: [] })
  after(next)
}
export const endGesture = () => { lastKey = '' }
function after(p: Project) {
  const s = st()
  if (s.sel && !getClip(p, s.sel)) s.set({ sel: null, tool: null })
  if (player.time > projectDur(p)) player.seek(projectDur(p))
  p.assets.forEach(a => { if (a.kind !== 'image' || p.clips.some(c => c.assetId === a.id)) ensureVisuals(a) })
  void loadFonts(p).then(ch => { if (ch) player.invalidate() })
  player.invalidate(); scheduleSave()
}
export function undo() { const s = st(), p = s.past.at(-1); if (!p || !s.project) return; lastKey = ''; s.set({ project: p, past: s.past.slice(0, -1), future: [s.project, ...s.future] }); after(p) }
export function redo() { const s = st(), p = s.future[0]; if (!p || !s.project) return; lastKey = ''; s.set({ project: p, past: [...s.past, s.project], future: s.future.slice(1) }); after(p) }

let timer = 0, saving: Promise<void> = Promise.resolve(), thumbAt = 0
function scheduleSave() { st().set({ saved: false }); clearTimeout(timer); timer = window.setTimeout(() => void flush(), 500) }
export function flush(): Promise<void> {
  clearTimeout(timer)
  const p = st().project; if (!p || st().saved) return saving
  return (saving = saving.then(async () => {
    const snap = { ...p, updated: Date.now() }
    let thumb: Blob | undefined
    if (Date.now() - thumbAt > 15000 && !player.playing) { thumb = await makeThumb().catch(() => undefined); thumbAt = Date.now() }
    await saveProject(snap, thumb); await pushVersion(snap)
    if (st().project === p) st().set({ saved: true })
  }).catch(e => toast(`Não foi possível salvar: ${(e as Error).message}. Verifique o espaço livre.`, 'erro')))
}
async function makeThumb(): Promise<Blob | undefined> {
  const c = document.querySelector<HTMLCanvasElement>('#preview'); if (!c?.width) return
  const h = 180, w = Math.round(h * c.width / c.height), o = new OffscreenCanvas(w, h); o.getContext('2d')!.drawImage(c, 0, 0, w, h)
  return o.convertToBlob({ type: 'image/webp', quality: 0.8 })
}
addEventListener('visibilitychange', () => { if (document.hidden) { void flush(); if (!st().job) player.pause() } })
addEventListener('pagehide', () => void flush())
addEventListener('beforeunload', () => void flush())

export async function openProject(p: Project) {
  const { assetExists } = await import('../media/assets')
  lastKey = ''
  st().set({ project: p, past: [], future: [], sel: null, tool: null, sheet: null, missing: [], saved: false })
  player.time = 0; player.onTime!(0); after(p)
  await put('kv', 'open', p.id)
  if (p.clips.length) await pushVersion(p, true)
  const missing: string[] = []
  for (const a of p.assets) if (!(await assetExists(a))) missing.push(a.id)
  if (st().project?.id === p.id) st().set({ missing })
}
export async function closeProject() {
  player.pause(); st().set({ saved: false }); thumbAt = 0
  await flush(); await del('kv', 'open'); st().set({ project: null, sel: null, tool: null, sheet: null })
}

/** Executa uma tarefa longa com progresso, cancelamento e nova tentativa. */
export async function runJob<T>(title: string, fn: (on: (step: string, k: number) => void, signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const { setBusy } = await import('../media/platform')
  if (st().job && !st().job!.error) { toast('Aguarde a tarefa atual terminar.', 'erro'); return }
  const ac = new AbortController(); let job: Job = { title, step: 'Iniciando', k: 0, cancel: () => ac.abort() }
  const upd = (x: Partial<Job>) => { job = { ...job, ...x }; st().set({ job }) }
  upd({}); void setBusy(true)
  let res!: (v: T | undefined) => void; const done = new Promise<T | undefined>(r => { res = r })
  try { const r = await fn((step, k) => upd({ step, k }), ac.signal); st().set({ job: null }); res(r) }
  catch (e) {
    if (ac.signal.aborted || (e as Error).name === 'AbortError') { st().set({ job: null }); toast('Tarefa cancelada.'); res(undefined) }
    else {
      console.error(title, e)
      upd({ error: (e as Error).message || String(e), cancel: () => { st().set({ job: null }); res(undefined) }, retry: () => { st().set({ job: null }); void runJob(title, fn).then(res) } })
    }
  } finally { void setBusy(false) }
  return done
}
