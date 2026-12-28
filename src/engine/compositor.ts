import type { Clip, Project, Transform } from '../core/types'
import { end, sourceTime, transformAt, getAsset } from '../core/timeline'
import { animAt, BLENDS, FILTERS } from './looks'
import { rasterText } from './text'
import { curveTable, luts } from './color'
import { mattes } from './matte'
import * as SH from './shaders'

export interface Frame { source: TexImageSource; w: number; h: number; key: unknown; mip?: boolean; /** segundo do arquivo original deste quadro */ t?: number }
export interface FrameProvider { frame(c: Clip, srcTime: number): Frame | null }
interface Tex { tex: WebGLTexture; w: number; h: number; key?: unknown; used: number; mip: boolean }
interface Fbo { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }
interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation> }

/** Tamanho base (px) de uma camada com escala 1. */
export function baseSize(p: Project, c: Clip, W: number, H: number): [number, number] {
  if (c.type === 'effect') return [c.effect!.w * W, c.effect!.h * H]
  if (c.type === 'text') { const r = rasterText(c, 0, Math.min(W, H) / 1080, W, 1); return [r.w, r.h] }
  const a = getAsset(p, c.assetId); if (!a?.w) return [W, H]
  const w = a.w * (1 - c.crop.l - c.crop.r), h = a.h * (1 - c.crop.t - c.crop.b)
  const s = c.fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h)
  return [w * s, h * s]
}

