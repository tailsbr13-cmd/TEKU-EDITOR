import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, AudioLines, Captions, Eye, EyeOff, Film, Layers, Lock, LockOpen, Music, Plus, Sparkles, Trash2, Type, Volume2, VolumeX, Blend } from 'lucide-react'
import type { Project, Track } from '../core/types'
import * as T from '../core/timeline'
import { newTrack } from '../core/factory'
import { beatsOf } from '../core/rhythm'
import { getVisuals, onVisuals } from '../media/assets'
import { clock, commit, endGesture, player, st, useStore } from './store'
import { captionNote, denoise, matesOf, pick, select, selectMany, stepClip, toggleSelect } from './actions'
import { num, time } from './widgets'
import { onTheme } from './prefs'

export const COLORS: Record<Track['kind'], string> = { main: '#29b6ff', layer: '#5f8bff', text: '#e86bff', effect: '#a36bff', audio: '#2fd6c3' }
const pal = { row: '', row0: '', ruler: '', tick: '', dot: '', wave: '', head: '' }
const readPal = () => { const c = getComputedStyle(document.documentElement), v = (n: string) => c.getPropertyValue(n).trim(); Object.assign(pal, { row: v('--row'), row0: v('--row0'), ruler: v('--ruler'), tick: v('--dim'), dot: v('--raise2'), wave: v('--wave'), head: v('--head') }) }
const RULER = 26, GAP = 4
const hOf = (k: Track['kind'], small: boolean) => (k === 'main' ? (small ? 50 : 62) : k === 'layer' || k === 'audio' ? (small ? 34 : 42) : small ? 26 : 30)
interface Drag { id: string; start: number; track: string; snap: number | null; index?: number; group?: string[]; delta?: number }

