import { useEffect, useState } from 'react'
import { ArrowLeftToLine, ArrowRightToLine, Camera, ChevronFirst, ChevronLast, ChevronLeft, Copy, BoxSelect, Diamond, Flag, Keyboard, Library, Pause, Play, Redo2, Scissors, Settings2, Trash2, Undo2, Upload, ZoomIn, ZoomOut } from 'lucide-react'
import * as T from '../core/timeline'
import { isTouch } from '../media/platform'
import { ignoreMissing, clock, closeProject, player, redo, st, toast, undo, useStore } from './store'
import * as A from './actions'
import { Stage } from './Stage'
import { Timeline } from './Timeline'
import { Panel, useClock } from './Panel'
import { Side } from './Side'
import { comboOf, find, zoom } from './shortcuts'
import { setPrefs, usePrefs } from './prefs'
import { Sheets } from './Dialogs'
import { Tips } from './Create'
import { Mark, time } from './widgets'

export async function goBack() { const s = st(); if (s.sheet) s.set({ sheet: null }); else if (s.tool) s.set({ tool: null }); else if (s.sel || s.picking) s.set({ sel: null, multi: [], picking: false }); else if (s.job && !s.job.error) toast('Aguarde ou cancele a tarefa atual antes de sair.', 'erro'); else await closeProject() }

