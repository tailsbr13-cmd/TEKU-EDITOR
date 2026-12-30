import { useEffect, useRef, useState } from 'react'
import { FolderInput, RotateCcw, Save, Trash2 } from 'lucide-react'
import type { Clip, Curves, Mask, MaskType } from '../core/types'
import { adj0, uid } from '../core/factory'
import { curve0, curveAt, isFlat, type Pt } from '../engine/color'
import { endGesture, toast, useStore } from './store'
import { addLut, edit } from './actions'
import { setPrefs, usePrefs } from './prefs'
import { Chips, Seg, Slider, Toggle } from './widgets'
import { KSlider } from './Pro'
import * as T from '../core/timeline'

export const mask0 = (type: MaskType): Mask => ({ type, x: 0, y: 0, w: 0.5, h: type === 'band' ? 0.35 : 0.5, rot: 0, feather: 0.05, round: 0, invert: false })
export function MaskEd({ c }: { c: Clip }) {
  const m = c.mask, set = (f: (m: Mask) => void, k = '') => edit(x => f(x.mask!), k), on = m && m.type !== 'none', sized = m?.type === 'rect' || m?.type === 'ellipse'
  return <><Chips items={[['none', 'Sem máscara'], ['rect', 'Retângulo'], ['ellipse', 'Oval'], ['linear', 'Metade'], ['band', 'Faixa']]} value={m?.type ?? 'none'} onPick={t => edit(x => { if (t === 'none') { for (const k of Object.keys(x.auto ?? {})) if (k.startsWith('mask.')) T.dropAuto(x, k); delete x.mask } else if (x.mask) x.mask.type = t as MaskType; else x.mask = mask0(t as MaskType) })} />
    {on ? <><p className="hint">Arraste a moldura na prévia para mover e puxe os cantos para redimensionar.</p>
      <KSlider c={c} path="mask.feather" label="Borda suave" value={m.feather} def={0.05} min={0} max={1} onChange={v => set(x => { x.feather = v }, 'mf')} />
      {sized && <KSlider c={c} path="mask.w" label="Largura" value={m.w} def={0.5} min={0.02} max={2} onChange={v => set(x => { x.w = v }, 'mw')} />}{m.type !== 'linear' && <KSlider c={c} path="mask.h" label="Altura" value={m.h} def={0.5} min={0.02} max={2} onChange={v => set(x => { x.h = v }, 'mh')} />}
      {m.type === 'rect' && <Slider label="Cantos redondos" value={m.round} min={0} max={1} onChange={v => set(x => { x.round = v }, 'mr')} />}
      <KSlider c={c} path="mask.rot" label="Rotação" value={m.rot} min={-180} max={180} step={1} fmt={v => `${Math.round(v)}`} onChange={v => set(x => { x.rot = v }, 'mo')} />
      <KSlider c={c} path="mask.x" label="Horizontal" value={m.x} min={-1} max={1} onChange={v => set(x => { x.x = v }, 'mx')} /><KSlider c={c} path="mask.y" label="Vertical" value={m.y} min={-1} max={1} onChange={v => set(x => { x.y = v }, 'my')} />
      <Toggle label="Inverter (esconder o lado de dentro)" on={m.invert} onChange={v => set(x => { x.invert = v })} /></> : <p className="hint">Mostra só uma parte da imagem. O que ficar fora deixa ver a camada de baixo.</p>}</>
}

