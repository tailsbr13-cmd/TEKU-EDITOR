import { create } from 'zustand'
import { enablePatches, produce, setAutoFreeze } from 'immer'
import type { Project } from '../core/types'
import { getClip, projectDur, syncLinks } from '../core/timeline'
import { Player } from '../engine/player'
import { put, del, pushVersion, saveProject } from '../media/db'
import { background, ensureVisuals } from '../media/assets'
import { loadFonts } from './fonts'
import { mattes } from '../engine/matte'
import type { SaveResult } from '../media/platform'
enablePatches(); setAutoFreeze(true)

export interface Job { title: string; step: string; k: number; error?: string; cancel?: () => void; retry?: () => void }
export interface Toast { id: number; text: string; kind: 'ok' | 'erro'; action?: SaveResult }
export type Sheet = null | 'media' | 'audio' | 'layer' | 'effect' | 'record' | 'captions' | 'settings' | 'export' | 'keys' | 'side' | 'prefs' | 'about' | 'art' | 'sounds' | 'template'
interface S {
  project: Project | null; past: Project[]; future: Project[]
  /** `sel` é o clipe principal; `multi` traz o grupo quando há mais de um */
  sel: string | null; multi: string[]; picking: boolean
  /** trechos mostrados na linha do tempo antes de confirmar um corte */
  preview: { id: string; ranges: [number, number][]; cuts: number[] } | null; tool: string | null; sheet: Sheet
  playing: boolean; pps: number; job: Job | null; toasts: Toast[]; missing: string[]; saved: boolean
  set(p: Partial<S>): void
}
export const useStore = create<S>(set => ({
  project: null, past: [], future: [], sel: null, multi: [], picking: false, preview: null, tool: null, sheet: null, playing: false, pps: 60, job: null, toasts: [], missing: [], saved: true,
  set,
}))
export const st = () => useStore.getState()
/** Relógio separado do estado para não redesenhar a interface a cada quadro. */
export const clock = { t: 0, subs: new Set<(t: number) => void>() }
export const player = new Player(() => st().project)
player.onTime = t => { clock.t = t; clock.subs.forEach(f => f(t)) }
mattes.changed = () => player.invalidate()
background.busy = () => player.playing
player.onState = playing => st().set({ playing })
player.onError = m => toast(m, 'erro')

let tid = 0
export function toast(text: string, kind: Toast['kind'] = 'ok', action?: SaveResult) {
  const id = ++tid; st().set({ toasts: [...st().toasts.slice(-1), { id, text, kind, action }] })
  setTimeout(() => dropToast(id), action ? 12000 : kind === 'erro' ? 8000 : 3500)
}
export const dropToast = (id: number) => st().set({ toasts: st().toasts.filter(t => t.id !== id) })

/* ---------- edição, desfazer e salvamento ---------- */
let lastKey = '', lastAt = 0
const alerted = (text: string) => { if (!st().toasts.some(t => t.text === text)) toast(text, 'erro') }
export const lockedMsg = 'A trilha está bloqueada. Desbloqueie para editar.'
/** Este clipe está em uma trilha bloqueada? */
export const isLocked = (p: Project, id?: string | null) => { const c = getClip(p, id); return !!c && !!p.tracks.find(t => t.id === c.trackId)?.locked }
/**
 * Protege trilhas bloqueadas de qualquer edição, venha ela do painel, do teclado ou da linha do tempo.
 * Acompanhar o vídeo continua permitido: só a posição muda, por causa de uma edição na trilha principal.
 */
function breaksLock(a: Project, b: Project) {
  const s = st(), sel = new Set(s.multi.length ? s.multi : s.sel ? [s.sel] : []), after = new Map(b.clips.map(c => [c.id, c])), main = a.tracks[0].id
  const mainOf = (p: Project) => p.clips.filter(c => c.trackId === main), ma = mainOf(a), mb = mainOf(b), still = ma.length === mb.length && ma.every((c, i) => c === mb[i])
  return a.tracks.some(t => {
    if (!t.locked || b.tracks.find(x => x.id === t.id)?.locked === false) return false
    const l = a.clips.filter(c => c.trackId === t.id), had = new Set(l.map(c => c.id))
    if (b.clips.some(c => c.trackId === t.id && !had.has(c.id))) return true
    if (t.id === main && l.some((c, i) => mb[i]?.id !== c.id)) return true
    return l.some(c => {
      const n = after.get(c.id); if (!n) return true
      if (n === c || !(t.id === main || sel.has(c.id))) return false
      return (Object.keys({ ...c, ...n }) as (keyof typeof c)[]).some(k => c[k] !== n[k] && !(k === 'start' && !still))
    })
  })
}
/**
 * Aplica uma alteração. Alterações seguidas com a mesma `key` viram um único passo de desfazer. Com `whole`, o gesto é
 * refeito sempre a partir do estado em que começou: ir e voltar com o dedo não deixa restos pelo caminho.
 */
