/** Catálogo de filtros, efeitos, transições e animações. Cada item aqui tem implementação no compositor. */
export interface Look { id: string; name: string; lift?: number[]; gamma?: number[]; gain?: number[]; sat?: number; con?: number; fade?: number }
export const FILTERS: Look[] = [
  { id: 'none', name: 'Original' },
  { id: 'vivo', name: 'Vivo', sat: 1.35, con: 1.12 },
  { id: 'cinema', name: 'Cinema', lift: [-.02, .02, .05], gain: [1.08, 1, .9], sat: .92, con: 1.12 },
  { id: 'tarde', name: 'Fim de tarde', lift: [.03, 0, -.02], gain: [1.14, 1.02, .82], sat: 1.1 },
  { id: 'gelo', name: 'Gelo', gain: [.9, 1, 1.13], sat: .85, con: 1.05 },
  { id: 'sertao', name: 'Sertão', gain: [1.12, 1, .74], sat: .78, con: 1.08, fade: .04 },
  { id: 'mata', name: 'Mata', lift: [-.01, .02, 0], gain: [.95, 1.08, .9], sat: 1.1 },
  { id: 'neon', name: 'Neon', lift: [.05, -.03, .08], gain: [1.05, .92, 1.15], sat: 1.4, con: 1.1 },
  { id: 'filme', name: 'Filme 35', lift: [.01, .02, .03], gamma: [1.05, 1, .96], gain: [1.03, 1, .92], sat: .82, fade: .08 },
  { id: 'pastel', name: 'Pastel', sat: .7, con: .85, fade: .12, gamma: [1.12, 1.1, 1.12] },
  { id: 'noite', name: 'Noite', lift: [-.03, -.01, .05], gain: [.78, .86, 1.02], sat: .75, con: 1.15 },
  { id: 'sepia', name: 'Sépia', sat: 0, gain: [1.12, .96, .74], lift: [.03, .01, -.01] },
  { id: 'pb', name: 'P&B', sat: 0, con: 1.08 },
  { id: 'noir', name: 'Noir', sat: 0, con: 1.5, gamma: [.9, .9, .9] },
]
export const EFFECTS = [
  { id: 'mosaic', name: 'Mosaico', region: true }, { id: 'blur', name: 'Desfoque', region: true },
  { id: 'zoomblur', name: 'Zoom radial' }, { id: 'glitch', name: 'Glitch' }, { id: 'rgb', name: 'RGB separado' },
  { id: 'shake', name: 'Tremor' }, { id: 'pulse', name: 'Batida' }, { id: 'vhs', name: 'VHS' }, { id: 'grain', name: 'Granulado' },
  { id: 'wave', name: 'Ondas' }, { id: 'mirror', name: 'Espelho' }, { id: 'flash', name: 'Flash' }, { id: 'leak', name: 'Luz vazada' },
  { id: 'vignette', name: 'Vinheta' }, { id: 'edges', name: 'Contornos' }, { id: 'poster', name: 'Pôster' }, { id: 'negative', name: 'Negativo' },
]
export const TRANS_GROUPS = [['basica', 'Básicas'], ['mov', 'Movimento'], ['forma', 'Formas'], ['estilo', 'Estilo']] as const
export const TRANSITIONS: { id: string; name: string; group: string }[] = [
  { id: 'fade', name: 'Dissolver', group: 'basica' }, { id: 'black', name: 'Preto', group: 'basica' }, { id: 'white', name: 'Branco', group: 'basica' }, { id: 'blur', name: 'Desfoque', group: 'basica' }, { id: 'flash', name: 'Clarão', group: 'basica' },
  { id: 'slideL', name: 'Empurrar ←', group: 'mov' }, { id: 'slideR', name: 'Empurrar →', group: 'mov' }, { id: 'slideU', name: 'Empurrar ↑', group: 'mov' }, { id: 'slideD', name: 'Empurrar ↓', group: 'mov' }, { id: 'whip', name: 'Chicote', group: 'mov' }, { id: 'zoom', name: 'Zoom', group: 'mov' }, { id: 'spin', name: 'Giro', group: 'mov' }, { id: 'shake', name: 'Tremida', group: 'mov' },
  { id: 'wipe', name: 'Cortina', group: 'forma' }, { id: 'diag', name: 'Diagonal', group: 'forma' }, { id: 'doors', name: 'Portas', group: 'forma' }, { id: 'clock', name: 'Relógio', group: 'forma' }, { id: 'circle', name: 'Círculo', group: 'forma' }, { id: 'diamond', name: 'Losango', group: 'forma' }, { id: 'heart', name: 'Coração', group: 'forma' }, { id: 'blinds', name: 'Persiana', group: 'forma' },
  { id: 'glitch', name: 'Glitch', group: 'estilo' }, { id: 'pixel', name: 'Pixels', group: 'estilo' }, { id: 'ripple', name: 'Ondulação', group: 'estilo' }, { id: 'leak', name: 'Luz de filme', group: 'estilo' }, { id: 'burn', name: 'Queimar', group: 'estilo' },
]
export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiplicar'], ['screen', 'Clarear'], ['overlay', 'Sobrepor'], ['add', 'Somar'], ['darken', 'Escurecer'], ['lighten', 'Iluminar'], ['difference', 'Diferença'], ['softlight', 'Luz suave']] as const
export const ANIMS_INOUT = [['none', 'Nenhuma'], ['fade', 'Surgir'], ['up', 'De baixo'], ['down', 'De cima'], ['left', 'Da direita'], ['right', 'Da esquerda'], ['zoom', 'Crescer'], ['shrink', 'Encolher'], ['pop', 'Pular'], ['spin', 'Girar'], ['type', 'Digitar']] as const
export const ANIMS_LOOP = [['none', 'Nenhuma'], ['pulse', 'Pulsar'], ['float', 'Flutuar'], ['swing', 'Balançar'], ['shake', 'Tremer'], ['blink', 'Piscar'], ['spin', 'Girar']] as const

