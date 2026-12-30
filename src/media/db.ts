/** Persistência em IndexedDB: projetos, versões de recuperação e dados derivados (miniaturas, formas de onda). */
import type { Project, ProjectMeta } from '../core/types'
import { projectDur } from '../core/timeline'
import { unsaved } from './platform'

let dbp: Promise<IDBDatabase> | null = null
const db = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('teku-editor', 1)
  // atualizações futuras devem apenas acrescentar armazenamentos, nunca apagar
  r.onupgradeneeded = () => { for (const s of ['projects', 'meta', 'derived', 'history', 'kv']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s) }
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
}))
const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
export async function get<T>(s: string, k: string) { return wrap<T | undefined>((await db()).transaction(s).objectStore(s).get(k)) }
export async function put(s: string, k: string, v: unknown) { await wrap((await db()).transaction(s, 'readwrite').objectStore(s).put(v, k)) }
export async function del(s: string, k: string) { await wrap((await db()).transaction(s, 'readwrite').objectStore(s).delete(k)) }
export async function all<T>(s: string) { return wrap<T[]>((await db()).transaction(s).objectStore(s).getAll()) }

export async function saveProject(p: Project, thumb?: Blob) {
  const old = await get<ProjectMeta>('meta', p.id)
  const meta: ProjectMeta = { id: p.id, name: p.name, w: p.w, h: p.h, dur: projectDur(p), created: p.created, updated: p.updated, thumb: thumb ?? old?.thumb }
  const tx = (await db()).transaction(['projects', 'meta'], 'readwrite', { durability: 'strict' })
  tx.objectStore('projects').put(p, p.id); tx.objectStore('meta').put(meta, p.id)
  await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error) })
  settle(p)
}
/** A partir daqui a limpeza encontra estes arquivos pelo projeto salvo. */
const settle = (p: Project) => p.assets.forEach(a => { if (a.path) unsaved.delete(a.path) })
export const loadProject = (id: string) => get<Project>('projects', id)
export const listProjects = async () => (await all<ProjectMeta>('meta')).sort((a, b) => b.updated - a.updated)

/** Guarda até 8 versões anteriores, com no mínimo 2 minutos entre elas. */
export interface Version { at: number; project: Project }
export async function pushVersion(p: Project, force = false) {
  const h = (await get<Version[]>('history', p.id)) ?? []
  if (!force && h.length && Date.now() - h[0].at < 120_000) return
  await put('history', p.id, [{ at: Date.now(), project: p }, ...h].slice(0, 8))
}
export const versions = async (id: string) => (await get<Version[]>('history', id)) ?? []
/* modelos do usuário: ficam juntos em uma única entrada */
export interface SavedTemplate { id: string; name: string; at: number; thumb?: Blob; project: Project }
export const templates = async () => (await get<SavedTemplate[]>('kv', 'modelos')) ?? []
export async function saveTemplate(project: Project, thumb?: Blob) { await put('kv', 'modelos', [{ id: project.id, name: project.name, at: Date.now(), thumb, project }, ...await templates()]); settle(project) }
export async function removeTemplate(id: string) { await put('kv', 'modelos', (await templates()).filter(t => t.id !== id)) }
export async function removeProject(id: string) { for (const s of ['projects', 'meta', 'history']) await del(s, id) }
