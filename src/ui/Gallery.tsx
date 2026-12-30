/** Biblioteca de efeitos: cartões vivos sobre o próprio vídeo, busca, categorias, favoritos e prévia grande antes de adicionar. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Plus, Search, Star } from 'lucide-react'
import type { Clip } from '../core/types'
import { EFFECTS, FX_GROUPS, HOT_FX, type Item } from '../engine/looks'
import { fxDef } from '../engine/fx'
import { LOOP, Sampler, type Still } from '../engine/sampler'
import { player, useStore } from './store'
import * as A from './actions'
import { setPrefs, usePrefs } from './prefs'
import { Modal, Seg } from './widgets'

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const FLASH = 'Pisca forte. Algumas pessoas passam mal com luz piscando: use pouco e avise no vídeo.'

export function useFinder(all: Item[], hot: string[], favs: string[], first: () => string = () => 'alta') {
  const [grp, setGrp] = useState(first), [q, setQ] = useState('')
  const list = useMemo(() => {
    const pick = (ids: string[]) => ids.flatMap(i => all.find(x => x.id === i) ?? [])
    if (q.trim()) { const w = plain(q).split(/\s+/).filter(Boolean); return all.filter(x => { const s = plain(`${x.name} ${x.tags ?? ''}`); return w.every(k => s.includes(k)) }) }
    return grp === 'tudo' ? all : grp === 'alta' ? pick(hot) : grp === 'fav' ? pick(favs) : all.filter(x => x.group === grp)
  }, [grp, q, favs, all, hot])
  return { grp, setGrp, q, setQ, list, any: favs.length > 0 }
}
export function Finder({ f, groups, what }: { f: ReturnType<typeof useFinder>; groups: readonly (readonly [string, string])[]; what: string }) {
  return <><label className="find"><Search /><input type="search" value={f.q} placeholder={`Procurar ${what}`} aria-label={`Procurar ${what}`} onChange={e => f.setQ(e.target.value)} onKeyDown={e => e.stopPropagation()} /></label>
    {!f.q.trim() && <Seg label={`Tipo de ${what}`} value={f.grp} options={[...(f.any ? [['fav', 'Favoritos'] as const] : []), ['alta', 'Em alta'], ['tudo', 'Tudo'], ...groups]} onChange={f.setGrp} />}</>
}
/**
 * Anima os cartões visíveis. Cada passada tem um tempo máximo e continua de onde parou, para aparelhos lentos
 * perderem quadros nos cartões em vez de travar a tela. Enquanto o vídeo toca, os cartões param.
 */
export function live(box: () => HTMLElement | null, draw: (id: string, t: number, to: CanvasRenderingContext2D) => void, loop: number, rest: number) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches; let raf = 0, last = -1e9, at = 0
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick)
    const el = box(); if (!el || now - last < 50 || (player.playing && last > 0)) return
    last = now; const r = (el.closest('.panel-b,.modal-b') ?? el).getBoundingClientRect(), all = [...el.querySelectorAll<HTMLCanvasElement>('canvas[data-t]')]; if (!all.length) return
    const seen = all.filter(c => { const b = c.getBoundingClientRect(); return b.width && b.bottom > Math.max(0, r.top) && b.top < Math.min(innerHeight, r.bottom) }), t = calm ? rest : (now / 1000) % loop, end = performance.now() + 14
    for (let i = 0; i < seen.length; i++) { const c = seen[(at + i) % seen.length]; draw(c.dataset.t!, t, c.getContext('2d')!); if (performance.now() > end) { at = (at + i + 1) % seen.length; return } }
  }
  raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
}
/** Quadro atual do vídeo, depois de carregado; com o projeto vazio, uma paisagem desenhada na hora. */
async function scene(hide?: string): Promise<Still> { if (!player.playing) await player.settle(3000); return player.still(360, hide) ?? createImageBitmap(await (await import('./Create')).scenery(0, 640, 360)) }