export function Editor() {
  const past = useStore(s => s.past.length), fut = useStore(s => s.future.length), playing = useStore(s => s.playing), sel = useStore(s => s.sel), tool = useStore(s => s.tool), missing = useStore(s => s.missing), multi = useStore(s => s.multi), picking = useStore(s => s.picking), p = useStore(s => s.project)!
  const [over, setOver] = useState(false), wide = useWide(), lib = usePrefs(x => x.lib), side = usePrefs(x => x.side), docked = wide && lib
  const drop = (e: React.DragEvent) => {
    e.preventDefault(); setOver(false)
    // solta na posição apontada quando cai sobre a linha do tempo
    const r = document.querySelector('.tl')!.getBoundingClientRect(), on = e.clientY > r.top && e.clientX > r.left, t = on ? Math.max(0, clock.t + (e.clientX - r.left - Math.round(r.width / 2)) / st().pps) : undefined
    const id = e.dataTransfer.getData('text/teku'), f = [...e.dataTransfer.files]
    if (id) A.placeAsset(id, on && e.clientY > r.top + 95 ? 'layer' : 'main', t); else if (f.length) void A.importFiles(f, (e.target as HTMLElement).closest('.side') ? 'lib' : 'auto', t)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input:not([type=range]):not([type=checkbox]),textarea,select') || st().sheet) return
      if (e.key === 'Escape') { st().set({ picking: false }); A.select(null); return }
      const combo = comboOf(e), c = combo && find(combo); if (!c || (e.key.startsWith('Arrow') && el.matches('input[type=range]'))) return
      e.preventDefault(); if (combo === 'Espaço') (document.activeElement as HTMLElement | null)?.blur?.(); c.run()
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])
  const c = T.getClip(p, sel)
  return <div role="main" className={`ed ${over ? 'over' : ''} ${docked ? 'has-lib' : ''} ${side === 'esquerda' ? 'flip' : ''} ${tool === 'trans' ? 'gallery' : ['font', 'speed', 'beat', 'matte', 'look', 'preset', 'art'].includes(tool ?? '') ? 'tall' : ''}`} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } else if (e.dataTransfer.types.includes('text/teku')) e.preventDefault() }} onDragLeave={e => { if (!e.relatedTarget) setOver(false) }} onDrop={drop}>
    <h1 className="sr">{p.name}</h1>
    <nav className="rail" aria-label="Projeto">
      <button onClick={() => void goBack()} aria-label="Voltar" title="Voltar"><ChevronLeft /></button><span className="brand"><Mark size={30} /><b>{p.name}</b></span>
      <button onClick={undo} disabled={!past} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><Undo2 /></button><button onClick={redo} disabled={!fut} aria-label="Refazer" title="Refazer (Ctrl+Y)"><Redo2 /></button>
      <span className="grow" /><button className={docked ? 'on' : ''} onClick={() => wide ? setPrefs({ lib: !lib }) : st().set({ sheet: 'side' })} aria-label="Biblioteca, marcadores e histórico" title="Biblioteca, marcadores e histórico"><Library /></button><button onClick={() => void A.captureFrame()} disabled={!p.clips.length} aria-label="Salvar quadro como foto" title="Salvar quadro como foto"><Camera /></button>
      <button onClick={() => st().set({ sheet: 'settings' })} aria-label="Configurações do projeto" title="Configurações do projeto"><Settings2 /></button>
      {!isTouch && <button className="kb" onClick={() => st().set({ sheet: 'keys' })} aria-label="Atalhos do teclado" title="Atalhos do teclado"><Keyboard /></button>}
      <button className="exp" onClick={() => st().set({ sheet: 'export' })} aria-label="Exportar" title="Exportar"><Upload /><span>Exportar</span></button>
    </nav>
    {docked && <aside className="dock" aria-label="Biblioteca"><Side /></aside>}<Stage /><Panel />
    {wide && <><Split kind="panel" />{docked && <Split kind="lib" />}<Split kind="tl" /></>}
    <div className="strip" role="toolbar" aria-label="Reprodução e corte">
      <div className="st-l"><button onClick={() => player.seek(0)} aria-label="Ir para o início" title="Início"><ChevronFirst /></button><button className="play" onClick={() => player.toggle()} aria-label={playing ? 'Pausar' : 'Reproduzir'} disabled={!p.clips.length}>{playing ? <Pause /> : <Play />}</button><button onClick={() => player.seek(1e9)} aria-label="Ir para o fim" title="Fim"><ChevronLast /></button><Readout /></div>
      <div className="st-c"><button className={picking ? 'on' : ''} aria-pressed={picking} disabled={!p.clips.length} onClick={() => st().set({ picking: !picking })} title="Selecionar vários (ou Ctrl+clique)" aria-label="Selecionar vários clipes"><BoxSelect /></button><button onClick={A.split} disabled={!p.clips.length} title="Dividir (S)" aria-label="Dividir"><Scissors /></button><button disabled={!c || multi.length > 0} onClick={() => A.trimTo('l')} title="Aparar início (Q)" aria-label="Aparar início até o marcador"><ArrowRightToLine /></button><button disabled={!c || multi.length > 0} onClick={() => A.trimTo('r')} title="Aparar fim (W)" aria-label="Aparar fim até o marcador"><ArrowLeftToLine /></button>
        <button disabled={!c || !T.isVisual(c) || multi.length > 0} onClick={A.toggleKey} title="Keyframe (K)" aria-label="Marcar keyframe"><KeyIcon /></button><button disabled={!c} onClick={A.duplicate} title="Duplicar (Ctrl+D)" aria-label="Duplicar"><Copy /></button><button disabled={!c} onClick={A.remove} title="Excluir (Delete)" aria-label="Excluir"><Trash2 /></button></div>
      <div className="st-r"><Meter /><button className="mark-b" onClick={A.toggleMarker} aria-label="Marcador na linha do tempo" title="Marcador"><Flag /></button><button onClick={() => zoom(1 / 1.5)} aria-label="Afastar linha do tempo" title="Afastar"><ZoomOut /></button><button onClick={() => zoom(1.5)} aria-label="Aproximar linha do tempo" title="Aproximar"><ZoomIn /></button></div>
    </div>
    <Timeline />
    {missing.length > 0 && <div className="miss" role="alert"><span>{missing.length === 1 ? 'Um arquivo mudou de lugar:' : `${missing.length} arquivos mudaram de lugar:`} <b>{T.getAsset(p, missing[0])?.name}</b></span><button className="btn main" onClick={() => void A.relink(missing[0])}>Localizar</button><button className="btn" onClick={ignoreMissing}>Ignorar</button></div>}
    <Tips /><Sheets />
  </div>
}
const WIDE = '(min-width:1000px) and (min-height:521px)'
function useWide() { const [w, set] = useState(() => matchMedia(WIDE).matches); useEffect(() => { const m = matchMedia(WIDE), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, []); return w }
/** Divisória arrastável entre painéis. Duplo clique volta ao tamanho padrão. */
function Split({ kind }: { kind: 'panel' | 'lib' | 'tl' }) {
  const by = (dx: number, dy: number, o: ReturnType<typeof usePrefs.getState>) => {
    const flip = o.side === 'esquerda' ? -1 : 1, lim = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), max = Math.max(340, innerWidth * 0.4 / o.scale)
    if (kind === 'panel') setPrefs({ panelW: lim(o.panelW - dx * flip / o.scale, 250, max) }); else if (kind === 'lib') setPrefs({ libW: lim(o.libW + dx * flip / o.scale, 180, max) }); else setPrefs({ tlH: lim(o.tlH - dy / innerHeight, 0.18, 0.62) })
  }
  const down = (e: React.PointerEvent) => { e.preventDefault(); const o = { ...usePrefs.getState() }, x = e.clientX, y = e.clientY, m = (v: PointerEvent) => by(v.clientX - x, v.clientY - y, o), u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u) }; addEventListener('pointermove', m); addEventListener('pointerup', u) }
  const now = usePrefs(o => Math.round(kind === 'tl' ? o.tlH * 100 : (kind === 'lib' ? o.libW : o.panelW) * o.scale / Math.max(1, innerWidth) * 100))
  return <div className={`split s-${kind}`} role="separator" tabIndex={0} aria-valuemin={0} aria-valuemax={100} aria-valuenow={now} aria-orientation={kind === 'tl' ? 'horizontal' : 'vertical'} aria-label={kind === 'tl' ? 'Altura da linha do tempo' : kind === 'lib' ? 'Largura da biblioteca' : 'Largura das ferramentas'} onPointerDown={down} onDoubleClick={() => setPrefs(kind === 'tl' ? { tlH: 0.38 } : kind === 'lib' ? { libW: 232 } : { panelW: 316 })}
    onKeyDown={e => { const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); by(d[0], d[1], usePrefs.getState()) } }} />
}
function Readout() { const t = useClock(20), d = T.projectDur(useStore(s => s.project)!), saved = useStore(s => s.saved); return <span className="time"><b>{time(t, 1)}</b><span>{time(d, 1)}</span><i className={saved ? 'ok' : ''} title={saved ? 'Projeto salvo' : 'Salvando'} /></span> }
function KeyIcon() { const t = useClock(), p = useStore(s => s.project)!, c = T.getClip(p, useStore(s => s.sel)); return <Diamond fill={c && T.keyNear(c, t - c.start) ? 'currentColor' : 'none'} /> }
function Meter() { useClock(15); const v = player.level; return <i className="meter" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, Math.sqrt(v))})` }} className={v > 0.97 ? 'hot' : ''} /></i> }