export class Compositor {
  gl: WebGL2RenderingContext
  private progs = new Map<string, Prog>(); private fbos = new Map<string, Fbo>(); private texs = new Map<string, Tex>()
  private aux = new Map<string, { tex: WebGLTexture; used: number }>(); private tick = 0; private maxTex: number; lost = false
  constructor(public canvas: HTMLCanvasElement | OffscreenCanvas, preserve = false) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: preserve, powerPreference: 'high-performance' }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('Este aparelho não oferece WebGL 2, necessário para compor o vídeo.')
    this.gl = gl
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true })
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.progs.clear(); this.fbos.clear(); this.texs.clear(); this.aux.clear(); this.init() })
    this.init()
  }
  private init() {
    const gl = this.gl
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.disable(gl.DEPTH_TEST); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  }
  private prog(name: string, frag: string): Prog {
    let p = this.progs.get(name); const gl = this.gl
    if (!p) {
      const pr = gl.createProgram()!
      for (const [t, s] of [[gl.VERTEX_SHADER, SH.VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
        const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh)
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader ${name}: ${gl.getShaderInfoLog(sh)}`)
        gl.attachShader(pr, sh)
      }
      gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr)
      const u: Prog['u'] = {}
      for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(pr, i)!; u[a.name] = gl.getUniformLocation(pr, a.name)! }
      this.progs.set(name, (p = { p: pr, u }))
    }
    gl.useProgram(p.p); return p
  }
  private fbo(name: string, w: number, h: number): Fbo {
    w = Math.max(1, Math.min(this.maxTex, Math.round(w))); h = Math.max(1, Math.min(this.maxTex, Math.round(h)))
    const gl = this.gl; let f = this.fbos.get(name)
    if (f && f.w === w && f.h === h) return f
    if (f) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb) }
    const tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.params()
    const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    this.fbos.set(name, (f = { fb, tex, w, h })); return f
  }
  private params(mip = false) {
    const gl = this.gl
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  private upload(id: string, f: Frame): Tex | null {
    const gl = this.gl; let t = this.texs.get(id)
    if (t && t.key === f.key) { t.used = this.tick; return t }
    if (!t) { t = { tex: gl.createTexture()!, w: 0, h: 0, used: 0, mip: !!f.mip }; this.texs.set(id, t); gl.bindTexture(gl.TEXTURE_2D, t.tex); this.params(t.mip) }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.source) } catch { if (!t.w) return null }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    if (t.mip) gl.generateMipmap(gl.TEXTURE_2D)
    t.w = f.w; t.h = f.h; t.key = f.key; t.used = this.tick
    return t
  }
  private curveTex(c: NonNullable<Clip['curves']>) {
    const key = 'c' + JSON.stringify(c), gl = this.gl; let t = this.aux.get(key)
    if (!t) { t = { tex: gl.createTexture()!, used: 0 }; this.aux.set(key, t); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTable(c)); this.params() }
    t.used = this.tick; return t.tex
  }
  private lutTex(id: string) {
    const l = luts.get(id), gl = this.gl; if (!l) return null
    let t = this.aux.get(id)
    if (!t) {
      t = { tex: gl.createTexture()!, used: 0 }; this.aux.set(id, t); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, t.tex)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, l.size, l.size, l.size, 0, gl.RGBA, gl.FLOAT, l.data)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v)
    }
    t.used = this.tick; return t.tex
  }
  private maskTex(id: string, m: { px: Uint8Array; w: number; h: number; key: string }) {
    const gl = this.gl, k = 'm' + id; let t = this.aux.get(k) as { tex: WebGLTexture; used: number; key?: string } | undefined
    if (!t) { t = { tex: gl.createTexture()!, used: 0 }; this.aux.set(k, t); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t.tex); this.params() }
    if (t.key !== m.key) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.w, m.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.px); t.key = m.key }
    t.used = this.tick; return t.tex
  }
  private held = new Map<string, { px: Uint8Array; w: number; h: number; key: string }>()
  private bind(unit: number, tex: WebGLTexture, loc: WebGLUniformLocation) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit) }
  private target(f: Fbo | null, w: number, h: number) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, f?.fb ?? null); gl.viewport(0, 0, w, h) }
  private quad(pr: Prog, w: number, h: number, m?: number[]) {
    const gl = this.gl; gl.uniform2f(pr.u.uSize, w, h); gl.uniformMatrix3fv(pr.u.uM, false, m ?? [w, 0, 0, 0, h, 0, 0, 0, 1]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  private copy(src: WebGLTexture, dst: Fbo | null, w: number, h: number, flip = 0) {
    const gl = this.gl; this.target(dst, w, h); gl.disable(gl.BLEND)
    const pr = this.prog('copy', SH.COPY); this.bind(0, src, pr.u.t); gl.uniform1f(pr.u.uFlip, flip); this.quad(pr, w, h)
  }
  /** Desfoque gaussiano separável feito em resolução reduzida. */
  private blur(src: WebGLTexture, w: number, h: number, radius: number, slot: string): WebGLTexture {
    const s = Math.max(1, radius / 5), a = this.fbo(slot + 'a', w / s, h / s), b = this.fbo(slot + 'b', w / s, h / s), gl = this.gl
    const step = radius / s / 5
    this.copy(src, a, a.w, a.h)
    for (let i = 0; i < 2; i++) for (const [from, to, dx, dy] of [[a, b, step / a.w, 0], [b, a, 0, step / a.h]] as const) {
      this.target(to, to.w, to.h); const pr = this.prog('blur', SH.BLUR); this.bind(0, from.tex, pr.u.t); gl.uniform2f(pr.u.uD, dx, dy); this.quad(pr, to.w, to.h)
    }
    return a.tex
  }

  /** Desenha uma camada (vídeo, imagem ou texto) sobre `dst`. */
  private layer(p: Project, c: Clip, t: number, dst: Fbo, W: number, H: number, fp: FrameProvider, main: boolean) {
    const gl = this.gl, lt = Math.min(c.dur, Math.max(0, t - c.start)), an = animAt(c, lt), tf = transformAt(c, lt)
    const op = tf.opacity * an.a; if (op <= 0.001) return
    let ft: number | undefined, tex: Tex | null, bw: number, bh: number
    const scale = tf.scale * an.s
    if (c.type === 'text') {
      const k = Math.min(W, H) / 1080, r = rasterText(c, lt, k, W, an.reveal, scale > 1.3 ? Math.min(4, Math.ceil(scale)) : 1)
      tex = this.upload(c.id, { source: r.canvas, w: r.canvas.width, h: r.canvas.height, key: r.key }); bw = r.w; bh = r.h
    } else {
      const f = fp.frame(c, sourceTime(c, t)); ft = f?.t
      tex = f ? this.upload(c.type === 'image' ? `img:${c.assetId}` : c.id, f) : this.texs.get(c.id) ?? null
      if (tex) tex.used = this.tick
      ;[bw, bh] = baseSize(p, c, W, H)
    }
    if (!tex) return
    // recorte de fundo: enquanto a máscara carrega, vale a anterior; sem nenhuma, a camada espera em vez de piscar o fundo
    const mt = c.matte?.on && (c.type === 'video' || c.type === 'image') ? c.matte : null, M = mt && mattes.get(getAsset(p, mt.assetId)); let mask: WebGLTexture | null = null, mw = 1, mh = 1, soft: WebGLTexture | null = null
    if (mt && M && !M.bad) {
      const m = M.at(ft ?? sourceTime(c, t)) ?? this.held.get(c.id + mt.assetId); if (!m) return
      this.held.set(c.id + mt.assetId, m); if (this.held.size > 12) this.held.delete(this.held.keys().next().value!)
      mask = this.maskTex(c.id, m); mw = m.w; mh = m.h
      if (mt.bg === 'blur') {
        // desfoca só o fundo, sem a cor da pessoa vazar em volta dela
        const q = this.fbo('mcut', Math.min(tex.w, 640), Math.min(tex.h, 640 * tex.h / tex.w)), z = this.prog('mcut', SH.MCUT); this.target(q, q.w, q.h); gl.disable(gl.BLEND); this.bind(0, tex.tex, z.u.t); this.bind(4, mask, z.u.uMat); gl.uniform1f(z.u.uInv, mt.invert ? 1 : 0); this.quad(z, q.w, q.h)
        soft = this.blur(q.tex, q.w, q.h, 2 + mt.blur * mt.blur * 0.07 * Math.max(q.w, q.h), 'mb')
      }
    }
    // 1) cor, chroma, mosaico → textura da camada
    const cw = tex.w * (1 - c.crop.l - c.crop.r), ch = tex.h * (1 - c.crop.t - c.crop.b)
    const lim = c.type === 'text' ? 1 : Math.min(1, Math.max(0.05, Math.max(bw * scale / cw, bh * scale / ch)))
    const L = this.fbo('layer', cw * lim, ch * lim), g = this.prog('grade', SH.GRADE), u = g.u, a = c.adj
    this.target(L, L.w, L.h); gl.disable(gl.BLEND); this.bind(0, tex.tex, u.t)
    gl.uniform4f(u.uCrop, c.crop.l, c.crop.t, c.crop.r, c.crop.b); gl.uniform2f(u.uTexel, 1 / tex.w, 1 / tex.h); gl.uniform2f(u.uOut, L.w, L.h)
    gl.uniform1f(u.uMosaic, a.mosaic); gl.uniform1f(u.uSharp, a.sharpen)
    gl.uniform4f(u.uA, a.brightness, a.contrast, a.saturation, a.temp); gl.uniform4f(u.uB, a.tint, a.highlights, a.shadows, a.vignette)
    gl.uniform1i(u.uKey, c.chroma.on ? 1 : 0)
    if (c.chroma.on) { gl.uniform3fv(u.uKeyC, rgb(c.chroma.color)); gl.uniform3f(u.uKeyP, c.chroma.similarity, c.chroma.smooth, c.chroma.spill) }
    const F = FILTERS.find(x => x.id === c.filter.id)
    gl.uniform1f(u.uF, !F || F.id === 'none' ? 0 : c.filter.amount)
    if (F) { gl.uniform3fv(u.uLift, F.lift ?? [0, 0, 0]); gl.uniform3fv(u.uGam, F.gamma ?? [1, 1, 1]); gl.uniform3fv(u.uGain, F.gain ?? [1, 1, 1]); gl.uniform3f(u.uFx, F.sat ?? 1, F.con ?? 1, F.fade ?? 0) }
    gl.uniform1f(u.uExp, a.exposure ?? 0)
    const cur = c.curves && this.curveTex(c.curves), lut = c.lut && c.lut.amount > 0 ? this.lutTex(c.lut.assetId) : null
    gl.uniform1i(u.uCurOn, cur ? 1 : 0); gl.uniform1i(u.uCur, 2); if (cur) this.bind(2, cur, u.uCur)
    gl.uniform1i(u.uLut, 3); gl.uniform1f(u.uLutK, lut ? c.lut!.amount : 0)
    if (lut) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, lut); gl.uniform1f(u.uLutN, luts.get(c.lut!.assetId)!.size) }
    gl.uniform1i(u.uMat, 4); gl.uniform1i(u.uBgT, 5); gl.uniform1i(u.uMatOn, mask ? 1 : 0)
    if (mask && mt) { this.bind(4, mask, u.uMat); gl.uniform2f(u.uMatTx, 1 / mw, 1 / mh); gl.uniform3f(u.uMatP, mt.edge, mt.soft, mt.invert ? 1 : 0); gl.uniform1i(u.uBgM, ['none', 'blur', 'color', 'gray'].indexOf(mt.bg)); gl.uniform3fv(u.uBgC, rgb(mt.color)); if (soft) this.bind(5, soft, u.uBgT) }
    const mk = c.mask && c.mask.type !== 'none' ? c.mask : null
    gl.uniform1i(u.uMk, mk ? ['none', 'rect', 'ellipse', 'linear', 'band'].indexOf(mk.type) : 0)
    if (mk) { gl.uniform4f(u.uMb, mk.x, mk.y, mk.w, mk.h); gl.uniform4f(u.uMp, mk.rot * Math.PI / 180, mk.feather, mk.round, mk.invert ? 1 : 0); gl.uniform1f(u.uMa, bw / bh) }
    this.quad(g, L.w, L.h)
    let out = L.tex
    if (main && p.bg.mode === 'blur' && c.fit === 'contain' && !c.chroma.on && !mk && !(mask && mt?.bg === 'none')) {
      const s = Math.max(W / bw, H / bh)
      if (s > 1.01) { const bg = this.blur(L.tex, L.w, L.h, L.h * 0.06, 'bg'); this.comp(bg, dst, W, H, W / 2, H / 2, bw * s, bh * s, 0, op, 0, c) }
    }
    if (a.blur > 0) out = this.blur(out, L.w, L.h, a.blur * a.blur * 0.09 * Math.max(L.w, L.h) + 0.5, 'lb')
    // 2) posição, rotação e mesclagem
    this.comp(out, dst, W, H, W * (0.5 + tf.x + an.dx), H * (0.5 + tf.y + an.dy), bw * scale, bh * scale, tf.rotation + an.r, op, BLENDS.findIndex(b => b[0] === c.blend), c)
  }
  private comp(tex: WebGLTexture, dst: Fbo, W: number, H: number, cx: number, cy: number, w: number, h: number, deg: number, op: number, blend: number, c: Clip) {
    const gl = this.gl; blend = Math.max(0, blend)
    let back: Fbo | null = null
    if (blend) { back = this.fbo('back', W, H); this.copy(dst.tex, back, W, H) }
    this.target(dst, W, H)
    const pr = this.prog('comp', SH.COMP), r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r)
    if (blend) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) }
    this.bind(0, tex, pr.u.t); this.bind(1, back?.tex ?? tex, pr.u.uBack)
    gl.uniform1f(pr.u.uOp, op); gl.uniform2f(pr.u.uFlipUv, c.flipH ? 1 : 0, c.flipV ? 1 : 0); gl.uniform1i(pr.u.uBlend, blend); gl.uniform2f(pr.u.uSizeF, W, H); gl.uniform1f(pr.u.uAA, Math.abs(deg % 90) > 0.01 ? 1 : 0)
    this.quad(pr, W, H, [w * cs, w * sn, 0, -h * sn, h * cs, 0, cx - (w * cs - h * sn) / 2, cy - (w * sn + h * cs) / 2, 1])
    gl.disable(gl.BLEND)
  }
  private clear(f: Fbo, hex: string) { const gl = this.gl, c = rgb(hex); this.target(f, f.w, f.h); gl.clearColor(c[0], c[1], c[2], 1); gl.clear(gl.COLOR_BUFFER_BIT) }

  private effect(c: Clip, t: number, acc: Fbo, W: number, H: number) {
    const gl = this.gl, e = c.effect!, lt = t - c.start, an = animAt(c, lt), tf: Transform = transformAt(c, lt)
    const src = this.fbo('fxsrc', W, H); this.copy(acc.tex, src, W, H)
    const bl = e.id === 'blur' ? this.blur(src.tex, W, H, e.amount * e.amount * 0.07 * Math.min(W, H) + 1, 'fx') : src.tex
    this.target(acc, W, H); const pr = this.prog('effect', SH.EFFECT), u = pr.u
    this.bind(0, src.tex, u.t); this.bind(1, bl, u.bl)
    gl.uniform1i(u.ty, SH.fxIndex(e.id)); const [k, T] = onBeat(e, lt); gl.uniform1f(u.k, k); gl.uniform1f(u.T, T); gl.uniform1f(u.ar, W / H); gl.uniform2f(u.px, 1 / W, 1 / H)
    gl.uniform1i(u.uReg, e.region ? 1 : 0); gl.uniform4f(u.uBox, 0.5 + tf.x + an.dx, 0.5 + tf.y + an.dy, e.w * tf.scale * an.s, e.h * tf.scale * an.s)
    gl.uniform1f(u.uRot, -(tf.rotation + an.r) * Math.PI / 180); gl.uniform1f(u.uFeather, e.feather); gl.uniform1i(u.uRound, e.round ? 1 : 0); gl.uniform1f(u.uOp, tf.opacity * an.a)
    this.quad(pr, W, H)
  }

  render(p: Project, t: number, fp: FrameProvider) {
    if (this.lost || this.gl.isContextLost()) return
    const W = this.canvas.width, H = this.canvas.height, gl = this.gl; this.tick++
    const acc = this.fbo('acc', W, H); this.clear(acc, p.bg.color)
    const on = (c: Clip) => t >= c.start - 1e-6 && t < end(c) - 1e-6
    p.tracks.forEach((tr, i) => {
      if (tr.hidden || tr.kind === 'audio') return
      const cs = p.clips.filter(c => c.trackId === tr.id && on(c))
      if (i === 0 && cs.length > 1 && cs[1].trans) {
        const [x, y] = cs.slice(-2), A = this.fbo('ta', W, H), B = this.fbo('tb', W, H)
        this.clear(A, p.bg.color); this.layer(p, x, t, A, W, H, fp, true)
        this.clear(B, p.bg.color); this.layer(p, y, t, B, W, H, fp, true)
        this.target(acc, W, H); const pr = this.prog('trans', SH.TRANS)
        this.bind(0, A.tex, pr.u.a); this.bind(1, B.tex, pr.u.b); gl.uniform1i(pr.u.ty, SH.transIndex(y.trans!.type)); gl.uniform1f(pr.u.ar, W / H)
        gl.uniform1f(pr.u.k, Math.min(1, Math.max(0, (t - y.start) / y.trans!.dur))); this.quad(pr, W, H)
        return
      }
      for (const c of cs) if (c.type === 'effect') this.effect(c, t, acc, W, H); else this.layer(p, c, t, acc, W, H, fp, i === 0)
    })
    this.copy(acc.tex, null, W, H, 1)
    for (const [id, x] of this.aux) if (this.tick - x.used > 60) { gl.deleteTexture(x.tex); this.aux.delete(id) }
    for (const [id, x] of this.texs) if (this.tick - x.used > 600) { gl.deleteTexture(x.tex); this.texs.delete(id) }
  }
  finish() { this.gl.finish() }
  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.lost = true }
}
/** Efeito preso à batida: dispara em cada uma e some em seguida. Sem batidas, segue o próprio relógio. */
export function onBeat(e: NonNullable<Clip['effect']>, lt: number): [number, number] {
  if (!e.beats) return [e.amount, lt * e.speed]
  let last = -9; for (const b of e.beats) { if (b > lt + 1e-3) break; last = b }
  const q = Math.min(0.999, Math.max(0, lt - last) / (0.4 / Math.max(0.2, e.speed)))
  return e.id === 'pulse' ? [e.amount, q / 2] : e.id === 'flash' ? [e.amount, q / 3] : [e.amount * (1 - q) ** 2, lt]
}
const rgb = (h: string): number[] => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] }
