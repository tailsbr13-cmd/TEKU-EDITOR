/** Peças que todas as ações usam: projeto aberto, seleção, avisos e edição do clipe atual. */
import type { Clip, Project } from '../../core/types'
import * as T from '../../core/timeline'
import { clock, commit, isLocked, lockedMsg, st, toast } from '../store'

/** Projeto aberto. */
export const P = () => st().project!
export const selected = () => T.getClip(P(), st().sel)
export const select = (id: string | null, tool: string | null = null) => { if (!id || T.getClip(P(), id)) st().set({ sel: id, tool, sheet: null, multi: [] }) }
/** Avisa e interrompe quando algum dos clipes está em trilha bloqueada. */
export const stuck = (...l: (string | null | undefined)[]) => { const x = l.some(id => isLocked(P(), id)); if (x) toast(lockedMsg, 'erro'); return x }
export const mainLocked = () => { const x = P().tracks[0].locked; if (x) toast('A trilha principal está bloqueada. Desbloqueie para adicionar clipes.', 'erro'); return x }
/** Avisa quantas legendas saíram junto com o trecho do vídeo. */
export function captionNote(before: Project, own: string[] = []) { const n = before.clips.filter(c => c.caption && !own.includes(c.id) && !T.getClip(P(), c.id)).length; if (n) toast(n > 1 ? `${n} legendas desse trecho saíram junto. Desfazer traz de volta.` : 'A legenda desse trecho saiu junto. Desfazer traz de volta.') }
export const at = () => T.snapFrame(clock.t, P().fps)
export function pickFiles(accept: string, multiple = true) {
  return new Promise<File[]>(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'
    document.body.append(i)
    const end = (f: File[]) => { i.remove(); res(f) }
    i.onchange = () => end([...(i.files ?? [])]); i.addEventListener('cancel', () => end([])); i.click()
  })
}
export function edit(fn: (c: Clip, p: Project) => void, key = '') { const id = st().sel; if (id) commit(p => { const c = T.getClip(p, id); if (c) fn(c, p) }, key && key + id) }
/** Clipes selecionados: o grupo, ou só o clipe atual. */
export const ids = () => { const s = st(); return s.multi.length ? s.multi : s.sel ? [s.sel] : [] }
export function selectMany(list: string[]) { list = list.filter(id => T.getClip(P(), id)); st().set({ sel: list.at(-1) ?? null, multi: list.length > 1 ? list : [], tool: null, sheet: null }) }
export function editMany(fn: (c: Clip, p: Project) => void, key = '') { const l = ids(); commit(p => { for (const id of l) { const c = T.getClip(p, id); if (c) fn(c, p) } }, key && key + l.length + l[0]) }
