import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { baseSize } from '../engine/compositor'
import { animAt } from '../engine/looks'
import * as T from '../core/timeline'
import type { Clip, Project } from '../core/types'
import { clock, endGesture, player, useStore } from './store'
import { select, transform } from './actions'

const box = (p: Project, c: Clip, t: number, w: number, h: number) => {
  const lt = Math.max(0, Math.min(c.dur, t - c.start)), f = T.transformAt(c, lt), a = animAt(c, lt), [bw, bh] = baseSize(p, c, w, h)
  return { x: w * (0.5 + f.x + a.dx), y: h * (0.5 + f.y + a.dy), w: bw * f.scale, h: bh * f.scale, r: f.rotation, f }
}
export function Stage() {
  const p = useStore(s => s.project)!, sel = useStore(s => s.sel), playing = useStore(s => s.playing)
  const wrap = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), hud = useRef<HTMLDivElement>(null), guide = useRef<HTMLDivElement>(null)
  const [s, setS] = useState({ w: 320, h: 180 })
  useLayoutEffect(() => {
    const f = () => { const r = wrap.current!.getBoundingClientRect(), k = Math.min(r.width / p.w, r.height / p.h); setS({ w: Math.max(2, Math.floor(p.w * k)), h: Math.max(2, Math.floor(p.h * k)) }) }
    f(); const o = new ResizeObserver(f); o.observe(wrap.current!); return () => o.disconnect()
  }, [p.w, p.h])
  useEffect(() => { player.attach(cv.current!) }, [])
  useEffect(() => { const k = Math.min(1, 1280 / Math.max(p.w, p.h), Math.max(1, devicePixelRatio) * Math.max(s.w / p.w, s.h / p.h) * 1.1); player.resize(Math.max(2, Math.round(p.w * k)), Math.max(2, Math.round(p.h * k))) }, [s, p.w, p.h])

  const c = T.getClip(p, sel), edit = c && T.isVisual(c) && !(c.type === 'effect' && !c.effect!.region) ? c : null
  const place = useRef(() => {})
  place.current = () => {
    const el = hud.current; if (!el) return
    const on = edit && !player.playing && clock.t >= edit.start - 1e-3 && clock.t < T.end(edit) + 1e-3
    el.style.display = on ? '' : 'none'; if (!on) return
    const b = box(p, edit, Math.min(clock.t, T.end(edit) - 0.001), s.w, s.h)
    el.style.width = `${b.w}px`; el.style.height = `${b.h}px`; el.style.transform = `translate(${b.x - b.w / 2}px,${b.y - b.h / 2}px) rotate(${b.r}deg)`
  }
  useEffect(() => { const f = () => place.current(); clock.subs.add(f); return () => { clock.subs.delete(f) } }, [])
  useLayoutEffect(() => place.current())

  const pts = useRef(new Map<number, { x: number; y: number }>())
  const down = (e: React.PointerEvent) => {
    if (e.button > 0) return
    e.preventDefault(); player.pause()
    const r = cv.current!.getBoundingClientRect(), handle = (e.target as HTMLElement).dataset.h, lx = e.clientX - r.left, ly = e.clientY - r.top
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size > 1) return
    let cur = edit
    if (!handle) {
      // toca no elemento mais à frente sob o dedo
      const order = [...p.tracks.keys()].reverse()
      const hit = order.flatMap(i => p.tracks[i].hidden || p.tracks[i].locked ? [] : p.clips.filter(x => x.trackId === p.tracks[i].id)).find(x => {
        if (!T.isVisual(x) || (x.type === 'effect' && !x.effect!.region) || clock.t < x.start || clock.t >= T.end(x)) return false
        const b = box(p, x, clock.t, s.w, s.h), a = -b.r * Math.PI / 180, dx = lx - b.x, dy = ly - b.y
        return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 + 6 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2 + 6
      })
      if (hit?.id !== cur?.id) { select(hit?.id ?? null); cur = hit && T.isVisual(hit) ? hit : null }
    }
    if (!cur) { pts.current.clear(); return }
    const b0 = box(p, cur, clock.t, s.w, s.h), d0 = Math.hypot(lx - b0.x, ly - b0.y), a0 = Math.atan2(ly - b0.y, lx - b0.x)
    let pin: { d: number; a: number; s: number; r: number } | null = null, moved = false
    const move = (ev: PointerEvent) => {
      if (!pts.current.has(ev.pointerId)) return
      pts.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
      if (pts.current.size >= 2) {
        const [a, b] = [...pts.current.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(b.y - a.y, b.x - a.x)
        pin ??= { d, a: an, s: b0.f.scale, r: b0.f.rotation }
        transform({ scale: clampS(pin.s * d / pin.d), rotation: snapR(pin.r + (an - pin.a) * 180 / Math.PI) }, 'gesto'); return
      }
      if (pin || ev.pointerId !== e.pointerId) return
      const x = ev.clientX - r.left, y = ev.clientY - r.top
      if (!moved && Math.hypot(x - lx, y - ly) < 4) return
      moved = true
      if (handle) {
        const d = Math.hypot(x - b0.x, y - b0.y), a = Math.atan2(y - b0.y, x - b0.x)
        transform({ scale: clampS(b0.f.scale * d / Math.max(8, d0)), rotation: snapR(b0.f.rotation + (a - a0) * 180 / Math.PI) }, 'gesto')
      } else {
        let nx = b0.f.x + (x - lx) / s.w, ny = b0.f.y + (y - ly) / s.h; const gx = Math.abs(nx) < 0.012, gy = Math.abs(ny) < 0.012
        if (gx) nx = 0; if (gy) ny = 0
        guide.current!.className = `guides ${gx ? 'gx' : ''} ${gy ? 'gy' : ''}`
        transform({ x: nx, y: ny }, 'gesto')
      }
    }
    const up = (ev: PointerEvent) => { pts.current.delete(ev.pointerId); if (pts.current.size) return; removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); guide.current && (guide.current.className = 'guides'); endGesture() }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
  return <div className="stage" ref={wrap}>
    <div className="screen" style={{ width: s.w, height: s.h }} onPointerDown={down} onDoubleClick={() => { if (c?.type === 'text') select(c.id, 'text') }}>
      <canvas id="preview" ref={cv} aria-label="Prévia do vídeo" />
      <div className="guides" ref={guide} />
      {edit && !playing && <div className="hud" ref={hud} style={{ display: 'none' }}>{['tl', 'tr', 'bl', 'br'].map(h => <i key={h} data-h={h} className={`h-${h}`} />)}</div>}
    </div>
  </div>
}
const clampS = (v: number) => Math.min(20, Math.max(0.03, v))
const snapR = (d: number) => { d = ((d + 180) % 360 + 360) % 360 - 180; for (const a of [-180, -90, 0, 90, 180]) if (Math.abs(d - a) < 3) return a === -180 ? 180 : a; return d }