export function commit(fn: (p: Project) => void, key = '', whole = false): boolean {
  const s = st(); if (!s.project) return false
  const now = Date.now(), merge = key !== '' && key === lastKey && now - lastAt < (whole ? 10000 : 900), base = merge && whole ? s.past.at(-1) ?? s.project : s.project
  let loose = 0; const next = produce(base, d => { fn(d as Project); loose = syncLinks(d as Project, base) })
  if (next === s.project) return true
  if (base.tracks.some(t => t.locked) && breaksLock(base, next)) { alerted(lockedMsg); return false }
  lastKey = key; lastAt = now
  s.set({ project: next, past: merge ? s.past : [...s.past, s.project].slice(-200), future: [] })
  after(next); if (loose) toast('O som foi desligado do vídeo e agora se move sozinho.'); return true
}
/** Troca o arquivo de uma mídia em todo o histórico, para o Desfazer não trazer de volta o endereço antigo. */
export function rewrite(fn: (p: Project) => void) {
  const s = st(); if (!s.project) return; const f = (p: Project) => produce(p, d => { fn(d as Project) })
  lastKey = ''; s.set({ project: f(s.project), past: s.past.map(f), future: s.future.map(f) }); after(st().project!)
}
export const endGesture = () => { lastKey = '' }
function after(p: Project) {
  const s = st()
  if (s.multi.length) { const m = s.multi.filter(id => getClip(p, id)); if (m.length !== s.multi.length) s.set({ multi: m.length > 1 ? m : [], sel: m.at(-1) ?? null }) }
  if (s.sel && !getClip(p, s.sel)) s.set({ sel: null, tool: null })
  if (player.time > projectDur(p)) player.seek(projectDur(p))
  p.assets.forEach(a => { if (!/^font\/|x-cube|x-teku/.test(a.mime)) ensureVisuals(a) })
  void loadFonts(p).then(ch => { if (ch) player.invalidate() })
  if (p.luts?.length) void import('./actions').then(a => a.loadLuts(p)).then(ch => { if (ch) player.invalidate() })
  player.invalidate(); scheduleSave()
}
export function undo() { const s = st(), p = s.past.at(-1); if (!p || !s.project) return; lastKey = ''; s.set({ project: p, past: s.past.slice(0, -1), future: [s.project, ...s.future] }); after(p) }
/** Volta ou avança vários passos de uma vez pelo histórico. */
export function jump(n: number) { for (let i = 0; i < Math.abs(n); i++) if (n < 0) undo(); else redo() }
/** Descreve em português o que mudou entre dois estados do projeto. */
export function describe(a: Project, b: Project): string {
  const kind = { video: 'vídeo', image: 'imagem', audio: 'áudio', text: 'texto', effect: 'efeito' }, name = (c: Project['clips'][number]) => (c.caption ? 'legenda' : kind[c.type])
  const add = b.clips.filter(c => !a.clips.some(x => x.id === c.id)); let del = a.clips.filter(c => !b.clips.some(x => x.id === c.id))
  // legendas que saíram junto com um trecho do vídeo não são a ação principal
  if (del.some(c => !c.caption)) del = del.filter(c => !c.caption); else if (del.length && b.clips.some(c => { const o = !c.caption && a.clips.find(x => x.id === c.id); return !!o && (o.dur !== c.dur || o.in !== c.in) })) del = []
  const cutUp = add.length && add.every(c => c.assetId && a.clips.some(x => x.assetId === c.assetId))
  if (cutUp && b.clips.length > a.clips.length && Math.abs(projectDur(a) - projectDur(b)) > 0.05 && projectDur(b) < projectDur(a)) return 'Cortar silêncios'
  if (cutUp && !del.length && add.length > 1 && Math.abs(projectDur(a) - projectDur(b)) < 0.01) return `Dividir em ${add.length + 1} partes`
  if (add.length && !del.length) return add.length > 1 ? `Adicionar ${add.length} clipes` : a.clips.some(c => c.assetId && c.assetId === add[0].assetId) ? `Dividir ou duplicar ${name(add[0])}` : `Adicionar ${name(add[0])}`
  if (del.length && !add.length) return del.length > 1 ? `Excluir ${del.length} clipes` : `Excluir ${name(del[0])}`
  if (add.length) return `Substituir ${add.length} clipes`
  if (a.markers !== b.markers && a.clips === b.clips) return 'Alterar marcadores'
  if (a.w !== b.w || a.h !== b.h) return `Mudar formato para ${b.w}×${b.h}`
  if (a.assets.length === b.assets.length && a.assets.some((x, i) => x.beats !== b.assets[i].beats)) return 'Batidas da música'
  if (a.assets.length !== b.assets.length && b.clips.every(c => a.clips.includes(c))) return 'Alterar biblioteca'
  const ch = b.clips.filter(c => a.clips.find(x => x.id === c.id) !== c)
  if (!ch.length) return a.clips.some((c, i) => b.clips[i]?.id !== c.id) ? 'Reordenar clipes' : a.tracks !== b.tracks ? 'Alterar trilhas' : 'Configurar projeto'
  const c = ch[0], o = a.clips.find(x => x.id === c.id)! as unknown as Record<string, unknown>, n = c as unknown as Record<string, unknown>
  const oa = a.assets.find(x => x.id === (o as unknown as { assetId?: string }).assetId), na = b.assets.find(x => x.id === c.assetId); if (na?.art && oa?.art && na !== oa) return 'Editar figurinha'
  const L: [string, string][] = [['text', 'Editar texto'], ['ramp', 'Curva de velocidade'], ['speed', 'Velocidade'], ['trans', 'Transição'], ['mask', 'Máscara'], ['curves', 'Curvas'], ['lut', 'LUT'], ['filter', 'Filtro'], ['adj', 'Cor e luz'], ['chroma', 'Chroma key'], ['matte', 'Remover fundo'], ['crop', 'Recorte'], ['denoise', 'Remover ruído'], ['voice', 'Melhorar voz'], ['eq', 'Equalizador'], ['volume', 'Volume'], ['volKeys', 'Volume'], ['muted', 'Silenciar'], ['fadeIn', 'Fade'], ['fadeOut', 'Fade'], ['keys', 'Keyframes'], ['animIn', 'Animação'], ['animOut', 'Animação'], ['animLoop', 'Animação'], ['style', 'Estilo do texto'], ['effect', 'Ajustar efeito'], ['blend', 'Mesclagem'], ['tf', 'Posição e tamanho'], ['in', 'Aparar'], ['dur', 'Duração'], ['trackId', 'Mover de trilha'], ['start', 'Mover']]
  return `${L.find(([k]) => o[k] !== n[k])?.[1] ?? 'Editar'}: ${ch.length > 1 ? `${ch.length} clipes` : name(c)}`
}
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
addEventListener('visibilitychange', () => { if (document.hidden) { void flush(); if (!st().job) player.pause() } else if (!st().job) void checkMissing() })
addEventListener('pagehide', () => void flush())
addEventListener('beforeunload', () => void flush())

