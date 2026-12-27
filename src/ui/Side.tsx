import { useEffect, useRef, useState } from 'react'
import { ClipboardCopy, Film, FolderInput, Image, Music, Plus, Trash2 } from 'lucide-react'
import type { Asset } from '../core/types'
import { ACCEPT, getVisuals, onVisuals } from '../media/assets'
import { commit, describe, jump, player, toast, useStore } from './store'
import * as A from './actions'
import { Seg, time } from './widgets'

/** Painel lateral com a biblioteca do projeto, os marcadores e o histórico. */
export function Side({ close }: { close?: () => void }) {
  const [tab, setTab] = useState<'midia' | 'marcas' | 'historico'>('midia')
  return <div className="side"><Seg value={tab} options={[['midia', 'Mídia'], ['marcas', 'Marcadores'], ['historico', 'Histórico']]} onChange={setTab} label="Painel" />{tab === 'midia' ? <Library close={close} /> : tab === 'marcas' ? <Markers /> : <History />}</div>
}
function Library({ close }: { close?: () => void }) {
  const p = useStore(s => s.project)!, [k, setK] = useState<'' | Asset['kind']>(''), all = A.libraryAssets(p), list = all.filter(a => !k || a.kind === k)
  return <><button className="btn" onClick={() => void A.addMedia('lib', ACCEPT.any)}><FolderInput />Importar para a biblioteca</button>
    {new Set(all.map(a => a.kind)).size > 1 && <Seg value={k} options={[['', 'Tudo'], ['video', 'Vídeos'], ['image', 'Fotos'], ['audio', 'Sons']]} onChange={setK} label="Tipo" />}
    {!all.length && <p className="hint">Guarde aqui os vídeos, fotos e músicas do projeto e coloque na linha do tempo quando quiser.</p>}
    <ul className="lib">{list.map(a => { const used = A.inUse(p, a.id); return <li key={a.id} draggable onDragStart={e => { e.dataTransfer.setData('text/teku', a.id); e.dataTransfer.effectAllowed = 'copy' }}>
      <button className="lib-t" title={`Adicionar ${a.name} na linha do tempo`} aria-label={`Adicionar ${a.name} na linha do tempo`} onClick={() => { A.placeAsset(a.id); close?.() }}><Pic a={a} /><i><Plus /></i>{a.kind !== 'image' && <em>{time(a.dur)}</em>}</button>
      <span title={a.name}>{a.name}</span>{!used && <button className="ic" aria-label={`Tirar ${a.name} da biblioteca`} onClick={() => A.forgetAsset(a.id)}><Trash2 /></button>}</li> })}</ul></>
}
function Pic({ a }: { a: Asset }) {
  const ref = useRef<HTMLCanvasElement>(null), I = a.kind === 'audio' ? Music : a.kind === 'image' ? Image : Film
  useEffect(() => {
    const f = () => {
      const v = getVisuals(a.id), c = ref.current; if (!v || !c) return; const g = c.getContext('2d')!; g.clearRect(0, 0, 160, 90)
      if (v.img && v.n) { const i = Math.min(v.n - 1, Math.floor(v.n * 0.2)), s = Math.min(160 / v.tw, 90 / v.th); g.drawImage(v.img, i * v.tw, 0, v.tw, v.th, 80 - v.tw * s / 2, 45 - v.th * s / 2, v.tw * s, v.th * s) }
      else if (v.peaks) { g.fillStyle = '#2fd6c3'; for (let x = 0; x < 80; x++) { const h = Math.max(1, v.peaks[Math.floor(x / 80 * v.peaks.length)] / 255 * 70); g.fillRect(x * 2, 45 - h / 2, 1.2, h) } }
    }
    f(); return onVisuals(f)
  }, [a.id])
  return <><I /><canvas ref={ref} width={160} height={90} /></>
}
function Markers() {
  const p = useStore(s => s.project)!, ms = p.markers ?? []
  const set = (id: string, f: (m: NonNullable<typeof p.markers>[number]) => void, k = '') => commit(d => f(d.markers!.find(m => m.id === id)!), k)
  return <><button className="btn" onClick={A.toggleMarker}><Plus />Marcar aqui</button>
    {!ms.length && <p className="hint">Marque pontos importantes, como batidas da música ou início de assuntos. Os clipes grudam nos marcadores ao mover.</p>}
    <ul className="marks">{ms.map((m, i) => <li key={m.id}><button className="mk-c" style={{ background: m.color }} aria-label="Trocar cor do marcador" onClick={() => set(m.id, x => { x.color = A.MARK_COLORS[(A.MARK_COLORS.indexOf(x.color) + 1) % A.MARK_COLORS.length] })} /><button className="mk-t" onClick={() => { player.pause(); player.seek(m.t) }}>{time(m.t, 1)}</button><input className="txt" value={m.label} placeholder={`Capítulo ${i + 1}`} aria-label="Nome do marcador" onKeyDown={e => e.stopPropagation()} onChange={e => set(m.id, x => { x.label = e.target.value }, 'mk' + m.id)} /><button className="ic" aria-label="Apagar marcador" onClick={() => commit(d => { d.markers = d.markers!.filter(x => x.id !== m.id) })}><Trash2 /></button></li>)}</ul>
    {ms.length > 0 && <button className="btn" onClick={() => void navigator.clipboard.writeText(A.chapters(p)).then(() => toast('Capítulos copiados. Cole na descrição do vídeo no YouTube.'), () => toast('Não foi possível copiar.', 'erro'))}><ClipboardCopy />Copiar capítulos do YouTube</button>}</>
}
function History() {
  const past = useStore(s => s.past), future = useStore(s => s.future), cur = useStore(s => s.project)!, all = [...past, cur, ...future], n = past.length
  const from = Math.max(1, all.length - 60)
  return <ol className="hist">{all.map((p, i) => i < from && i > 0 ? null : <li key={i}><button className={i === n ? 'on' : i > n ? 'fut' : ''} aria-current={i === n} onClick={() => jump(i - n)}>{i === 0 ? 'Projeto aberto' : describe(all[i - 1], p)}</button></li>).reverse()}</ol>
}