export function Timeline() {
  const p = useStore(s => s.project)!, sel = useStore(s => s.sel), pps = useStore(s => s.pps), missing = useStore(s => s.missing), multi = useStore(s => s.multi), preview = useStore(s => s.preview)
  const box = useRef<HTMLDivElement>(null), lanes = useRef<HTMLDivElement>(null), heads = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 800, h: 240 }), [win, setWin] = useState(0), [drag, setDrag] = useState<Drag | null>(null), [menu, setMenu] = useState<string | null>(null)
  const sy = useRef(0), dragRef = useRef<Drag | null>(null); dragRef.current = drag
  const small = size.h < 210
  const rows = useMemo(() => { let y = RULER + GAP; return p.tracks.map(t => { const h = hOf(t.kind, small), r = { t, y, h }; y += h + GAP; return r }) }, [p.tracks, small])
  const total = rows.length ? rows.at(-1)!.y + rows.at(-1)!.h + 40 : 0, maxY = Math.max(0, total - size.h)
  const cx = Math.round(size.w / 2), span = size.w / pps, view = useRef({ rows, pps, cx, size, p, maxY, sel, missing, preview }); view.current = { rows, pps, cx, size, p, maxY, sel, missing, preview }

  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(box.current!); return () => o.disconnect() }, [])
  const paint = useRef(() => {})
  paint.current = () => {
    const v = view.current, t = clock.t; sy.current = Math.min(v.maxY, Math.max(0, sy.current))
    if (lanes.current) lanes.current.style.transform = `translate3d(${v.cx - t * v.pps}px,${-sy.current}px,0)`
    if (heads.current) heads.current.style.transform = `translate3d(0,${-sy.current}px,0)`
    if (cv.current) drawCanvas(cv.current, v, t, sy.current, dragRef.current)
    const w = Math.floor(t / (v.size.w / v.pps)); setWin(x => (x === w ? x : w))
  }
  useEffect(() => { const f = () => paint.current(); clock.subs.add(f); const off = onVisuals(f), th = onTheme(() => { readPal(); f() }); readPal(); f(); return () => { clock.subs.delete(f); off(); th() } }, [])
  useLayoutEffect(() => paint.current())

  /* ---------- gestos ---------- */
  const ptr = useRef(new Map<number, { x: number; y: number }>()), pinch = useRef<{ d: number; pps: number } | null>(null), inertia = useRef(0)
  const zoom = (v: number) => st().set({ pps: Math.min(600, Math.max(2, v)) })
  useEffect(() => {
    const el = box.current!, f = (e: WheelEvent) => {
      e.preventDefault(); const s = st()
      if (e.ctrlKey || e.metaKey) zoom(s.pps * Math.exp(-e.deltaY * 0.002))
      else if (e.shiftKey || (e.target as HTMLElement).closest('.tl-heads')) { sy.current += e.deltaY || e.deltaX; paint.current() }
      else { player.pause(); player.seek(clock.t + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / s.pps) }
    }
    el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f)
  }, [])
  const down = (e: React.PointerEvent) => {
    if (e.button > 0) return
    const tgt = e.target as HTMLElement; if (tgt.closest('.tl-heads,.tl-plus,.tl-key,.tl-menu')) return
    setMenu(null); cancelAnimationFrame(inertia.current)
    ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptr.current.size === 2) { const [a, b] = [...ptr.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), pps: st().pps }; return }
    if (ptr.current.size > 2) return
    const r = box.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, t0 = clock.t, s0 = sy.current, touch = e.pointerType !== 'mouse'
    const el = tgt.closest<HTMLElement>('[data-clip]'), id = el?.dataset.clip, edge = tgt.closest<HTMLElement>('[data-edge]')?.dataset.edge as 'l' | 'r' | undefined
    const c = id ? T.getClip(p, id) : undefined, locked = !!c && !!p.tracks.find(t => t.id === c.trackId)?.locked
    let mode: 'idle' | 'scroll' | 'move' | 'trim' = edge && c && !locked ? 'trim' : 'idle', lx = x0, vx = 0, lt = performance.now()
    let last = { x: x0, y: y0 }, auto = 0
    const wasPlaying = player.playing, mates = c ? matesOf(c.id) : [], group = st().multi.length ? st().multi : mates, inGroup = !!c && group.includes(c.id), whole = () => { if (inGroup && !st().multi.length) selectMany(group) }, adding = !!c && (e.ctrlKey || e.metaKey || e.shiftKey || st().picking), grpMain = inGroup && T.isMain(p, c!)
    const grab = c ? (x0 - r.left - cx) / pps + t0 - c.start : 0, dur0 = c?.dur ?? 0
    const press = touch && c && !edge && !locked ? window.setTimeout(() => { if (mode === 'idle') { mode = 'move'; navigator.vibrate?.(15); if (!inGroup) select(c.id); else whole(); step() } }, 280) : 0
    const candidates = (skip: string): number[] => [0, clock.t, ...(st().project!.markers ?? []).map(m => m.t), ...st().project!.clips.filter(o => o.id !== skip && T.isTimed(o)).flatMap(o => beatsOf(st().project!, o)), ...st().project!.clips.filter(o => o.id !== skip && !(inGroup && group.includes(o.id))).flatMap(o => [o.start, T.end(o)])]
    // ao aparar, os ímãs são os do começo do gesto: as bordas que se movem junto não podem prender o dedo
    const fixed = edge && c ? candidates(c.id) : [], was = p
    const near = (t: number, cs: number[]) => { let b: number | null = null; for (const x of cs) if (Math.abs(x - t) * pps < 9 && (b === null || Math.abs(x - t) < Math.abs(b - t))) b = x; return b }
    const step = () => {
      if (mode !== 'move' || !c) return
      const { rows } = view.current, y = last.y - r.top + sy.current
      let start = Math.max(0, (last.x - r.left - cx) / pps + clock.t - grab), snap: number | null = null
      const cs = candidates(c.id), a = near(start, cs), b = near(start + c.dur, cs)
      if (a !== null) { start = a; snap = a } else if (b !== null) { start = Math.max(0, b - c.dur); snap = b }
      const kind = T.kindFor(c.type), ok = (t: Track) => !t.locked && (t.kind === kind || (t.kind === 'main' && (c.type === 'video' || c.type === 'image')))
      const hit = rows.find(w => y >= w.y - GAP / 2 && y < w.y + w.h + GAP / 2)
      let track = hit && ok(hit.t) ? hit.t.id : y > (rows.at(-1)?.y ?? 0) + (rows.at(-1)?.h ?? 0) ? 'new' : c.trackId
      // em grupo, clipes livres mantêm as trilhas e a distância; os da principal andam em bloco
      if (inGroup) track = c.trackId
      const d: Drag = { id: c.id, start, track, snap }
      if (inGroup && !grpMain) { const lead = Math.min(...st().project!.clips.filter(o => group.includes(o.id) && !T.isMain(st().project!, o)).map(o => o.start)); d.delta = Math.max(start - c.start, -lead); d.start = c.start + d.delta; d.group = group }
      if (track === p.tracks[0].id) {
        const rest = T.mainClips(p).filter(o => grpMain ? !group.includes(o.id) : o.id !== c.id); let i = rest.length, acc = 0
        for (let k = 0; k < rest.length; k++) { if (start + c.dur / 2 < acc + rest[k].dur / 2) { i = k; break } acc += rest[k].dur - (rest[k].trans?.dur ?? 0) }
        d.index = i; d.snap = null; if (grpMain) d.group = group
      }
      setDrag(d)
    }
    const autoscroll = () => { const x = last.x - r.left, v = x < 48 ? -1 : x > r.width - 48 ? 1 : 0; if (v && (mode === 'move')) { player.seek(clock.t + v * 7 / pps); step() } auto = requestAnimationFrame(autoscroll) }
    auto = requestAnimationFrame(autoscroll)
    const move = (ev: PointerEvent) => {
      if (!ptr.current.has(ev.pointerId)) return
      ptr.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
      if (pinch.current) { if (ptr.current.size >= 2) { const [a, b] = [...ptr.current.values()]; zoom(pinch.current.pps * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d) } return }
      if (ev.pointerId !== e.pointerId) return
      const dx = ev.clientX - x0, dy = ev.clientY - y0; last = { x: ev.clientX, y: ev.clientY }
      if (mode === 'idle' && Math.hypot(dx, dy) > (touch ? 8 : 4)) { clearTimeout(press); mode = c && !touch && !locked ? 'move' : 'scroll'; if (mode === 'scroll') player.pause(); else if (!inGroup) select(c!.id); else if (mode === 'move') whole() }
      if (mode === 'scroll') {
        const now = performance.now(); vx = 0.7 * vx + 0.3 * (ev.clientX - lx) / Math.max(1, now - lt); lx = ev.clientX; lt = now
        sy.current = s0 - dy; player.seek(t0 - dx / pps); paint.current()
      } else if (mode === 'move') step()
      else if (mode === 'trim' && c) {
        commit(d => {
          const x = T.getClip(d, c.id)!
          if (edge === 'r') { let t = x.start + dur0 + dx / pps; t = near(t, fixed) ?? T.snapFrame(t, d.fps); T.trimClip(d, c.id, 'r', t) }
          else { let want = dx / pps; if (!T.isMain(d, x)) { const s = c.start + want; want = (near(s, fixed) ?? T.snapFrame(s, d.fps)) - c.start } T.trimClip(d, c.id, 'l', x.start + want - (dur0 - x.dur)) }
        }, 'trim' + c.id + e.timeStamp, true)
      }
    }
    const up = (ev: PointerEvent) => {
      ptr.current.delete(ev.pointerId); if (ptr.current.size < 2) pinch.current = null
      if (ev.pointerId !== e.pointerId) return
      clearTimeout(press); cancelAnimationFrame(auto); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up)
      const d = dragRef.current
      if (mode === 'move' && c && ev.type === 'pointerup') { step(); const q = dragRef.current ?? d; if (q) commit(x => {
        if (q.group) { if (q.index !== undefined) T.moveMainBlock(x, q.group, q.index); else T.shiftClips(x, q.group, q.delta ?? 0); T.pruneTracks(x); return }
        let tr = q.track; if (tr === 'new') { const n = newTrack(T.kindFor(c.type)); T.addTrack(x, n); tr = n.id }
        T.moveClip(x, c.id, q.start, tr); T.pruneTracks(x)
      }) }
      setDrag(null)
      if (mode === 'trim') { endGesture(); captionNote(was) }
      if (mode === 'idle' && ev.type === 'pointerup' && !pinch.current) {
        if (c && adding) toggleSelect(c.id)
        else if (c) pick(c.id)
        else { const x = ev.clientX - r.left, y = ev.clientY - r.top; const mk = y < RULER ? st().project!.markers?.find(m => Math.abs((m.t - clock.t) * pps + cx - x) < 9) : undefined; if (y < RULER || ev.pointerType === 'mouse') player.seek(mk ? mk.t : clock.t + (x - cx) / pps); if (y >= RULER) select(null) }
      }
      if (mode === 'scroll' && Math.abs(vx) > 0.25 && !wasPlaying) { let v = vx, tp = performance.now(); const f = () => { const n = performance.now(), dt = n - tp; tp = n; v *= Math.pow(0.995, dt); player.seek(clock.t - v * dt / pps); if (Math.abs(v) > 0.03) inertia.current = requestAnimationFrame(f) }; inertia.current = requestAnimationFrame(f) }
    }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }

  const lo = (win - 1) * span, hi = (win + 2) * span, tid0 = p.tracks[0].id
  const shown = p.clips.filter(c => (T.end(c) > lo && c.start < hi) || c.id === sel)
  const main = T.mainClips(p)
  return <div className="tl" ref={box} onPointerDown={down}>
    <canvas ref={cv} />
    <div className="tl-lanes" ref={lanes}>
      {shown.map(c => {
        const r = rows.find(x => x.t.id === c.trackId); if (!r) return null
        const dr = drag?.id === c.id ? drag : null, along = !dr && drag?.group?.includes(c.id) && drag.delta !== undefined && !T.isMain(p, c)
        let y = r.y, h = r.h, left = along ? Math.max(0, c.start + drag!.delta!) : c.start
        if (dr) { const rr = rows.find(x => x.t.id === dr.track); y = rr ? rr.y : rows.at(-1)!.y + rows.at(-1)!.h + GAP; h = rr?.h ?? r.h; left = dr.start }
        const solo = c.id === sel && !multi.length, on = solo || multi.includes(c.id), w = c.dur * pps, A = c.type === 'video' ? Film : c.type === 'audio' ? Music : c.type === 'image' ? Layers : c.type === 'effect' ? Sparkles : c.caption ? Captions : Type
        return <div key={c.id} data-clip={c.id} role="button" tabIndex={0} onKeyDown={e => { if (e.target === e.currentTarget && stepClip(c.id, e)) { e.preventDefault(); e.stopPropagation() } }} aria-label={`${c.name || c.text}, ${time(c.start)} a ${time(T.end(c))}`} aria-pressed={on}
          className={`tl-clip k-${r.t.kind} ${on ? 'on' : ''} ${dr ? 'drag' : ''} ${r.t.hidden ? 'off' : ''}`} style={{ left: left * pps, top: y, width: Math.max(4, w - 1), height: h, '--c': COLORS[r.t.kind] } as React.CSSProperties}>
          {w > 34 && <span className="tl-label" style={{ transform: `translateX(0)` }}><A />
            {c.type === 'text' ? c.text : c.type === 'video' || c.type === 'image' ? '' : c.name}
            {c.ramp ? <b>〰 {c.speed.toFixed(1).replace('.', ',')}x</b> : c.speed !== 1 && <b>{num(c.speed, 2).replace(/,?0+$/, '')}x</b>}{c.reversed && <b>◄◄</b>}{c.muted && T.isTimed(c) && <VolumeX />}{c.denoise?.on && <AudioLines />}{missing.includes(c.assetId ?? '') && <b className="bad">arquivo ausente</b>}
          </span>}
          {solo && !r.t.locked && <><i className="tl-h l" data-edge="l" /><i className="tl-h r" data-edge="r" /></>}
          {solo && [...new Set([...c.keys, ...Object.values(c.auto ?? {}).flat()].map(k => +k.t.toFixed(3)))].map(k => <button key={k} className="tl-key" style={{ left: k * pps }} aria-label={`Keyframe em ${num(k, 2)} s`} onClick={() => player.seek(c.start + k)} />)}
        </div>
      })}
      {!drag && main.slice(1).map((c, i) => c.start > lo && c.start < hi && Math.min(c.dur, main[i].dur) * pps > 20 &&
        <button key={c.id} className={`tl-plus ${c.trans ? 'on' : ''}`} style={{ left: (c.start + (c.trans?.dur ?? 0) / 2) * pps, top: rows[0].y + rows[0].h / 2 }} aria-label={c.trans ? 'Trocar transição' : 'Escolher transição'} title={c.trans ? 'Trocar transição' : 'Escolher transição'} onClick={() => select(c.id, 'trans')}>{c.trans ? <Blend /> : <Plus />}</button>)}
    </div>
    <div className="tl-heads"><div ref={heads}>{rows.map(({ t, y, h }) => {
      const A = t.kind === 'main' ? Film : t.kind === 'layer' ? Layers : t.kind === 'text' ? (t.name.startsWith('Leg') ? Captions : Type) : t.kind === 'effect' ? Sparkles : Music
      return <button key={t.id} style={{ top: y, height: h, color: COLORS[t.kind] }} className={menu === t.id ? 'on' : ''} title={t.name} aria-label={`Trilha ${t.name}: opções`} onClick={() => setMenu(menu === t.id ? null : t.id)}><A />{t.muted && <VolumeX />}{t.hidden && <EyeOff />}{t.locked && <Lock />}</button>
    })}</div></div>
    {menu && <TrackMenu id={menu} close={() => setMenu(null)} />}
    <div className="tl-head" /><div className="tl-line" />
    {!p.clips.length && <div className="tl-empty">Toque em <b>Mídia</b> ou arraste arquivos para cá</div>}
    {drag && drag.track !== tid0 && drag.snap !== null && <div className="tl-snap" style={{ left: cx + (drag.snap - clock.t) * pps }} />}
  </div>
}

