/** Galeria de transições: cada cartão mostra a transição de verdade, com os dois clipes da emenda. */
import { useEffect, useRef } from 'react'
import { Ban, Check, Play } from 'lucide-react'
import type { Clip, Project } from '../core/types'
import * as T from '../core/timeline'
import { HOT_TR, TRANSITIONS, TRANS_GROUPS } from '../engine/looks'
import { Sampler } from '../engine/sampler'
import { getVisuals, onVisuals } from '../media/assets'
import { commit, player, st, toast, useStore } from './store'
import { Star } from 'lucide-react'
import { setPrefs, usePrefs } from './prefs'
import { Finder, FLASH, live, useFinder } from './Gallery'
import { num, Slider } from './widgets'

const W = 160, H = 90
/** Miniatura do clipe no instante dado; sem ela, uma cor lisa. */
function still(p: Project, c: Clip, atEnd: boolean, tint: string | null, fallback: string) {
  const o = new OffscreenCanvas(W, H), g = o.getContext('2d')!, a = T.getAsset(p, c.assetId), v = a && getVisuals(a.id)
  g.fillStyle = fallback; g.fillRect(0, 0, W, H)
  if (v?.img && v.n) {
    const s = c.type === 'image' ? 0 : c.in + (atEnd ? c.dur * c.speed : 0), i = Math.min(v.n - 1, Math.max(0, Math.floor(s / Math.max(0.01, a!.dur || 1) * v.n - (atEnd ? 0.01 : 0)))), k = Math.max(W / v.tw, H / v.th)
    g.drawImage(v.img, i * v.tw, 0, v.tw, v.th, (W - v.tw * k) / 2, (H - v.th * k) / 2, v.tw * k, v.th * k)
  }
  if (tint) { g.globalAlpha = 0.42; g.fillStyle = tint; g.fillRect(0, 0, W, H) }
  return o
}
export function TransPicker({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, main = T.mainClips(p), i = main.findIndex(x => x.id === c.id), prev = main[i - 1]
  const favs = usePrefs(s => s.favTr), find = useFinder(TRANSITIONS, HOT_TR, favs, () => c.trans ? TRANSITIONS.find(t => t.id === c.trans!.type)?.group ?? 'tudo' : 'alta'), grid = useRef<HTMLDivElement>(null)
  const same = !!prev && prev.assetId === c.assetId, flow = same && T.canJoin(p, prev, { ...c, start: T.end(prev) })
  useEffect(() => {
    if (!prev) return
    let demo: Sampler; try { demo = new Sampler(W, H) } catch { return }
    const load = () => demo.stills(still(p, prev, true, same ? '#1d8dff' : null, '#1b6fd0'), still(p, c, false, same ? '#ff3fae' : null, '#c23fd0')); load()
    const off = onVisuals(load), stop = live(() => grid.current, (id, q, to) => { demo.trans(id, Math.min(1, Math.max(0, (q / 2.2 - 0.12) / 0.62))); to.drawImage(demo.canvas, 0, 0) }, 2.2, 1.1)
    return () => { stop(); off(); demo.dispose() }
  }, [prev?.id, c.id, prev?.assetId, c.assetId])
  if (!prev) return <p className="hint">A transição fica entre dois clipes. Este é o primeiro da linha do tempo.</p>
  const max = Math.max(0.1, Math.min(prev.dur - (prev.trans?.dur ?? 0), c.dur, 5) * 0.9), cur = c.trans?.type ?? 'none'
  const set = (f: (x: Clip) => void, key = '') => commit(d => { const b = T.mainPositions(d); f(T.getClip(d, c.id)!); T.relayout(d, b) }, key)
  const play = () => { const x = T.getClip(st().project!, c.id); if (!x) return; player.pause(); player.seek(Math.max(0, x.start - 0.5)); void player.play() }
  const pick = (id: string) => { if (id === 'none') { player.pause(); set(x => { delete x.trans }); return } set(x => { x.trans = { type: id, dur: Math.min(max, x.trans?.dur ?? 0.8) } }); play() }
  const list = find.list, now = TRANSITIONS.find(t => t.id === cur), fav = favs.includes(cur)
  return <><Finder f={find} groups={TRANS_GROUPS} what="transição" />
    {c.trans && <><Slider label="Duração (s)" value={c.trans.dur} def={0.8} min={0.1} max={max} step={0.05} fmt={v => num(v, 2)} onChange={v => set(x => { x.trans!.dur = v }, 'td')} />
      <div className="btns"><button className="btn" onClick={play}><Play />Ver de novo</button>{main.length > 2 && <button className="btn" onClick={() => { const tr = c.trans!; commit(d => { const b = T.mainPositions(d); T.mainClips(d).slice(1).forEach(x => { x.trans = { ...tr } }); T.relayout(d, b) }); toast('Transição aplicada em todas as emendas.') }}>Usar em todas</button>}<button className="btn" aria-pressed={fav} onClick={() => setPrefs({ favTr: fav ? favs.filter(x => x !== cur) : [...favs, cur] })}><Star fill={fav ? 'currentColor' : 'none'} />Favorita</button></div>{now?.flash && <p className="hint">{FLASH}</p>}</>}
    {flow && <p className="hint">Os dois lados são continuação do mesmo vídeo. Aqui, as de movimento e forma aparecem mais que Dissolver.</p>}
    <div className="trans" ref={grid}><button data-trans="none" aria-pressed={cur === 'none'} className={cur === 'none' ? 'on' : ''} onClick={() => pick('none')}><i><Ban /></i><span>Nenhuma</span></button>
      {list.map(t => <button key={t.id} data-trans={t.id} aria-pressed={cur === t.id} className={cur === t.id ? 'on' : ''} onClick={() => pick(t.id)}><i><canvas data-t={t.id} width={W} height={H} />{cur === t.id && <b><Check /></b>}</i><span>{t.name}</span></button>)}</div>{!list.length && <p className="hint">Nenhuma transição com esse nome.</p>}</>
}