/** Procura arquivos que saíram do lugar: ao abrir o projeto e ao voltar para o aplicativo. */
async function checkMissing() {
  const p = st().project; if (!p) return; const { assetExists } = await import('../media/assets'), missing: string[] = []
  for (const a of p.assets) if (!(await assetExists(a))) missing.push(a.id)
  if (st().project?.id === p.id && missing.join() !== st().missing.join() && missing.join() !== ignored) st().set({ missing })
}
let ignored = ''
/** "Ignorar" vale enquanto a lista de ausentes for a mesma. */
export const ignoreMissing = () => { ignored = st().missing.join(); st().set({ missing: [] }) }
export async function openProject(p: Project) {
  lastKey = ''; ignored = ''
  st().set({ project: p, past: [], future: [], sel: null, multi: [], picking: false, preview: null, tool: null, sheet: null, missing: [], saved: false })
  player.time = 0; player.onTime!(0); after(p)
  await put('kv', 'open', p.id)
  if (p.clips.length) await pushVersion(p, true)
  await checkMissing()
}
export async function closeProject() {
  player.pause(); st().set({ saved: false }); thumbAt = 0
  await flush(); await del('kv', 'open'); st().set({ project: null, sel: null, multi: [], picking: false, preview: null, tool: null, sheet: null })
}

/** Erros do sistema em português claro. */
export const plain = (e: Error) => e.name === 'QuotaExceededError' || /quota|ENOSPC|no space/i.test(e.message) ? 'Não há espaço livre suficiente neste aparelho. Libere espaço e tente de novo.' : e.name === 'NotFoundError' || /ENOENT|could not be found/i.test(e.message) ? 'Um arquivo do projeto não foi encontrado. Ele pode ter sido movido ou apagado.' : e.name === 'NotAllowedError' ? 'O sistema não deu permissão para esta ação.' : e.message || String(e)
/** Executa uma tarefa longa com progresso, cancelamento e nova tentativa. */
export async function runJob<T>(title: string, fn: (on: (step: string, k: number) => void, signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const { setBusy, tellProgress } = await import('../media/platform')
  if (st().job && !st().job!.error) { toast('Aguarde a tarefa atual terminar.', 'erro'); return }
  const ac = new AbortController(); let job: Job = { title, step: 'Iniciando', k: 0, cancel: () => ac.abort() }
  const upd = (x: Partial<Job>) => { job = { ...job, ...x }; st().set({ job }) }
  upd({}); void setBusy(true)
  let res!: (v: T | undefined) => void; const done = new Promise<T | undefined>(r => { res = r })
  try { const r = await fn((step, k) => { upd({ step, k }); tellProgress(title, step, k) }, ac.signal); st().set({ job: null }); res(r) }
  catch (e) {
    if (ac.signal.aborted || (e as Error).name === 'AbortError') { st().set({ job: null }); toast('Tarefa cancelada.'); res(undefined) }
    else {
      console.error(title, e)
      upd({ error: plain(e as Error), cancel: () => { st().set({ job: null }); res(undefined) }, retry: () => { st().set({ job: null }); void runJob(title, fn).then(res) } })
    }
  } finally { void setBusy(false) }
  return done
}
