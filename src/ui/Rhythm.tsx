/** Ritmo da música, curva de velocidade e recorte de fundo. */
import { useEffect, useRef, useState } from 'react'
import { Activity, Drum, Flag, RotateCcw, ScanFace, Scissors, Sparkles, Zap } from 'lucide-react'
import type { Clip, Matte } from '../core/types'
import { newEffect, uid } from '../core/factory'
import * as T from '../core/timeline'
import { SHAPES, type Ramp } from '../core/ramp'
import { beatClip, beatsOf, fitToBeats, rescale, velocity } from '../core/rhythm'
import { EFFECTS } from '../engine/looks'
import { clock, commit, endGesture, player, st, toast, useStore } from './store'
import * as A from './actions'
import { Chips, Color, Row, Seg, Slider, Toggle } from './widgets'
const br = (v: number, d = 1) => v.toFixed(d).replace('.', ',')

const EVERY = [[1, 'Todas'], [2, 'A cada 2'], [4, 'Só as fortes']] as const
export function Beat({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, a = T.getAsset(p, c.assetId), b = a?.beats, [every, setEvery] = useState(1), [n, setN] = useState(4), [fx, setFx] = useState('pulse'), bs = beatsOf(p, c, every), main = T.mainClips(p)
  useEffect(() => { st().set({ preview: b ? { id: c.id, ranges: [], cuts: bs.map(t => t - c.start) } : null }); return () => st().set({ preview: null }) }, [b, every, c])
  if (!b) return <><p className="hint">Encontra as batidas da música para você cortar, acelerar e animar no ritmo. Funciona no próprio aparelho.</p><button className="btn main" onClick={() => void A.detectBeats(c.id)}><Drum />Encontrar batidas</button></>
  const fit = (k: number) => { let m = 0; const l = k ? beatsOf(p, c, 1) : bs; commit(d => { m = fitToBeats(d, l, k, [c.id]) }); toast(m ? `${m} ${m > 1 ? 'clipes encaixados' : 'clipe encaixado'} na batida.` : 'Nenhum clipe pôde ser encaixado. Eles precisam estar no mesmo tempo da música.', m ? 'ok' : 'erro') }
  const usable = main.some(x => x.id !== c.id)
  return <><p className="sum" role="status"><b>{br(b.bpm)} batidas por minuto</b>. As batidas aparecem em amarelo na linha do tempo, e os clipes encostam nelas ao serem movidos.</p>
    <div className="btns"><button className="btn" onClick={() => { player.pause(); player.seek(c.start); void player.play() }}>Ouvir</button><button className="btn" onClick={() => commit(d => { const x = T.getAsset(d, a!.id)!; x.beats = rescale(x.beats!, 0.5) })}>Metade</button><button className="btn" onClick={() => commit(d => { const x = T.getAsset(d, a!.id)!; x.beats = rescale(x.beats!, 2) })}>Dobro</button></div>
    <Row label="Usar batidas"><Seg value={every} options={EVERY} onChange={setEvery} /></Row>
    <h3>Cortes no ritmo</h3>{usable ? <><p className="hint">Muda só o fim de cada clipe da trilha principal, até a batida mais próxima.</p><button className="btn main" onClick={() => fit(0)}><Scissors />Encaixar cortes na batida</button>
      <Row label="Ou montar com clipes de"><Seg value={n} options={[[1, '1'], [2, '2'], [4, '4'], [8, '8']]} onChange={setN} /></Row><button className="btn" onClick={() => fit(n)}><Zap />Montar com {n} {n > 1 ? 'batidas' : 'batida'} por clipe</button></> : <p className="hint">Adicione vídeos ou fotos à trilha principal para cortar no ritmo.</p>}
    <h3>Efeito na batida</h3><Chips items={[['pulse', 'Zoom'], ['flash', 'Flash'], ['shake', 'Tremor'], ['rgb', 'RGB'], ['glitch', 'Glitch'], ['zoomblur', 'Zoom radial'], ['soco', 'Soco de zoom'], ['impacto', 'Impacto'], ['choque', 'Onda de choque'], ['coracao', 'Batimento'], ['halo', 'Brilho'], ['aberra', 'Cor nas bordas'], ['estrobo', 'Pisca preto'], ['blocos', 'Blocos'], ['neon', 'Neon'], ['linhas', 'Linhas']]} value={fx} onPick={setFx} />
    <button className="btn" disabled={!bs.length || !usable} onClick={() => { const e = newEffect(fx, `${EFFECTS.find(x => x.id === fx)!.name} na batida`, false), to = Math.min(T.end(c), T.end(main.at(-1)!)); if (to - c.start < 0.2) return toast('A música não coincide com o vídeo.', 'erro'); e.dur = to - c.start; e.effect!.beats = bs.filter(t => t < to).map(t => t - c.start); let id = ''; commit(d => { id = T.addLayer(d, e, c.start) }); A.select(id, 'effect'); player.pause(); player.seek(c.start); void player.play() }}><Sparkles />Adicionar efeito</button>
    <div className="btns"><button className="btn" onClick={() => { commit(d => { d.markers ??= []; for (const t of bs) if (!d.markers.some(m => Math.abs(m.t - t) < 0.02)) d.markers.push({ id: uid(), t, label: '', color: A.MARK_COLORS[0] }); d.markers.sort((x, y) => x.t - y.t) }); toast(`${bs.length} marcadores criados.`) }}><Flag />Criar marcadores</button><button className="btn" onClick={() => commit(d => { delete T.getAsset(d, a!.id)!.beats })}><RotateCcw />Esquecer batidas</button></div></>
}

const LO = Math.log2(0.1), HI = Math.log2(10), yOf = (v: number) => 1 - (Math.log2(v) - LO) / (HI - LO), vOf = (y: number) => 2 ** (LO + (1 - y) * (HI - LO))
/** Curva de velocidade: arraste os pontos; toque em um espaço vazio para criar, e duas vezes em um ponto para apagar. */
export function RampEd({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, box = useRef<SVGSVGElement>(null), shape = T.rampShape(c), [cur, setCur] = useState<number | null>(null), [force, setForce] = useState(0.6), src = beatClip(p), W = 300, H = 150
  const [now, setNow] = useState(0); useEffect(() => { const f = () => { const l = c.dur * c.speed; setNow((T.sourceTime(c, Math.min(T.end(c), Math.max(c.start, clock.t))) - c.in) / l) }; f(); clock.subs.add(f); return () => { clock.subs.delete(f) } }, [c])
  const put = (r: Ramp, key = 'ramp') => commit(d => T.setRamp(d, c.id, r), key && key + c.id, true)
  const same = (s: Ramp) => !!shape && shape.length === s.length && shape.every(([x, v], i) => Math.abs(x - s[i][0]) < 0.01 && Math.abs(v - s[i][1]) < 0.02)
  const at = (e: React.PointerEvent) => { const b = box.current!.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(10, Math.max(0.1, vOf((e.clientY - b.top) / b.height)))] as [number, number] }
  const down = (e: React.PointerEvent) => {
    if (!shape) return; const b = box.current!.getBoundingClientRect(), [x, v] = at(e); let i = shape.findIndex(q => Math.hypot((q[0] - x) * b.width, (yOf(q[1]) - yOf(v)) * b.height) < 20), r = shape
    if (i < 0) { i = shape.findIndex(q => q[0] > x); if (i < 1 || shape.length > 24) return; r = [...shape.slice(0, i), [x, v], ...shape.slice(i)]; put(r) }
    e.currentTarget.setPointerCapture(e.pointerId); setCur(i)
  }
  const move = (e: React.PointerEvent) => { if (cur === null || !shape || !shape[cur]) return; const [x, v] = at(e), end = cur === 0 || cur === shape.length - 1; put(shape.map((q, i) => i === cur ? [end ? q[0] : Math.min(shape[i + 1][0] - 0.02, Math.max(shape[i - 1][0] + 0.02, x)), Math.abs(Math.log2(v)) < 0.09 ? 1 : +v.toFixed(2)] : q) as Ramp) }
  const beats = src ? beatsOf(p, src, 1).filter(t => t > c.start && t < T.end(c)) : []
  return <><Chips items={[['fixa', 'Constante'], ...SHAPES.map(s => [s.id, s.name] as const)]} value={!shape ? 'fixa' : SHAPES.find(s => same(s.pts))?.id ?? ''} onPick={id => { if (id === 'fixa') commit(d => T.setRamp(d, c.id, null)); else put(SHAPES.find(s => s.id === id)!.pts, ''); if (id !== 'fixa') { player.pause(); player.seek(T.getClip(st().project!, c.id)!.start); void player.play() } }} />
    {shape && <><svg ref={box} className="ramp" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Curva de velocidade do clipe" onPointerDown={down} onPointerMove={move} onPointerUp={() => { setCur(null); endGesture() }} onPointerCancel={() => setCur(null)}>
      {[0.25, 0.5, 1, 2, 4].map(v => <g key={v}><line x1="0" x2={W} y1={yOf(v) * H} y2={yOf(v) * H} className={v === 1 ? 'one' : ''} /><text x="4" y={yOf(v) * H - 3}>{String(v).replace('.', ',')}x</text></g>)}
      <line className="now" x1={now * W} x2={now * W} y1="0" y2={H} /><polyline points={shape.flatMap(([x, v], i) => { if (!i) return [`${x * W},${yOf(v) * H}`]; const [a, u] = shape[i - 1]; return [0.25, 0.5, 0.75, 1].map(k => `${(a + (x - a) * k) * W},${yOf(u + (v - u) * k) * H}`) }).join(' ')} />
      {shape.map(([x, v], i) => <circle key={i} cx={Math.min(W - 6, Math.max(6, x * W))} cy={yOf(v) * H} r={i === cur ? 9 : 6} onDoubleClick={() => { if (i && i < shape.length - 1) put(shape.filter((_, k) => k !== i), '') }} />)}</svg>
      <p className="hint">Arraste os pontos. Toque na curva para criar um ponto e duas vezes nele para apagar. O clipe agora dura {br(c.dur)} s.</p></>}
    {c.type === 'video' && (beats.length > 1 ? <><h3>Velocidade na batida</h3><p className="hint">Acelera em cima de cada batida e desacelera entre elas. A duração do clipe não muda.</p><Slider label="Contraste" value={force} def={0.6} min={0.1} max={1} onChange={setForce} /><button className="btn" onClick={() => { commit(d => { velocity(d, c.id, beats, force) }); player.pause(); player.seek(c.start); void player.play() }}><Activity />Acelerar nas {beats.length} batidas</button></> : <p className="hint">Para a velocidade seguir a música, selecione a música e use Ritmo › Encontrar batidas.</p>)}</>
}

export function MatteEd({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, m = c.matte, a = T.getAsset(p, m?.assetId), [kind, setKind] = useState<'auto' | 'pessoa' | 'objeto'>('auto'), [best, setBest] = useState(!matchMedia('(pointer:coarse)').matches), set = (f: (m: Matte) => void, k = '') => A.edit(x => { if (x.matte) f(x.matte) }, k), ok = A.matteCovers(a, c), main = T.isMain(p, c)
  const go = <><Row label="O que manter"><Seg value={kind} options={[['auto', 'Automático'], ['pessoa', 'Pessoa'], ['objeto', 'Objeto']]} onChange={setKind} /></Row>{c.type === 'video' && <Row label="Qualidade"><Seg value={best ? 1 : 0} options={[[0, 'Rápida'], [1, 'Melhor']]} onChange={v => setBest(!!v)} /></Row>}
    <button className="btn main" onClick={() => void A.removeBg(c.id, kind, best)}><ScanFace />{m ? 'Refazer recorte' : 'Remover fundo'}</button></>
  if (!m) return <><p className="hint">Encontra a pessoa ou o objeto principal e apaga o resto, sem tela verde. Tudo roda neste aparelho, e o arquivo original não muda.</p>{go}{c.type === 'video' && c.dur > 30 && <p className="hint">Este clipe é longo. Divida e recorte só o trecho necessário para terminar mais rápido.</p>}</>
  return <><Row label="Ver"><Seg value={m.on ? 'b' : 'a'} options={[['a', 'Original'], ['b', 'Recortado']]} onChange={v => set(x => { x.on = v === 'b' })} /></Row>
    {!ok && <p className="warn" role="alert">O clipe usa um trecho que ainda não foi recortado. Toque em Refazer recorte.</p>}
    <Row label="Fundo"><Seg value={m.bg} options={[['none', 'Transparente'], ['blur', 'Desfocado'], ['color', 'Cor'], ['gray', 'Preto e branco']]} onChange={v => set(x => { x.bg = v })} /></Row>
    {m.bg === 'blur' && <Slider label="Desfoque do fundo" value={m.blur} def={0.5} min={0} max={1} onChange={v => set(x => { x.blur = v }, 'mb')} />}{m.bg === 'color' && <Color label="Cor do fundo" value={m.color} onChange={v => set(x => { x.color = v }, 'mc')} />}
    {m.bg === 'none' && main && <><p className="hint">Para pôr outro vídeo ou foto atrás, transforme este clipe em camada.</p><button className="btn" onClick={() => { commit(d => { const x = T.getClip(d, c.id)!, t = x.start, before = T.mainPositions(d); delete x.trans; x.trackId = ''; x.start = t; T.placeOnFreeTrack(d, x); T.relayout(d, before, [x.id]) }) }}>Virar camada</button></>}
    <Slider label="Ajustar borda" value={m.edge} min={-1} max={1} onChange={v => set(x => { x.edge = v }, 'me')} /><Slider label="Suavidade da borda" value={m.soft} def={0.8} min={0} max={1} onChange={v => set(x => { x.soft = v }, 'ms')} />
    <Toggle label="Inverter (apagar o principal)" on={m.invert} onChange={v => set(x => { x.invert = v })} />
    <h3>Outro resultado</h3>{go}<button className="btn" onClick={() => A.edit(x => { delete x.matte })}><RotateCcw />Desfazer recorte</button></>
}