import type { Clip } from '../core/types'
export interface AnimState { dx: number; dy: number; s: number; r: number; a: number; reveal: number }
/** Estado das animações de entrada, saída e contínua no instante t (relativo ao clipe). dx/dy em fração do quadro. */
export function animAt(c: Clip, t: number): AnimState {
  const o: AnimState = { dx: 0, dy: 0, s: 1, r: 0, a: 1, reveal: 1 }
  const apply = (id: string, k: number) => {
    const e = 1 - Math.pow(1 - k, 3), q = 1 - e
    if (id === 'type') { o.reveal = Math.min(o.reveal, k); return }
    o.a *= Math.min(1, k * (id === 'fade' ? 1 : 2.5))
    if (id === 'up') o.dy += q * .25; else if (id === 'down') o.dy -= q * .25
    else if (id === 'left') o.dx += q * .3; else if (id === 'right') o.dx -= q * .3
    else if (id === 'zoom') o.s *= .3 + .7 * e; else if (id === 'shrink') o.s *= 1 + q * 1.2
    else if (id === 'spin') { o.r -= q * 180; o.s *= .4 + .6 * e }
    else if (id === 'pop') { const b = 1.9; const u = k - 1; o.s *= Math.max(.01, 1 + (b + 1) * u * u * u + b * u * u) }
  }
  const di = Math.min(c.animIn.dur, c.dur), dO = Math.min(c.animOut.dur, c.dur)
  if (c.animIn.id !== 'none' && t < di) apply(c.animIn.id, Math.max(0, t / di))
  if (c.animOut.id !== 'none' && t > c.dur - dO) apply(c.animOut.id, Math.max(0, (c.dur - t) / dO))
  if (c.animLoop.id !== 'none') {
    const w = 2 * Math.PI * t / Math.max(.1, c.animLoop.dur), s = Math.sin(w)
    switch (c.animLoop.id) {
      case 'pulse': o.s *= 1 + .07 * s; break
      case 'float': o.dy += .018 * s; break
      case 'swing': o.r += 7 * s; break
      case 'shake': o.dx += .012 * Math.sin(w * 7.3); o.dy += .012 * Math.cos(w * 9.1); break
      case 'blink': o.a *= .55 + .45 * Math.cos(w); break
      case 'spin': o.r += 360 * t / Math.max(.1, c.animLoop.dur); break
    }
  }
  return o
}
