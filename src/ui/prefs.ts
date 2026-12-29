import { create } from 'zustand'
import type { Adjust, Curves } from '../core/types'
import type { ExportSettings } from '../engine/exporter'
/** Preferências deste aparelho. Não fazem parte do projeto. */
export type Theme = 'escuro' | 'claro'
export type Quality = 'auto' | 'alta' | 'media' | 'baixa'
export interface MyLook { id: string; name: string; adj: Adjust; curves?: Curves; filter: { id: string; amount: number } }
export interface MyExport { name: string; s: ExportSettings }
interface Data { theme: Theme; scale: number; panelW: number; libW: number; lib: boolean; tlH: number; side: 'direita' | 'esquerda'; quality: Quality; keys: Record<string, string>; looks: MyLook[]; exports: MyExport[]; fonts: string[]; /** ferramentas fixadas no topo */ favs: string[]; /** efeitos e transições favoritos */ favFx: string[]; favTr: string[]; /** dicas já vistas */ seen: string[]; tips: boolean }
export const DEFAULTS: Data = { theme: 'escuro', scale: 1, panelW: 316, libW: 232, lib: true, tlH: 0.38, side: 'direita', quality: 'auto', keys: {}, looks: [], exports: [], fonts: [], favs: [], favFx: [], favTr: [], seen: [], tips: true }
const KEY = 'teku-preferencias'
function read(): Data { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { ...DEFAULTS } } }
export const usePrefs = create<Data>(() => read())
const themeSubs = new Set<() => void>()
export const onTheme = (f: () => void) => { themeSubs.add(f); return () => { themeSubs.delete(f) } }
function apply(d: Data) {
  const r = document.documentElement; r.dataset.theme = d.theme; r.style.setProperty('--u', `${d.scale}px`)
  r.style.setProperty('--k', String(d.scale)); r.style.setProperty('--panel-w', `${d.panelW}px`); r.style.setProperty('--lib-w', `${d.libW}px`); r.style.setProperty('--tl-h', `${d.tlH * 100}%`)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', d.theme === 'claro' ? '#e9ecf6' : '#0a0c1a')
  themeSubs.forEach(f => f())
}
export function setPrefs(p: Partial<Data>) { usePrefs.setState(p); const d = usePrefs.getState(); try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* sem espaço: vale só nesta sessão */ } apply(d) }
apply(usePrefs.getState())