function TrackMenu({ id, close }: { id: string; close: () => void }) {
  const p = useStore(s => s.project)!, t = p.tracks.find(x => x.id === id), i = p.tracks.findIndex(x => x.id === id); if (!t) return null
  const set = (f: (t: Track) => void) => { commit(d => f(d.tracks.find(x => x.id === id)!)) }
  const clips = p.clips.filter(c => c.trackId === id), sound = clips.filter(c => T.hasAudio(p, c))
  return <div className="tl-menu" role="menu"><strong>{t.name}</strong>
    {t.kind !== 'audio' && <button onClick={() => set(x => { x.hidden = !x.hidden })}>{t.hidden ? <><Eye />Mostrar</> : <><EyeOff />Ocultar</>}</button>}
    {sound.length > 0 && <button onClick={() => set(x => { x.muted = !x.muted })}>{t.muted ? <><Volume2 />Ativar som</> : <><VolumeX />Silenciar</>}</button>}
    <button onClick={() => set(x => { x.locked = !x.locked })}>{t.locked ? <><LockOpen />Desbloquear</> : <><Lock />Bloquear</>}</button>
    {sound.length > 0 && <button onClick={() => { close(); void denoise(sound.map(c => c.id), 0.85) }}><AudioLines />Remover ruído da trilha</button>}
    {i > 1 && <button onClick={() => commit(d => T.moveTrack(d, id, -1))}><ArrowUp />Subir (fica atrás)</button>}
    {i > 0 && i < p.tracks.length - 1 && <button onClick={() => commit(d => T.moveTrack(d, id, 1))}><ArrowDown />Descer (fica à frente)</button>}
    {i > 0 && !t.locked && <button className="danger" onClick={() => { close(); commit(d => T.deleteClips(d, clips.map(c => c.id))) }}><Trash2 />Excluir trilha</button>}
  </div>
}

