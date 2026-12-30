/** Painéis de edição rápida: silêncios, cenas, voz e grupos de clipes. */
import { useEffect, useMemo, useState } from 'react'
import { AudioLines, ClipboardCopy, Copy, Flag, RotateCcw, Scissors, Sparkles, SplitSquareHorizontal, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import type { Clip } from '../core/types'
import * as T from '../core/timeline'
import { cachedScenes, cachedSound, SILENCE0, sceneCuts, silentSpans } from '../ai/analyze'
import { commit, player, st, useStore } from './store'
import * as A from './actions'
import { PasteLook } from './Pro'
import { num, Row, Seg, Slider, Toggle } from './widgets'

export function Silence({ c }: { c: Clip }) {
  const [o, setO] = useState(SILENCE0), [, again] = useState(0), m = cachedSound(c), set = (p: Partial<typeof o>) => setO({ ...o, ...p })
  const rs = useMemo(() => m ? T.tidyRanges(silentSpans(m, o).map(([a, b]) => [T.outAt(c, c.in + a), T.outAt(c, c.in + b)]), c.dur) : [], [m, o, c]), sum = rs.reduce((n, [a, b]) => n + b - a, 0), all = rs.length === 1 && sum > c.dur - 0.01
  useEffect(() => { st().set({ preview: m ? { id: c.id, ranges: rs, cuts: [] } : null }); return () => st().set({ preview: null }) }, [rs, c.id])
  if (!m) return <><p className="hint">Encontra as pausas na fala e corta todas de uma vez. Você confere na linha do tempo antes de cortar.</p><button className="btn main" onClick={() => void A.analyzeSound([c.id]).then(() => again(x => x + 1))}><AudioLines />Procurar silêncios</button></>
  return <><Row label="Manter"><Seg value={o.mode} options={[['fala', 'Só a fala'], ['volume', 'Todo som']]} onChange={mode => set({ mode })} /></Row>
    <Slider label="Cortar pausas maiores que (s)" value={o.min} def={SILENCE0.min} min={0.2} max={3} step={0.05} fmt={v => num(v, 2)} onChange={min => set({ min })} /><Slider label="Folga antes e depois da fala (s)" value={o.pad} def={SILENCE0.pad} min={0} max={0.6} step={0.01} fmt={v => num(v, 2)} onChange={pad => set({ pad })} />
    {o.mode === 'volume' && <Slider label="Considerar silêncio abaixo de (dB)" value={o.level} def={-40} min={-65} max={-15} step={1} fmt={v => `${Math.round(v)}`} parse={n => n} onChange={level => set({ level })} />}
    <p className="sum" role="status">{all ? 'Nenhuma fala encontrada. Tente “Todo som”.' : rs.length ? <><b>{rs.length} {rs.length > 1 ? 'pausas' : 'pausa'}</b>, {num(sum)} s de {num(c.dur)} s. Em vermelho na linha do tempo.</> : 'Nenhuma pausa com estes ajustes.'}</p>
    <button className="btn main" disabled={!rs.length || all} onClick={() => A.cutSilence(c.id, rs)}><Scissors />Cortar silêncios</button>
    {rs.length > 0 && !all && <button className="btn" onClick={() => { player.pause(); player.seek(c.start + Math.max(0, rs[0][0] - 1)); void player.play() }}>Ouvir a primeira pausa</button>}</>
}
export function Scenes({ c }: { c: Clip }) {
  const [sens, setSens] = useState(0.5), [, again] = useState(0), m = cachedScenes(c), ts = useMemo(() => m ? sceneCuts(m, sens).map(t => T.outAt(c, c.in + t)).filter(t => t > T.MIN_DUR && t < c.dur - T.MIN_DUR) : [], [m, sens, c])
  useEffect(() => { st().set({ preview: m ? { id: c.id, ranges: [], cuts: ts } : null }); return () => st().set({ preview: null }) }, [ts, c.id])
  if (!m) return <><p className="hint">Encontra as trocas de câmera ou de assunto em um vídeo já montado e separa cada cena.</p><button className="btn main" onClick={() => void A.analyzeScenes(c.id).then(() => again(x => x + 1))}><Sparkles />Procurar cenas</button></>
  return <><Slider label="Sensibilidade" value={sens} def={0.5} min={0} max={1} onChange={setSens} /><p className="sum" role="status">{ts.length ? <><b>{ts.length + 1} cenas</b>. Os cortes aparecem na linha do tempo.</> : 'Nenhuma troca de cena encontrada. Aumente a sensibilidade.'}</p>
    <button className="btn main" disabled={!ts.length} onClick={() => A.splitScenes(c.id, ts)}><SplitSquareHorizontal />Dividir nas cenas</button><button className="btn" disabled={!ts.length} onClick={() => A.markScenes(c.id, ts)}><Flag />Só marcar</button></>
}
export function Voice({ c }: { c: Clip }) {
  const v = c.voice, [amt, setAmt] = useState(0.7), [clean, setClean] = useState(true)
  return <><p className="hint">Deixa a fala mais clara, próxima e com volume constante. O arquivo original não muda.</p>
    {!v ? <><Slider label="Intensidade" value={amt} def={0.7} min={0.1} max={1} onChange={setAmt} /><Toggle label="Tirar o ruído de fundo antes" on={clean} onChange={setClean} /><button className="btn main" onClick={() => void A.enhanceVoice([c.id], amt, clean)}><AudioLines />Melhorar voz</button></>
      : <><Row label="Ouvir"><Seg value={v.on ? 'b' : 'a'} options={[['a', 'Original'], ['b', 'Tratada']]} onChange={x => A.edit(q => { q.voice!.on = x === 'b'; if (q.denoise) q.denoise.on = x === 'b' })} /></Row><Slider label="Intensidade" value={v.amount} def={0.7} min={0} max={1} onChange={x => A.edit(q => { q.voice!.amount = x }, 'vz')} /><p className="hint">Ajuste de volume aplicado: {v.gain >= 1 ? '+' : ''}{num(20 * Math.log10(v.gain))} dB na intensidade máxima.</p><button className="btn" onClick={() => A.edit(q => { delete q.voice })}><RotateCcw />Desfazer tratamento</button></>}</>
}

export function Group({ list }: { list: string[] }) {
  const p = useStore(s => s.project)!, cs = p.clips.filter(c => list.includes(c.id)), snd = cs.filter(c => T.hasAudio(p, c)), vis = cs.filter(c => c.type === 'video' || c.type === 'image'), timed = cs.filter(T.isTimed), muted = snd.length > 0 && snd.every(c => c.muted)
  const avg = snd.reduce((n, c) => n + c.volume, 0) / Math.max(1, snd.length), op = cs.filter(T.isVisual), opv = op.reduce((n, c) => n + c.tf.opacity, 0) / Math.max(1, op.length), sound = snd.map(c => c.id)
  return <aside className="panel" aria-label="Clipes selecionados"><header><span className="dot k-main" /><h2>{cs.length} clipes selecionados</h2><button className="ic" onClick={() => A.select(null)} aria-label="Fechar"><X /></button></header>
    <div className="panel-b"><div className="tools">
      <button onClick={A.copy}><ClipboardCopy /><span>Copiar</span></button><button onClick={A.duplicate}><Copy /><span>Duplicar</span></button><button data-tool="del" onClick={A.remove}><Trash2 /><span>Excluir</span></button>
      {snd.length > 0 && <><button className={muted ? 'on' : ''} onClick={() => A.editMany(c => { if (T.isTimed(c)) c.muted = !muted })}><VolumeX /><span>{muted ? 'Ativar som' : 'Silenciar'}</span></button><button onClick={() => void A.levelVolume(sound)}><Volume2 /><span>Igualar volume</span></button><button onClick={() => void A.denoise(sound, 0.85)}><AudioLines /><span>Tirar ruído</span><em>IA</em></button><button onClick={() => void A.enhanceVoice(sound, 0.7, true)}><Sparkles /><span>Melhorar voz</span></button></>}</div>
      {snd.length > 0 && <Slider label="Volume" value={avg} def={1} min={0} max={3} step={0.01} onChange={v => A.editMany(c => { if (T.isTimed(c)) c.volume = v }, 'gv')} />}
      {op.length > 0 && <Slider label="Opacidade" value={opv} def={1} min={0} max={1} onChange={v => A.editMany(c => { if (T.isVisual(c)) { c.tf.opacity = v; c.keys.forEach(k => { k.opacity = v }) } }, 'go')} />}
      {timed.length > 0 && <Row label="Velocidade"><Seg value={timed.every(c => c.speed === timed[0].speed) ? timed[0].speed : 0} options={[[0.5, '0,5x'], [1, '1x'], [1.5, '1,5x'], [2, '2x']]} onChange={v => { const l = timed.map(c => c.id); commit(d => l.forEach(i => T.setSpeed(d, i, v))) }} /></Row>}
      {cs.filter(c => c.type === 'video').length === 1 && cs.length === 2 && cs.some(c => c.type === 'audio') && <button className="btn" onClick={() => A.link(list)}>Ligar o som ao vídeo</button>}
      {vis.length > 1 && <button className="btn" onClick={() => { const o = cs.find(c => c.id === st().sel && vis.includes(c)) ?? vis.at(-1)!; A.editMany(c => { if (c.type === 'video' || c.type === 'image') { c.adj = { ...o.adj }; c.filter = { ...o.filter }; c.curves = o.curves && structuredClone(o.curves); c.lut = o.lut && { ...o.lut } } }) }}>Copiar as cores do último clipe tocado</button>}
      <h3>Copiar ajustes</h3><PasteLook list={list} />
      {cs.length > 1 && <button className="btn" onClick={() => A.setGroup(list, !(cs[0].group && cs.every(c => c.group === cs[0].group)))}>{cs[0].group && cs.every(c => c.group === cs[0].group) ? 'Desagrupar' : 'Agrupar'}</button>}
      <p className="hint">Arraste um dos clipes para mover todos. Agrupados, eles são selecionados juntos com um toque.</p></div></aside>
}