function Cards({ list, on, pick, twice, box }: { list: Item[]; on: string; pick: (x: Item) => void; twice?: (x: Item) => void; box: React.RefObject<HTMLDivElement | null> }) {
  const favs = usePrefs(s => s.favFx)
  return <><div className="trans" ref={box}>{list.map(x => <button key={x.id} data-fx={x.id} aria-pressed={on === x.id} className={on === x.id ? 'on' : ''} onClick={() => pick(x)} onDoubleClick={() => twice?.(x)}><i><canvas data-t={x.id} width={160} height={90} />{on === x.id && <b><Check /></b>}{favs.includes(x.id) && <Star className="fav" />}</i><span>{x.name}</span></button>)}</div>{!list.length && <p className="hint">Nenhum efeito com esse nome.</p>}</>
}
const Fav = ({ id }: { id: string }) => { const f = usePrefs(s => s.favFx), on = f.includes(id); return <button className="btn" aria-pressed={on} onClick={() => setPrefs({ favFx: on ? f.filter(x => x !== id) : [...f, id] })}><Star fill={on ? 'currentColor' : 'none'} />Favorito</button> }
const paint = (s: Sampler, id: string, t: number, to: CanvasRenderingContext2D) => { s.effect({ id }, t, !!fxDef(id)?.hist); to.drawImage(s.canvas, 0, 0) }

export function FxSheet({ close }: { close: () => void }) {
  const p = useStore(s => s.project)!, favs = usePrefs(s => s.favFx), f = useFinder(EFFECTS, HOT_FX, favs), [cur, setCur] = useState(() => EFFECTS.find(x => x.id === HOT_FX[0])!), now = useRef(cur), box = useRef<HTMLDivElement>(null), big = useRef<HTMLCanvasElement>(null)
  now.current = cur; const k = 480 / Math.max(p.w, p.h), W = Math.round(p.w * k), H = Math.round(p.h * k)
  const add = (x: Item) => { close(); A.addEffect(x.id, x.name, !!x.region) }
  useEffect(() => {
    let off = false, stop = () => {}, all: Sampler[] = [], raf = 0
    void scene().then(pic => {
      if (off) return; try { all.push(new Sampler(160, 90)); all.push(new Sampler(W, H)) } catch { return }
      all.forEach(s => s.stills(pic)); stop = live(() => box.current, (id, t, to) => paint(all[0], id, t, to), LOOP, 1.3)
      let id = '', t0 = 0; const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
      const tick = (n: number) => { raf = requestAnimationFrame(tick); if (n - t0 < 30 || !big.current) return; const same = id === now.current.id && calm; t0 = n; id = now.current.id; if (!same) paint(all[1], id, calm ? 1.3 : (n / 1000) % LOOP, big.current.getContext('2d')!) }
      raf = requestAnimationFrame(tick)
    })
    return () => { off = true; stop(); cancelAnimationFrame(raf); all.forEach(s => s.dispose()); all = [] }
  }, [])
  return <Modal title="Adicionar efeito" onClose={close} wide><div className="fxs">
    <div className="fxbig"><canvas ref={big} width={W} height={H} role="img" aria-label={`Prévia do efeito ${cur.name}`} /><strong>{cur.name}</strong></div>
    <div className="fxlist"><Finder f={f} groups={FX_GROUPS} what="efeito" /><Cards list={f.list} on={cur.id} pick={setCur} twice={add} box={box} /></div></div>
    <footer>{cur.flash && <p className="hint">{FLASH}</p>}<Fav id={cur.id} /><button className="btn main" onClick={() => add(cur)}><Plus />Adicionar efeito</button></footer></Modal>
}
/** Troca do efeito selecionado, no painel do clipe: a prévia é o próprio vídeo. */
export function FxGrid({ c, onPick }: { c: Clip; onPick: (x: Item) => void }) {
  const favs = usePrefs(s => s.favFx), id = c.effect!.id, f = useFinder(EFFECTS, HOT_FX, favs, () => EFFECTS.find(x => x.id === id)?.group ?? 'alta'), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let off = false, stop = () => {}, s: Sampler | null = null
    void scene(c.id).then(pic => { if (off) return; try { s = new Sampler(160, 90) } catch { return } s.stills(pic); stop = live(() => box.current, (x, t, to) => paint(s!, x, t, to), LOOP, 1.3) })
    return () => { off = true; stop(); s?.dispose() }
  }, [c.id])
  return <><Finder f={f} groups={FX_GROUPS} what="efeito" /><Cards list={f.list} on={id} pick={onPick} box={box} /><div className="btns"><Fav id={id} /></div></>
}
