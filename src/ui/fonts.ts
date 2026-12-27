import '@fontsource-variable/archivo/index.css'
import '@fontsource/anton/latin-400.css'
import '@fontsource/bebas-neue/latin-400.css'
import '@fontsource/bangers/latin-400.css'
import '@fontsource/caveat/latin-400.css'
import '@fontsource/caveat/latin-700.css'
import '@fontsource/pacifico/latin-400.css'
import '@fontsource/permanent-marker/latin-400.css'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-700.css'
import '@fontsource/montserrat/latin-400.css'
import '@fontsource/montserrat/latin-700.css'
import '@fontsource/oswald/latin-400.css'
import '@fontsource/oswald/latin-700.css'
import '@fontsource/playfair-display/latin-400.css'
import '@fontsource/playfair-display/latin-700.css'
import '@fontsource/righteous/latin-400.css'
import '@fontsource/roboto-slab/latin-400.css'
import '@fontsource/roboto-slab/latin-700.css'
import '@fontsource/press-start-2p/latin-400.css'
import '@fontsource/lobster/latin-400.css'
import type { Project } from '../core/types'
import { getAsset } from '../core/timeline'
import { assetBlob } from '../media/assets'
import { clearTextCache } from '../engine/text'

export const FONTS = ['Archivo Variable', 'Montserrat', 'Poppins', 'Oswald', 'Anton', 'Bebas Neue', 'Righteous', 'Bangers', 'Roboto Slab', 'Playfair Display', 'Lobster', 'Pacifico', 'Caveat', 'Permanent Marker', 'Press Start 2P']
export const fontLabel = (f: string) => f.replace(' Variable', '')
const custom = new Set<string>()
/** Carrega as fontes usadas no projeto antes de desenhar textos. */
export async function loadFonts(p: Project) {
  for (const f of p.fonts) {
    if (custom.has(f.assetId)) continue
    const a = getAsset(p, f.assetId); if (!a) continue
    try { const ff = new FontFace(f.family, await (await assetBlob(a)).arrayBuffer()); await ff.load(); document.fonts.add(ff); custom.add(f.assetId) } catch (e) { console.warn('fonte', f.family, e) }
  }
  const need = new Map<string, string>()
  for (const c of p.clips) if (c.style) { const k = `${c.style.italic ? 'italic ' : ''}${c.style.bold ? 700 : 400} 40px "${c.style.font}"`; need.set(k, (need.get(k) ?? '') + c.text + (c.text ?? '').toUpperCase()) }
  const before = [...need].every(([k, t]) => document.fonts.check(k, t))
  await Promise.all([...need].map(([k, t]) => document.fonts.load(k, [...new Set(t)].join('')).catch(() => [])))
  if (!before) clearTextCache()
  return !before
}
