/** Copiar ajustes de um clipe para outros. */
import type { Clip } from '../../core/types'
import * as T from '../../core/timeline'
import { commit, st, toast } from '../store'
import { selected, stuck } from './base'

/* ---------- copiar ajustes ---------- */
export type LookPart = 'cor' | 'tela' | 'pos' | 'mov' | 'som' | 'vel' | 'texto' | 'efeito'
const PART: Record<LookPart, { keys: (keyof Clip)[]; auto: RegExp; ok: (c: Clip) => boolean }> = {
  cor: { keys: ['adj', 'filter', 'curves', 'lut'], auto: /^(adj|filter|lut)\./, ok: c => c.type === 'video' || c.type === 'image' || c.type === 'text' }, tela: { keys: ['chroma', 'mask'], auto: /^(chroma|mask)\./, ok: c => c.type === 'video' || c.type === 'image' },
  pos: { keys: ['tf', 'keys', 'crop', 'fit', 'flipH', 'flipV'], auto: /^crop\./, ok: c => T.isVisual(c) }, mov: { keys: ['animIn', 'animOut', 'animLoop', 'blend'], auto: /^$/, ok: c => T.isVisual(c) },
  som: { keys: ['volume', 'muted', 'eq', 'voice', 'fadeIn', 'fadeOut', 'pitch', 'keepPitch'], auto: /^$/, ok: c => T.isTimed(c) }, vel: { keys: [], auto: /^$/, ok: c => T.isTimed(c) },
  texto: { keys: ['style'], auto: /^$/, ok: c => c.type === 'text' }, efeito: { keys: ['effect'], auto: /^effect\./, ok: c => c.type === 'effect' },
}
let look: Clip | null = null
export const lookParts = () => look ? (Object.keys(PART) as LookPart[]).filter(k => PART[k].ok(look!)) : []
export function copyLook() { const c = selected(); if (!c) return; look = structuredClone(c); toast('Ajustes copiados. Selecione outros clipes e toque em Colar ajustes.'); st().set({ tool: null }) }
export function pasteLook(list: string[], parts: LookPart[]) {
  if (!look || stuck(...list)) return; const from = look; let n = 0
  if (!commit(p => {
    for (const id of list) {
      const c = T.getClip(p, id); if (!c || c.id === from.id) continue; let hit = false
      for (const k of parts) {
        const d = PART[k]; if (!d.ok(c) || !d.ok(from)) continue; hit = true
        const o = c as unknown as Record<string, unknown>, s = from as unknown as Record<string, unknown>
        for (const f of d.keys) if (s[f] === undefined) delete o[f]; else o[f] = structuredClone(s[f])
        for (const a of Object.keys(c.auto ?? {})) if (d.auto.test(a)) delete c.auto![a]
        // os pontos no tempo se ajustam à duração do clipe que recebe
        const z = c.dur / from.dur; for (const [a, l] of Object.entries(from.auto ?? {})) if (d.auto.test(a)) (c.auto ??= {})[a] = l.map(x => ({ ...x, t: x.t * z }))
        if (k === 'pos') c.keys = c.keys.map(x => ({ ...x, t: x.t * z }))
        if (k === 'efeito' && c.effect?.beats) delete c.effect.beats
        if (k === 'vel') { if (from.ramp) T.setRamp(p, id, T.rampShape(from)); else { if (c.ramp) T.setRamp(p, id, null); T.setSpeed(p, id, from.speed) } }
      }
      if (c.auto && !Object.keys(c.auto).length) delete c.auto
      if (c.lut && !p.luts?.some(l => l.assetId === c.lut!.assetId)) delete c.lut
      T.clampFades(c); if (hit) n++
    }
  })) return
  toast(n ? `Ajustes aplicados a ${n} ${n > 1 ? 'clipes' : 'clipe'}.` : 'Estes ajustes não servem para este tipo de clipe.', n ? 'ok' : 'erro')
}