type View = { rows: { t: Track; y: number; h: number }[]; pps: number; cx: number; size: { w: number; h: number }; p: Project; sel: string | null; missing: string[]; preview: ReturnType<typeof st>['preview'] }
/** Miniaturas, ondas sonoras e régua em um único canvas do tamanho da tela: o custo não cresce com o projeto. */
function drawCanvas(cv: HTMLCanvasElement, v: View, t: number, sy: number, drag: Drag | null) {
  const d = Math.min(2, devicePixelRatio || 1), W = Math.round(v.size.w * d), H = Math.round(v.size.h * d)
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
  const g = cv.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, v.size.w, v.size.h)
  const X = (s: number) => v.cx + (s - t) * v.pps, w = v.size.w
  for (const r of v.rows) { g.fillStyle = r.t.kind === 'main' ? pal.row0 : pal.row; g.fillRect(0, r.y - sy, w, r.h) }
  const row = new Map(v.rows.map(r => [r.t.id, r]))
  for (const c of v.p.clips) {
    const dr = drag?.id === c.id ? drag : null, r = row.get(dr ? dr.track : c.trackId) ?? (dr ? { ...v.rows.at(-1)!, y: v.rows.at(-1)!.y + v.rows.at(-1)!.h + GAP } : undefined); if (!r) continue
    const x = X(dr ? dr.start : drag?.group?.includes(c.id) && drag.delta !== undefined && c.trackId !== v.p.tracks[0].id ? c.start + drag.delta : c.start), cw = c.dur * v.pps - 1, y = r.y - sy; if (x > w || x + cw < 0 || y > v.size.h || y + r.h < RULER) continue
    const a = Math.max(x, -4), b = Math.min(x + cw, w + 4), kind = row.get(c.trackId)!.t.kind
    g.save(); g.beginPath(); g.roundRect(x, y, Math.max(3, cw), r.h, 5); g.clip()
    g.fillStyle = COLORS[kind]; g.globalAlpha = row.get(c.trackId)!.t.hidden ? 0.25 : c.type === 'audio' ? 0.32 : c.type === 'video' || c.type === 'image' ? 0.35 : 0.9
    g.fillRect(a, y, b - a, r.h); if (g.globalAlpha > 0.3) g.globalAlpha = 1
    const z = c.assetId ? getVisuals(c.assetId) : undefined, as = T.getAsset(v.p, c.assetId)
    if (z && as && c.type !== 'audio' && z.img && z.n) {
      const tw = z.tw * r.h / z.th
      for (let k = Math.floor((a - x) / tw); x + k * tw < b; k++) {
        const s = c.type === 'image' ? 0 : T.sourceTime(c, c.start + (k + 0.5) * tw / v.pps), i = Math.min(z.n - 1, Math.max(0, Math.floor(s / Math.max(0.01, as.dur) * z.n)))
        g.drawImage(z.img, i * z.tw, 0, z.tw, z.th, x + k * tw, y, tw + 0.5, r.h)
      }
    }
    if (z?.peaks && !c.muted && (c.type === 'audio' || kind === 'main')) {
      const vh = c.type === 'audio' ? r.h : r.h * 0.34, base = c.type === 'audio' ? y + r.h / 2 : y + r.h
      if (c.type !== 'audio') { g.fillStyle = 'rgba(12,18,20,.55)'; g.fillRect(a, base - vh, b - a, vh) }
      g.fillStyle = c.type === 'audio' ? pal.wave : '#c9ecff'; g.beginPath()
      for (let px = Math.floor(a / 2) * 2; px < b; px += 2) {
        const s0 = (px - x) / v.pps, i0 = Math.floor(T.sourceTime(c, c.start + s0) * z.pps), i1 = Math.max(i0 + 1, Math.floor(T.sourceTime(c, c.start + s0 + 2 / v.pps) * z.pps)); let m = 0
        for (let i = Math.max(0, i0), st = Math.max(1, Math.floor((i1 - i0) / 8)); i < i1 && i < z.peaks.length; i += st) if (z.peaks[i] > m) m = z.peaks[i]
        const q = Math.min(1, m / 255 * T.gainAt(c, Math.max(0, s0))) * vh * (c.type === 'audio' ? 0.46 : 0.92)
        if (c.type === 'audio') g.rect(px, base - q, 1.3, q * 2 + 0.6); else g.rect(px, base - q, 1.3, q)
      }
      g.fill()
    }
    if (c.type === 'audio' && (c.fadeIn || c.fadeOut)) { g.fillStyle = 'rgba(12,18,20,.45)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + c.fadeIn * v.pps, y); g.lineTo(x, y + r.h); const e = x + cw; g.moveTo(e, y); g.lineTo(e - c.fadeOut * v.pps, y); g.lineTo(e, y + r.h); g.fill() }
    if (c.trans && kind === 'main' && !dr) { const tw = c.trans.dur * v.pps, m = g.createLinearGradient(x, 0, x + tw, 0); m.addColorStop(0, 'rgba(34,184,255,.75)'); m.addColorStop(1, 'rgba(232,107,255,.45)'); g.fillStyle = m; g.fillRect(x, y, tw, r.h) }
    if (as?.beats && T.isTimed(c) && v.preview?.id !== c.id && as.beats.bpm / 60 * 7 < v.pps * 2) { g.fillStyle = '#ffd23f'; g.globalAlpha = .85; for (const q of beatsOf(v.p, c)) { const u = X(q) + x - X(c.start); if (u > a && u < b) { g.beginPath(); g.arc(u, y + r.h - 4, 2, 0, 7); g.fill() } } g.globalAlpha = 1 }
    const pv = v.preview?.id === c.id ? v.preview : null
    if (pv) {
      g.fillStyle = 'rgba(255,60,95,.62)'; for (const [q, e] of pv.ranges) g.fillRect(x + q * v.pps, y, Math.max(1, (e - q) * v.pps), r.h)
      g.fillStyle = '#ffd23f'; for (const q of pv.cuts) g.fillRect(x + q * v.pps - 1, y, 2, r.h)
    }
    g.restore()
  }
  if (drag?.index !== undefined) { const m = T.mainClips(v.p).filter(c => c.id !== drag.id && !drag.group?.includes(c.id)), r = v.rows[0], c = m[drag.index], s = c ? c.start : m.length ? T.end(m.at(-1)!) : 0; g.fillStyle = pal.head; g.fillRect(X(s) - 2, r.y - sy - 3, 4, r.h + 6) }
  // régua
  g.fillStyle = pal.ruler; g.fillRect(0, 0, w, RULER)
  const steps = [1 / 30, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600], s = steps.find(x => x * v.pps >= 74) ?? 1200
  g.font = '500 11px "Archivo Variable", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'
  for (let k = Math.max(0, Math.floor((t - v.cx / v.pps) / s)); X(k * s) < w + 40; k++) {
    const x = X(k * s); g.fillStyle = pal.tick; g.fillText(s < 1 ? num(k * s, s < 0.1 ? 2 : s === 0.25 ? 2 : 1) : time(k * s), x, RULER / 2)
    g.fillStyle = pal.dot; g.beginPath(); g.arc(x + s * v.pps / 2, RULER / 2, 1.6, 0, 7); g.fill()
  }
  for (const m of v.p.markers ?? []) {
    const x = X(m.t); if (x < -200 || x > w + 10) continue
    g.fillStyle = m.color; g.globalAlpha = .45; g.fillRect(x - .5, RULER, 1, v.size.h); g.globalAlpha = 1
    g.beginPath(); g.moveTo(x - 5, 3); g.lineTo(x + 5, 3); g.lineTo(x + 5, 14); g.lineTo(x, 20); g.lineTo(x - 5, 14); g.fill()
    if (m.label) { g.font = '650 11px "Archivo Variable", sans-serif'; g.textAlign = 'left'; const tw = Math.min(140, g.measureText(m.label).width); g.fillStyle = pal.ruler; g.fillRect(x + 7, 3, tw + 6, 18); g.fillStyle = pal.tick; g.fillText(m.label, x + 10, RULER / 2, 140); g.textAlign = 'center' }
  }
}
