import '@fontsource-variable/archivo/index.css'
import type { Project } from '../core/types'
import { getAsset } from '../core/timeline'
import { assetBlob } from '../media/assets'
import { clearTextCache, weightOf } from '../engine/text'
import list from './fontlist.json'

export interface FontDef { f: string; c: string; w: number[]; s: string; v: number }
export const FONTS = list as FontDef[]
export const FONT_GROUPS = [['legenda', 'Legendas'], ['impacto', 'Impacto'], ['moderna', 'Modernas'], ['pro', 'Profissionais'], ['divertida', 'Divertidas'], ['mao', 'Manuscritas'], ['jogo', 'Jogos e retrô']] as const
export const fontDef = (f: string) => FONTS.find(x => x.f === f)
export const fontLabel = (f: string) => f === 'Arimo' ? 'Arimo (tipo Arial)' : f.replace(' Variable', '')
/** O peso mais próximo que a fonte oferece. */
export const nearWeight = (f: string, w: number) => { const l = fontDef(f)?.w; return l ? l.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a) : w >= 600 ? 700 : 400 }
export const WEIGHTS: Record<number, string> = { 100: 'Finíssima', 200: 'Extrafina', 300: 'Fina', 400: 'Normal', 500: 'Média', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extranegrito', 900: 'Preta' }
// só registra: cada arquivo é lido quando a fonte aparece na tela ou em um texto
for (const { f, s, v, w } of FONTS) if (s) for (const x of v ? [0] : w) document.fonts.add(new FontFace(f, `url(/fonts/${s}${v ? '' : '-' + x}.woff2) format("woff2")`, { weight: v ? (w.length > 1 ? `${w[0]} ${w.at(-1)}` : `${w[0]}`) : String(x), display: 'swap' }))

const custom = new Set<string>()
/** Carrega as fontes usadas no projeto antes de desenhar textos. */
export async function loadFonts(p: Project) {
  for (const f of p.fonts) {
    if (custom.has(f.assetId)) continue
    const a = getAsset(p, f.assetId); if (!a) continue
    try { const ff = new FontFace(f.family, await (await assetBlob(a)).arrayBuffer()); await ff.load(); document.fonts.add(ff); custom.add(f.assetId) } catch (e) { console.warn('fonte', f.family, e) }
  }
  const need = new Map<string, string>()
  for (const c of p.clips) if (c.style) { const k = `${c.style.italic ? 'italic ' : ''}${weightOf(c.style)} 40px "${c.style.font}"`; need.set(k, (need.get(k) ?? '') + c.text + (c.text ?? '').toUpperCase()) }
  const before = [...need].every(([k, t]) => document.fonts.check(k, t))
  await Promise.all([...need].map(([k, t]) => document.fonts.load(k, [...new Set(t)].join('')).catch(() => [])))
  if (!before) clearTextCache()
  return !before
}