const CH = [['m', 'Geral'], ['r', 'Vermelho'], ['g', 'Verde'], ['b', 'Azul']] as const
const PRE: [string, Curves['m']][] = [['Contraste', [[0, 0], [.25, .17], [.75, .84], [1, 1]]], ['Clarear', [[0, 0], [.5, .62], [1, 1]]], ['Escurecer', [[0, 0], [.5, .38], [1, 1]]], ['Desbotado', [[0, .12], [.5, .52], [1, .92]]]]
export function CurvesEd({ c }: { c: Clip }) {
  const [ch, setCh] = useState<keyof Curves>('m'), ref = useRef<SVGSVGElement>(null), cur = c.curves ?? curve0(), pts = cur[ch] as Pt[]
  const write = (p: Pt[], key = '') => edit(x => { const n = { ...(x.curves ?? curve0()), [ch]: [...p].sort((a, b) => a[0] - b[0]) } as Curves; if ((['m', 'r', 'g', 'b'] as const).every(k => isFlat(n[k]))) delete x.curves; else x.curves = n }, key)
  const pos = (e: { clientX: number; clientY: number }): Pt => { const r = ref.current!.getBoundingClientRect(), q = (v: number) => Math.min(1, Math.max(0, v)); return [q((e.clientX - r.left) / r.width), q(1 - (e.clientY - r.top) / r.height)] }
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); const p = pos(e); let list = pts.map(x => [...x] as Pt), i = list.findIndex(x => Math.hypot(x[0] - p[0], x[1] - p[1]) < 0.07)
    if (i < 0) { if (list.length >= 12) return; list.push(p); list.sort((a, b) => a[0] - b[0]); i = list.indexOf(p); write(list, 'curva') }
    const edge = i === 0 || i === list.length - 1; let gone = false
    const move = (ev: PointerEvent) => {
      const r = ref.current!.getBoundingClientRect(), n = pos(ev), l = list.map(x => [...x] as Pt)
      // arrastar para fora apaga o ponto; as pontas só deslizam
      gone = !edge && (ev.clientY < r.top - 40 || ev.clientY > r.bottom + 40)
      if (gone) l.splice(i, 1); else l[i] = [edge ? list[i][0] : Math.min(list[i + 1][0] - 0.02, Math.max(list[i - 1][0] + 0.02, n[0])), n[1]]
      write(l, 'curva')
    }
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); endGesture() }
    addEventListener('pointermove', move); addEventListener('pointerup', up)
  }
  const f = curveAt(pts), d = Array.from({ length: 65 }, (_, i) => `${i ? 'L' : 'M'}${i / 64 * 200} ${200 - f(i / 64) * 200}`).join('')
  return <><Seg value={ch} options={CH} onChange={setCh} label="Canal" />
    <svg ref={ref} className={`curve c-${ch}`} viewBox="0 0 200 200" onPointerDown={down} role="img" aria-label={`Curva ${CH.find(x => x[0] === ch)![1]}`}><path className="grid" d="M50 0V200M100 0V200M150 0V200M0 50H200M0 100H200M0 150H200M0 200L200 0" /><path className="line" d={d} />{pts.map((p, i) => <circle key={i} cx={p[0] * 200} cy={200 - p[1] * 200} r="5" />)}</svg>
    <p className="hint">Toque na linha para criar um ponto. Arraste um ponto para fora do quadro para apagá-lo.</p>
    <div className="btns">{PRE.map(([n, p]) => <button key={n} className="btn" onClick={() => write(p)}>{n}</button>)}<button className="btn" disabled={!c.curves} onClick={() => edit(x => { delete x.curves })}><RotateCcw />Restaurar</button></div></>
}

export function LutEd({ c }: { c: Clip }) {
  const list = useStore(s => s.project)!.luts ?? []
  return <><p className="hint">LUTs são tabelas de cor prontas, usadas também no Premiere e no DaVinci Resolve. Abra um arquivo .cube.</p>
    <button className="btn main" onClick={() => void addLut()}><FolderInput />Abrir arquivo .cube</button>
    {list.length > 0 && <Chips items={[['', 'Nenhuma'], ...list.map(l => [l.assetId, l.name] as const)]} value={c.lut?.assetId ?? ''} onPick={id => edit(x => { if (id) x.lut = { assetId: id, amount: x.lut?.amount ?? 1 }; else delete x.lut })} />}
    {c.lut && <KSlider c={c} path="lut.amount" label="Intensidade" value={c.lut.amount} def={1} min={0} max={1} onChange={v => edit(x => { x.lut!.amount = v }, 'la')} />}</>
}

export function MyLooks({ c }: { c: Clip }) {
  const looks = usePrefs(s => s.looks), [name, setName] = useState<string | null>(null), inp = useRef<HTMLInputElement>(null)
  useEffect(() => { if (name !== null) inp.current?.focus() }, [name === null])
  const save = () => { const n = name!.trim() || `Filtro ${looks.length + 1}`; setPrefs({ looks: [...looks, { id: uid(), name: n, adj: { ...c.adj, blur: 0, mosaic: 0 }, curves: c.curves, filter: { ...c.filter } }] }); setName(null); toast(`Filtro "${n}" salvo.`) }
  return <><h3>Meus filtros</h3>{looks.map(l => <div className="mine" key={l.id}><button className="btn" onClick={() => edit(x => { x.adj = { ...adj0(), ...l.adj, blur: x.adj.blur, mosaic: x.adj.mosaic }; x.filter = { ...l.filter }; if (l.curves) x.curves = structuredClone(l.curves); else delete x.curves })}>{l.name}</button><button className="ic" aria-label={`Apagar ${l.name}`} onClick={() => setPrefs({ looks: looks.filter(q => q.id !== l.id) })}><Trash2 /></button></div>)}
    {name === null ? <button className="btn" onClick={() => setName('')}><Save />Salvar as cores deste clipe</button> : <form className="mine" onSubmit={e => { e.preventDefault(); save() }}><input ref={inp} className="txt" value={name} placeholder="Nome do filtro" aria-label="Nome do filtro" onChange={e => setName(e.target.value)} onKeyDown={e => e.stopPropagation()} /><button className="btn main">Salvar</button></form>}</>
}
