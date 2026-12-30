/** Recursos avançados de edição: ajustes animados, curva de movimento e copiar ajustes entre clipes. */
import { useRef, useState, type ComponentProps } from 'react'
import { ChevronLeft, ChevronRight, ClipboardPaste, Diamond } from 'lucide-react'
import * as T from '../core/timeline'
import type { Clip, Ease } from '../core/types'
import { clock, endGesture, player } from './store'
import * as A from './actions'
import { useClock } from './Panel'
import { Chips, Row, Slider, Toggle } from './widgets'

/** Controle deslizante que pode mudar ao longo do clipe. O losango marca o valor no instante atual. */
export function KSlider({ c, path, ...s }: ComponentProps<typeof Slider> & { c: Clip; path: string }) {
  const t = useClock(), lt = Math.min(c.dur, Math.max(0, t - c.start)), ks = c.auto?.[path], v = ks ? T.valueAt(ks, lt) : s.value, near = ks?.find(k => Math.abs(k.t - lt) <= 0.04), inside = t >= c.start - 1e-3 && t <= T.end(c) + 1e-3
  const at = (x: Clip) => Math.min(x.dur, Math.max(0, clock.t - x.start))
  const step = (d: 1 | -1) => { const k = d > 0 ? ks!.find(k => k.t > lt + 0.02) : [...ks!].reverse().find(k => k.t < lt - 0.02); if (k) { player.pause(); player.seek(c.start + k.t) } }
  return <div className="kslider"><Slider {...s} value={v} onChange={x => { if (!ks) s.onChange(x); else A.edit(q => T.setAuto(q, path, at(q), x), 'auto' + path) }} />
    <span>{ks && <button className="kd" aria-label={`${s.label}: ponto anterior`} onClick={() => step(-1)}><ChevronLeft /></button>}
      <button className={`kd ${near ? 'on' : ks ? 'some' : ''}`} disabled={!inside} aria-pressed={!!near} aria-label={near ? `${s.label}: remover o ponto daqui` : `${s.label}: animar, marcando um ponto aqui`} title={near ? 'Remover este ponto' : 'Animar: marca o valor neste instante'} onClick={() => A.edit(q => { if (near) T.dropAuto(q, path, near.t); else T.setAuto(q, path, at(q), v) })}><Diamond fill={near ? 'currentColor' : 'none'} /></button>
      {ks && <button className="kd" aria-label={`${s.label}: próximo ponto`} onClick={() => step(1)}><ChevronRight /></button>}</span></div>
}

const EASES: [string, string, Ease][] = [['linear', 'Constante', 'linear'], ['inout', 'Suave', 'inout'], ['in', 'Acelera', 'in'], ['out', 'Freia', 'out'], ['forte', 'Suave forte', [0.8, 0, 0.2, 1]], ['passa', 'Passa e volta', [0.3, 0, 0.3, 1.45]], ['livre', 'Livre', [0.4, 0, 0.2, 1]]]
const BEZ: Record<string, [number, number, number, number]> = { linear: [0.33, 0.33, 0.67, 0.67], in: [0.33, 0, 0.67, 0.33], out: [0.33, 0.67, 0.67, 1], inout: [0.33, 0, 0.67, 1] }
/** Jeito de ir de um ponto ao seguinte, com curva livre de duas alças. */
export function EaseEd({ value, onChange }: { value: Ease; onChange: (e: Ease, key?: string) => void }) {
  const ref = useRef<SVGSVGElement>(null), b = typeof value === 'string' ? BEZ[value] : value, id = typeof value === 'string' ? value : EASES.find(e => typeof e[2] !== 'string' && e[0] !== 'livre' && e[2].join() === value.join())?.[0] ?? 'livre'
  const Y = (v: number) => 150 - v * 100, X = (v: number) => 20 + v * 160
  const down = (i: 0 | 2) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const move = (v: PointerEvent) => { const r = ref.current!.getBoundingClientRect(), n = [...b] as [number, number, number, number]; n[i] = Math.min(1, Math.max(0, ((v.clientX - r.left) / r.width * 200 - 20) / 160)); n[i + 1] = Math.min(1.5, Math.max(-0.5, (150 - (v.clientY - r.top) / r.height * 200) / 100)); onChange(n.map(x => +x.toFixed(3)) as unknown as Ease, 'curva-mov') }
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); endGesture() }; addEventListener('pointermove', move); addEventListener('pointerup', up)
  }
  const nudge = (i: 0 | 2) => (e: React.KeyboardEvent) => { const d = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const n = [...b] as [number, number, number, number]; n[i] = Math.min(1, Math.max(0, n[i] + d[0])); n[i + 1] = Math.min(1.5, Math.max(-0.5, n[i + 1] + d[1])); onChange(n, 'curva-mov') }
  return <><Row label="Movimento a partir daqui"><span /></Row><Chips items={EASES.map(e => [e[0], e[1]] as const)} value={id} onPick={k => onChange(k === 'livre' ? b : EASES.find(e => e[0] === k)![2])} />
    <svg ref={ref} className="curve ease" viewBox="0 0 200 200" role="group" aria-label="Curva do movimento"><path className="grid" d="M20 50H180M20 150H180M20 0V200M180 0V200" /><path className="arm" d={`M20 150L${X(b[0])} ${Y(b[1])}M180 50L${X(b[2])} ${Y(b[3])}`} /><path className="line" d={`M20 150C${X(b[0])} ${Y(b[1])} ${X(b[2])} ${Y(b[3])} 180 50`} />
      {([0, 2] as const).map(i => <circle key={i} cx={X(b[i])} cy={Y(b[i + 1])} r="8" tabIndex={0} role="slider" aria-label={i ? 'Alça da chegada' : 'Alça da saída'} aria-valuenow={Math.round(b[i + 1] * 100)} aria-valuemin={-50} aria-valuemax={150} onPointerDown={down(i)} onKeyDown={nudge(i)} />)}</svg></>
}

const CATS: [A.LookPart, string][] = [['cor', 'Cor, filtro e LUT'], ['tela', 'Chroma key e máscara'], ['pos', 'Posição, tamanho e recorte'], ['mov', 'Animações e mesclagem'], ['som', 'Volume e tratamento do som'], ['vel', 'Velocidade'], ['texto', 'Estilo do texto'], ['efeito', 'Ajustes do efeito']]
/** Escolhe quais ajustes copiados vão para os clipes selecionados. */
export function PasteLook({ list }: { list: string[] }) {
  const has = A.lookParts(), [off, setOff] = useState<string[]>(['pos', 'vel'])
  if (!has.length) return <p className="hint">Abra o clipe que serve de modelo e toque em Copiar ajustes. Depois volte aqui.</p>
  const on = has.filter(x => !off.includes(x))
  return <>{CATS.filter(([k]) => has.includes(k)).map(([k, n]) => <Toggle key={k} label={n} on={!off.includes(k)} onChange={v => setOff(v ? off.filter(x => x !== k) : [...off, k])} />)}
    <button className="btn main" disabled={!on.length} onClick={() => A.pasteLook(list, on)}><ClipboardPaste />Aplicar {list.length > 1 ? `aos ${list.length} clipes` : 'a este clipe'}</button></>
}
