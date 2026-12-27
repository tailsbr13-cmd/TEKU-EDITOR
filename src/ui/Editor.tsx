import { useEffect, useState } from 'react'
import { ArrowLeftToLine, ArrowRightToLine, Camera, ChevronFirst, ChevronLast, ChevronLeft, Copy, Diamond, Keyboard, Pause, Play, Redo2, Scissors, Settings2, Trash2, Undo2, Upload, ZoomIn, ZoomOut } from 'lucide-react'
import * as T from '../core/timeline'
import { ACCEPT } from '../media/assets'
import { isTouch } from '../media/platform'
import { clock, closeProject, flush, player, redo, st, toast, undo, useStore } from './store'
import * as A from './actions'
import { Stage } from './Stage'
import { Timeline } from './Timeline'
import { Panel, useClock } from './Panel'
import { Sheets } from './Dialogs'
import { time } from './widgets'

export async function goBack() { const s = st(); if (s.sheet) s.set({ sheet: null }); else if (s.tool) s.set({ tool: null }); else if (s.sel) s.set({ sel: null }); else if (s.job && !s.job.error) toast('Aguarde ou cancele a tarefa atual antes de sair.', 'erro'); else await closeProject() }

export function Editor() {
  const past = useStore(s => s.past.length), fut = useStore(s => s.future.length), playing = useStore(s => s.playing), sel = useStore(s => s.sel), missing = useStore(s => s.missing), p = useStore(s => s.project)!
  const [over, setOver] = useState(false)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input:not([type=range]):not([type=checkbox]),textarea,select') || st().sheet) return
      const c = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), f = 1 / st().project!.fps, sel = st().sel
      const map: Record<string, () => void> = c ? {
        z: () => e.shiftKey ? redo() : undo(), y: redo, d: A.duplicate, e: () => st().set({ sheet: 'export' }), i: () => void A.addMedia('main', ACCEPT.any), s: () => void flush().then(() => toast('Projeto salvo.')),
      } : {
        ' ': () => player.toggle(), s: A.split, delete: A.remove, backspace: A.remove, q: () => A.trimTo('l'), w: () => A.trimTo('r'), k: () => sel && A.toggleKey(), f: () => void A.freeze(), t: () => A.addText(), m: () => A.edit(x => { x.muted = !x.muted }),
        arrowleft: () => { player.pause(); player.seek(clock.t - (e.shiftKey ? 1 : f)) }, arrowright: () => { player.pause(); player.seek(clock.t + (e.shiftKey ? 1 : f)) }, home: () => player.seek(0), end: () => player.seek(1e9),
        '+': () => zoom(1.3), '=': () => zoom(1.3), '-': () => zoom(1 / 1.3), escape: () => A.select(null), '?': () => st().set({ sheet: 'keys' }),
      }
      if (map[key]) { if (key.startsWith('arrow') && el.matches('input[type=range]')) return; e.preventDefault(); if (key === ' ') (document.activeElement as HTMLElement | null)?.blur?.(); map[key]() }
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])
  const c = T.getClip(p, sel)
  return <div className={`ed ${over ? 'over' : ''}`} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.relatedTarget) setOver(false) }} onDrop={e => { e.preventDefault(); setOver(false); const f = [...e.dataTransfer.files]; if (f.length) void A.importFiles(f, 'auto') }}>
    <nav className="rail" aria-label="Projeto">
      <button onClick={() => void goBack()} aria-label="Voltar" title="Voltar"><ChevronLeft /></button>
      <button onClick={undo} disabled={!past} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><Undo2 /></button><button onClick={redo} disabled={!fut} aria-label="Refazer" title="Refazer (Ctrl+Y)"><Redo2 /></button>
      <span className="grow" /><button onClick={() => void A.captureFrame()} disabled={!p.clips.length} aria-label="Salvar quadro como foto" title="Salvar quadro como foto"><Camera /></button>
      <button onClick={() => st().set({ sheet: 'settings' })} aria-label="Configurações do projeto" title="Configurações do projeto"><Settings2 /></button>
      {!isTouch && <button className="kb" onClick={() => st().set({ sheet: 'keys' })} aria-label="Atalhos do teclado" title="Atalhos do teclado"><Keyboard /></button>}
      <button className="exp" onClick={() => st().set({ sheet: 'export' })} aria-label="Exportar" title="Exportar (Ctrl+E)"><Upload /></button>
    </nav>
    <Stage /><Panel />
    <div className="strip" role="toolbar" aria-label="Reprodução e corte">
      <div className="st-l"><button onClick={() => player.seek(0)} aria-label="Ir para o início" title="Início"><ChevronFirst /></button><button className="play" onClick={() => player.toggle()} aria-label={playing ? 'Pausar' : 'Reproduzir'} disabled={!p.clips.length}>{playing ? <Pause /> : <Play />}</button><button onClick={() => player.seek(1e9)} aria-label="Ir para o fim" title="Fim"><ChevronLast /></button><Readout /></div>
      <div className="st-c"><button onClick={A.split} disabled={!p.clips.length} title="Dividir (S)" aria-label="Dividir"><Scissors /></button><button disabled={!c} onClick={() => A.trimTo('l')} title="Aparar início (Q)" aria-label="Aparar início até o marcador"><ArrowRightToLine /></button><button disabled={!c} onClick={() => A.trimTo('r')} title="Aparar fim (W)" aria-label="Aparar fim até o marcador"><ArrowLeftToLine /></button>
        <button disabled={!c || !T.isVisual(c)} onClick={A.toggleKey} title="Keyframe (K)" aria-label="Marcar keyframe"><KeyIcon /></button><button disabled={!c} onClick={A.duplicate} title="Duplicar (Ctrl+D)" aria-label="Duplicar"><Copy /></button><button disabled={!c} onClick={A.remove} title="Excluir (Delete)" aria-label="Excluir"><Trash2 /></button></div>
      <div className="st-r"><Meter /><button onClick={() => zoom(1 / 1.5)} aria-label="Afastar linha do tempo" title="Afastar"><ZoomOut /></button><button onClick={() => zoom(1.5)} aria-label="Aproximar linha do tempo" title="Aproximar"><ZoomIn /></button></div>
    </div>
    <Timeline />
    {missing.length > 0 && <div className="miss" role="alert"><span>{missing.length === 1 ? 'Um arquivo mudou de lugar:' : `${missing.length} arquivos mudaram de lugar:`} <b>{T.getAsset(p, missing[0])?.name}</b></span><button className="btn main" onClick={() => void A.relink(missing[0])}>Localizar</button><button className="btn" onClick={() => st().set({ missing: [] })}>Ignorar</button></div>}
    <Sheets />
  </div>
}
const zoom = (k: number) => st().set({ pps: Math.min(600, Math.max(2, st().pps * k)) })
function Readout() { const t = useClock(20), d = T.projectDur(useStore(s => s.project)!), saved = useStore(s => s.saved); return <span className="time"><b>{time(t, 1)}</b><span>{time(d, 1)}</span><i className={saved ? 'ok' : ''} title={saved ? 'Projeto salvo' : 'Salvando'} /></span> }
function KeyIcon() { const t = useClock(), p = useStore(s => s.project)!, c = T.getClip(p, useStore(s => s.sel)); return <Diamond fill={c && T.keyNear(c, t - c.start) ? 'currentColor' : 'none'} /> }
function Meter() { useClock(15); const v = player.level; return <i className="meter" aria-hidden><i style={{ transform: `scaleX(${Math.min(1, Math.sqrt(v))})` }} className={v > 0.97 ? 'hot' : ''} /></i> }
