/** Galeria de transições: cada cartão mostra a transição de verdade, com os dois clipes da emenda. */
import { useEffect, useRef, useState } from 'react'
import { Ban, Check, Play } from 'lucide-react'
import type { Clip, Project } from '../core/types'
import * as T from '../core/timeline'
import { TRANSITIONS, TRANS_GROUPS } from '../engine/looks'
import { TRANS, transIndex, VERT } from '../engine/shaders'
import { getVisuals, onVisuals } from '../media/assets'
import { commit, player, st, toast, useStore } from './store'
import { Seg, Slider } from './widgets'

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
class Demo {
  private c = new OffscreenCanvas(W, H); private gl = this.c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }); private u: Record<string, WebGLUniformLocation | null> = {}; private tex: WebGLTexture[] = []
  constructor() {
    const gl = this.gl; if (!gl) return
    const p = gl.createProgram()!
    for (const [t, s] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, TRANS]] as const) { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(p, sh) }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); gl.useProgram(p)
    for (const n of ['a', 'b', 'k', 'ty', 'ar', 'uM', 'uSize']) this.u[n] = gl.getUniformLocation(p, n)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.tex = [gl.createTexture()!, gl.createTexture()!]
    gl.uniform1i(this.u.a, 0); gl.uniform1i(this.u.b, 1); gl.uniform1f(this.u.ar, W / H); gl.uniform2f(this.u.uSize, W, H); gl.uniformMatrix3fv(this.u.uM, false, [W, 0, 0, 0, -H, 0, 0, H, 1]); gl.viewport(0, 0, W, H)
  }
  stills(a: OffscreenCanvas, b: OffscreenCanvas) {
    const gl = this.gl; if (!gl) return
    ;[a, b].forEach((s, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v) })
  }
  draw(id: string, k: number, to: CanvasRenderingContext2D) { const gl = this.gl; if (!gl || gl.isContextLost()) return; gl.uniform1i(this.u.ty, transIndex(id)); gl.uniform1f(this.u.k, k); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); to.drawImage(this.c, 0, 0) }
  close() { this.gl?.getExtension('WEBGL_lose_context')?.loseContext() }
}

export function TransPicker({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, main = T.mainClips(p), i = main.findIndex(x => x.id === c.id), prev = main[i - 1]
  const [grp, setGrp] = useState(() => TRANSITIONS.find(t => t.id === c.trans?.type)?.group ?? 'tudo'), grid = useRef<HTMLDivElement>(null)
  const same = !!prev && prev.assetId === c.assetId, flow = same && T.canJoin(p, prev, { ...c, start: T.end(prev) })
  useEffect(() => {
    if (!prev) return
    const demo = new Demo(), load = () => demo.stills(still(p, prev, true, same ? '#1d8dff' : null, '#1b6fd0'), still(p, c, false, same ? '#ff3fae' : null, '#c23fd0'))
    load(); const off = onVisuals(load), calm = matchMedia('(prefers-reduced-motion:reduce)').matches; let raf = 0, last = -1e9
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      // enquanto o vídeo toca, os cartões param: o processador fica para a prévia
      if (now - last < 60 || (player.playing && last > 0)) return
      last = now; const box = grid.current?.closest('.panel-b')?.getBoundingClientRect(), q = (now % 2200) / 2200, k = calm ? 0.5 : Math.min(1, Math.max(0, (q - 0.12) / 0.62))
      grid.current?.querySelectorAll('canvas').forEach(cv => { const r = cv.getBoundingClientRect(); if (box && (r.bottom < box.top || r.top > box.bottom)) return; demo.draw(cv.dataset.t!, k, cv.getContext('2d')!) })
    }
    raf = requestAnimationFrame(tick); return () => { cancelAnimationFrame(raf); off(); demo.close() }
  }, [prev?.id, c.id, prev?.assetId, c.assetId])
  if (!prev) return <p className="hint">A transição fica entre dois clipes. Este é o primeiro da linha do tempo.</p>
  const max = Math.max(0.1, Math.min(prev.dur - (prev.trans?.dur ?? 0), c.dur, 5) * 0.9), cur = c.trans?.type ?? 'none'
  const set = (f: (x: Clip) => void, key = '') => commit(d => { const b = T.mainPositions(d); f(T.getClip(d, c.id)!); T.relayout(d, b) }, key)
  const play = () => { const x = T.getClip(st().project!, c.id); if (!x) return; player.pause(); player.seek(Math.max(0, x.start - 0.5)); void player.play() }
  const pick = (id: string) => { if (id === 'none') { player.pause(); set(x => { delete x.trans }); return } set(x => { x.trans = { type: id, dur: Math.min(max, x.trans?.dur ?? 0.8) } }); play() }
  const list = TRANSITIONS.filter(t => grp === 'tudo' || t.group === grp)
  return <><Seg value={grp} options={[['tudo', 'Todas'], ...TRANS_GROUPS]} onChange={setGrp} label="Tipo de transição" />
    {c.trans && <><Slider label="Duração (s)" value={c.trans.dur} def={0.8} min={0.1} max={max} step={0.05} fmt={v => v.toFixed(2)} onChange={v => set(x => { x.trans!.dur = v }, 'td')} />
      <div className="btns"><button className="btn" onClick={play}><Play />Ver de novo</button>{main.length > 2 && <button className="btn" onClick={() => { const tr = c.trans!; commit(d => { const b = T.mainPositions(d); T.mainClips(d).slice(1).forEach(x => { x.trans = { ...tr } }); T.relayout(d, b) }); toast('Transição aplicada em todas as emendas.') }}>Usar em todas</button>}</div></>}
    {flow && <p className="hint">Os dois lados são continuação do mesmo vídeo. Aqui, as de movimento e forma aparecem mais que Dissolver.</p>}
    <div className="trans" ref={grid}><button data-trans="none" aria-pressed={cur === 'none'} className={cur === 'none' ? 'on' : ''} onClick={() => pick('none')}><i><Ban /></i><span>Nenhuma</span></button>
      {list.map(t => <button key={t.id} data-trans={t.id} aria-pressed={cur === t.id} className={cur === t.id ? 'on' : ''} onClick={() => pick(t.id)}><i><canvas data-t={t.id} width={W} height={H} />{cur === t.id && <b><Check /></b>}</i><span>{t.name}</span></button>)}</div></>
}
