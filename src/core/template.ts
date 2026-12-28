/** Modelos: um projeto cujas mídias viram espaços a preencher. Só cálculo, sem acesso a arquivos. */
import * as T from './timeline'
import type { Asset, Clip, Project } from './types'
import { uid } from './factory'

export const swappable = (c: Clip) => c.type === 'video' || c.type === 'image'
/** Transforma um projeto em modelo. `slots`: clipes que serão trocados; os demais ficam como estão. */
export function toTemplate(src: Project, name: string, slots: Set<string>, music = true): Project {
  const p = structuredClone(src), main = p.tracks[0].id; p.id = uid(); p.name = name
  const gone = new Set(p.clips.filter(c => slots.has(c.id)).map(c => c.assetId))
  // legendas são da fala original; o som separado de um vídeo trocado também sai
  p.clips = p.clips.filter(c => slots.has(c.id) || !(c.caption || (c.type === 'audio' && (!music || gone.has(c.assetId)))))
  const l = p.clips.filter(c => slots.has(c.id) && swappable(c)).sort((a, b) => a.start - b.start || +(b.trackId === main) - +(a.trackId === main))
  l.forEach((c, i) => {
    c.slot = i; c.name = `Mídia ${i + 1}`; if (c.ramp) c.ramp = c.ramp.map(([s, v]) => [s - c.in, v]); c.in = 0
    delete c.assetId; delete c.matte; delete c.denoise; delete c.reversed; delete c.voice
    c.crop = { l: 0, t: 0, r: 0, b: 0 }; c.chroma.on = false; if (c.trackId === main) c.fit = 'cover'
  })
  const used = new Set(p.clips.flatMap(c => [c.assetId, c.denoise?.assetId, c.matte?.assetId, c.reversed?.assetId, c.lut?.assetId]).concat(p.fonts.map(f => f.assetId), (p.luts ?? []).map(x => x.assetId)))
  p.assets = p.assets.filter(a => used.has(a.id)); p.template = { slots: l.length }; T.pruneTracks(p); return p
}
/** Textos que a pessoa pode trocar ao usar o modelo, na ordem em que aparecem. */
export const templateTexts = (t: Project) => t.clips.filter(c => c.type === 'text').sort((a, b) => a.start - b.start)
/** Cria um projeto novo a partir do modelo. Com menos mídias que espaços, elas se repetem em trechos diferentes. */
export function fillTemplate(t: Project, media: Asset[], texts: Record<string, string> = {}, name = t.name): Project {
  const p = structuredClone(t), now = Date.now(); p.id = uid(); p.name = name; p.created = p.updated = now; delete p.template
  const before = T.mainPositions(p), next = new Map<string, number>()
  for (const c of p.clips.filter(c => c.slot !== undefined).sort((a, b) => a.slot! - b.slot!)) {
    const a = media.length ? media[c.slot! % media.length] : undefined; delete c.slot; if (!a) continue
    c.type = a.kind === 'image' ? 'image' : 'video'; c.assetId = a.id; c.name = a.name
    if (a.kind === 'image') { delete c.ramp; c.in = 0; c.speed = 1; continue }
    const need = c.dur * c.speed
    if (need <= a.dur) {
      let s = next.get(a.id) ?? 0; if (s + need > a.dur + 1e-6) s = 0
      next.set(a.id, s + need); c.in = s; if (c.ramp) c.ramp = c.ramp.map(([x, v]) => [x + s, v])
    } else {
      // vídeo curto: desacelera até a metade para não furar o ritmo; se ainda faltar, encurta o clipe
      delete c.ramp; c.in = 0; c.speed = Math.max(Math.min(0.5, c.speed), a.dur / c.dur); c.dur = Math.min(c.dur, a.dur / c.speed); c.keys = c.keys.filter(k => k.t <= c.dur); T.clampFades(c)
    }
  }
  p.clips = p.clips.filter(c => !swappable(c) || c.assetId)
  for (const a of media) if (!p.assets.some(x => x.id === a.id)) p.assets.push(a)
  for (const c of p.clips) if (c.type === 'text' && texts[c.id] !== undefined) c.text = texts[c.id]
  p.clips = p.clips.filter(c => c.type !== 'text' || c.text?.trim()); T.pruneTracks(p)
  T.relayout(p, before, p.clips.filter(c => c.type === 'audio').map(c => c.id)); return p
}
