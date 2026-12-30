/** Blocos de processamento de áudio com estado, usados igualmente na prévia e na exportação. */
export const SR = 48000
export type Stereo = [Float32Array, Float32Array]
export const silence = (n: number): Stereo => [new Float32Array(n), new Float32Array(n)]
export interface Source { read(n: number): Promise<Stereo> }

class Fifo {
  l = new Float32Array(16384); r = new Float32Array(16384); len = 0
  push([a, b]: Stereo) {
    const need = this.len + a.length
    if (need > this.l.length) { const n = Math.max(need, this.l.length * 2); const l = new Float32Array(n), r = new Float32Array(n); l.set(this.l.subarray(0, this.len)); r.set(this.r.subarray(0, this.len)); this.l = l; this.r = r }
    this.l.set(a, this.len); this.r.set(b, this.len); this.len = need
  }
  drop(n: number) { this.l.copyWithin(0, n, this.len); this.r.copyWithin(0, n, this.len); this.len -= n }
}

const TAPS = 16, PHASES = 256
const sincCache = new Map<number, Float32Array>()
/** Núcleo sinc com janela; o corte acompanha a razão para evitar aliasing. */
function sincTable(cut: number) {
  const key = Math.round(cut * 1000); let t = sincCache.get(key)
  if (t) return t
  t = new Float32Array((PHASES + 1) * TAPS)
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0
    for (let i = 0; i < TAPS; i++) {
      const x = i - (TAPS / 2 - 1) - p / PHASES
      const s = x === 0 ? cut : Math.sin(Math.PI * x * cut) / (Math.PI * x)
      const w = 0.5 + 0.5 * Math.cos(Math.PI * x / (TAPS / 2))
      sum += t[p * TAPS + i] = Math.abs(x) >= TAPS / 2 ? 0 : s * w
    }
    for (let i = 0; i < TAPS; i++) t[p * TAPS + i] /= sum
  }
  sincCache.set(key, t); return t
}
/** Reamostrador: consome `step` amostras de entrada por amostra de saída. */
export class Resampler implements Source {
  private buf = new Fifo(); private pos = TAPS / 2 - 1; private table: Float32Array
  private made = 0
  /** `rate` devolve a razão em função da amostra de saída, para velocidade variável */
  constructor(private src: Source, private step: number, private rate?: (out: number) => number) { this.table = sincTable(Math.min(1, 1 / step)); this.buf.push(silence(TAPS / 2 - 1)) }
  async read(n: number): Promise<Stereo> {
    if (!this.rate) return this.block(n)
    const out = silence(n)
    for (let k = 0; k < n;) { const m = Math.min(64 - this.made % 64, n - k); this.step = this.rate(this.made + m / 2); this.table = sincTable(Math.min(1, Math.round(20 / this.step) / 20 || 0.05)); const b = await this.block(m); out[0].set(b[0], k); out[1].set(b[1], k); k += m; this.made += m }
    return out
  }
  private async block(n: number): Promise<Stereo> {
    const need = Math.ceil(this.pos + n * this.step) + TAPS
    if (this.buf.len < need) this.buf.push(await this.src.read(Math.max(1024, need - this.buf.len)))
    const out = silence(n), { l, r } = this.buf
    let pos = this.pos
    for (let k = 0; k < n; k++) {
      const i = Math.floor(pos), ph = Math.round((pos - i) * PHASES) * TAPS, b = i - (TAPS / 2 - 1)
      let a = 0, c = 0
      for (let j = 0; j < TAPS; j++) { const h = this.table[ph + j]; a += l[b + j] * h; c += r[b + j] * h }
      out[0][k] = a; out[1][k] = c; pos += this.step
    }
    const cut = Math.floor(pos) - (TAPS / 2 - 1)
    if (cut > 0) { this.buf.drop(cut); pos -= cut }
    this.pos = pos
    return out
  }
}
/** Mudança de andamento sem alterar o tom (WSOLA). tempo 2 = duas vezes mais rápido. */
export class Stretcher implements Source {
  private static N = 2048; private static H = 1024; private static S = 480
  private buf = new Fifo(); private at = 0; private natural = 0; private first = true
  private tail: Stereo = silence(Stretcher.H); private out = new Fifo(); private win: Float32Array
  private made = 0
  constructor(private src: Source, private tempo: number, private rate?: (out: number) => number) {
    this.win = Float32Array.from({ length: Stretcher.N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / Stretcher.N))
  }
  private async frame() {
    const { N, H, S } = Stretcher
    const target = Math.round(this.at)
    const need = Math.max(target + S, this.natural) + N + 1
    if (this.buf.len < need) this.buf.push(await this.src.read(Math.max(4096, need - this.buf.len)))
    const { l, r } = this.buf
    let pos = target
    if (!this.first) {
      const score = (p: number, st: number) => {
        let xy = 0, yy = 1e-9
        for (let i = 0; i < H; i += st) { const a = l[this.natural + i] + r[this.natural + i], b = l[p + i] + r[p + i]; xy += a * b; yy += b * b }
        return xy / Math.sqrt(yy)
      }
      let best = -Infinity; const lo = Math.max(0, target - S), hi = target + S
      for (let p = lo; p <= hi; p += 8) { const s = score(p, 8); if (s > best) { best = s; pos = p } }
      const c = pos; best = -Infinity
      for (let p = Math.max(lo, c - 8); p <= Math.min(hi, c + 8); p++) { const s = score(p, 4); if (s > best) { best = s; pos = p } }
    }
    const o = silence(H), nt = silence(H)
    for (let ch = 0; ch < 2; ch++) {
      const b = ch ? r : l
      for (let i = 0; i < H; i++) {
        o[ch][i] = this.first ? b[pos + i] : this.tail[ch][i] + b[pos + i] * this.win[i]
        nt[ch][i] = b[pos + H + i] * this.win[H + i]
      }
    }
    this.tail = nt; this.first = false; this.out.push(o)
    if (this.rate) this.tempo = this.rate(this.made + H / 2)
    this.made += H; this.natural = pos + H; this.at += H * this.tempo
    const cut = Math.min(this.natural, Math.floor(this.at) - S) - 1
    if (cut > 8192) { this.buf.drop(cut); this.natural -= cut; this.at -= cut }
  }
  async read(n: number): Promise<Stereo> {
    while (this.out.len < n) await this.frame()
    const res: Stereo = [this.out.l.slice(0, n), this.out.r.slice(0, n)]
    this.out.drop(n); return res
  }
}
/** Combina velocidade e tom em uma cadeia. */
export function varispeed(src: Source, speed: number, semitones: number, keepPitch: boolean, at?: (out: number) => number): Source {
  if (at) {
    const q = Math.pow(2, semitones / 12)
    if (!keepPitch) { const r = new Resampler(src, speed, at); return Math.abs(q - 1) > 1e-3 ? new Resampler(new Stretcher(r, 1 / q), q) : r }
    const s = new Stretcher(src, speed / q, i => at(i / q) / q); return Math.abs(q - 1) > 1e-3 ? new Resampler(s, q) : s
  }
  const p = Math.pow(2, semitones / 12) * (keepPitch ? 1 : speed), tempo = speed / p
  let s = src
  if (Math.abs(tempo - 1) > 1e-3) s = new Stretcher(s, tempo)
  if (Math.abs(p - 1) > 1e-3) s = new Resampler(s, p)
  return s
}

/** Equalizador de 5 bandas (RBJ). */
export class Equalizer {
  private f: { c: number[]; z: Float64Array }[]
  constructor(gains: number[], freqs: number[]) {
    this.f = gains.flatMap((g, i) => Math.abs(g) < 0.05 ? [] : [{ c: biquad(i === 0 ? 'low' : i === gains.length - 1 ? 'high' : 'peak', freqs[i], g), z: new Float64Array(4) }])
  }
  process([l, r]: Stereo) {
    for (const { c: [b0, b1, b2, a1, a2], z } of this.f) for (let ch = 0; ch < 2; ch++) {
      const x = ch ? r : l; let z1 = z[ch * 2], z2 = z[ch * 2 + 1]
      for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y }
      z[ch * 2] = z1; z[ch * 2 + 1] = z2
    }
  }
}
function biquad(type: 'low' | 'high' | 'peak', f: number, gain: number) {
  const A = Math.pow(10, gain / 40), w = 2 * Math.PI * f / SR, cs = Math.cos(w), sn = Math.sin(w)
  let b0, b1, b2, a0, a1, a2
  if (type === 'peak') {
    const al = sn / (2 * 0.9); b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A
  } else {
    const q = 2 * Math.sqrt(A) * (sn / 2 * Math.SQRT2), s = type === 'low' ? 1 : -1
    b0 = A * ((A + 1) - s * (A - 1) * cs + q); b1 = s * 2 * A * ((A - 1) - s * (A + 1) * cs); b2 = A * ((A + 1) - s * (A - 1) * cs - q)
    a0 = (A + 1) + s * (A - 1) * cs + q; a1 = -s * 2 * ((A - 1) + s * (A + 1) * cs); a2 = (A + 1) + s * (A - 1) * cs - q
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}
/**
 * Limitador que olha 5 ms à frente: abaixa o volume um pouco antes do pico e devolve aos poucos, sem cortar a onda.
 * Abaixo do teto o som passa intacto. Guarda estado entre chamadas, por isso vale um por saída.
 */
export const LOOK = 240
export class Limiter {
  private x = [new Float32Array(LOOK), new Float32Array(LOOK)]; private hold = new Float64Array(LOOK + 1).fill(1); private r = new Float64Array(LOOK + 1).fill(1); private n = 0; private env = 1; private low = 0
  constructor(private top = 0.97, private back = 1 - Math.exp(-1 / (SR * 0.12))) {}
  /** Recebe `n` amostras e devolve `n`, atrasadas em LOOK. */
  process([l, r]: Stereo) {
    const W = LOOK + 1, { top, hold, back } = this
    for (let i = 0; i < l.length; i++) {
      const a = Math.max(Math.abs(l[i]), Math.abs(r[i])), k = this.n % W, d = this.n % LOOK
      hold[k] = a > top ? top / a : 1; if (hold[k] < 1) this.low = W
      let m = 1; if (this.low > 0) { this.low--; for (let j = 0; j < W; j++) if (hold[j] < m) m = hold[j] }
      this.env = Math.min(m, this.env + (1 - this.env) * back); if (this.env > 0.99999) this.env = 1
      this.r[k] = this.env
      let g = 1; if (this.env < 1 || this.quiet > 0) { this.quiet = this.env < 1 ? W : this.quiet - 1; let s = 0; for (let j = 0; j < W; j++) s += this.r[j]; g = s / W }
      const [p, q] = [this.x[0][d], this.x[1][d]]; this.x[0][d] = l[i]; this.x[1][d] = r[i]; this.n++
      l[i] = p * g; r[i] = q * g
    }
  }
  private quiet = 0
}

type Bq = { c: number[]; z: Float64Array }
const bq = (c: number[]): Bq => ({ c, z: new Float64Array(4) })
function run({ c: [b0, b1, b2, a1, a2], z }: Bq, s: Stereo) {
  for (let ch = 0; ch < 2; ch++) { const x = s[ch]; let z1 = z[ch * 2], z2 = z[ch * 2 + 1]; for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y } z[ch * 2] = z1; z[ch * 2 + 1] = z2 }
}
const highpass = (f: number) => { const w = 2 * Math.PI * f / SR, cs = Math.cos(w), al = Math.sin(w) / Math.SQRT2, a0 = 1 + al; return [(1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0, -2 * cs / a0, (1 - al) / a0] }
/**
 * Tratamento de voz: corta graves de ambiente, limpa o abafado, realça a presença,
 * controla os "s" e nivela trechos baixos e altos com um compressor.
 */
export class VoiceEnhancer {
  private f: Bq[]; private env = 0; private es = 0; private side = bq(highpass(5500)); private g: number; private k: number
  constructor(amount: number, gain: number) {
    this.k = Math.min(1, Math.max(0, amount)); this.g = Math.pow(gain, this.k)
    this.f = [bq(highpass(75)), bq(biquad('peak', 260, -3.5 * this.k)), bq(biquad('peak', 3300, 3.5 * this.k)), bq(biquad('high', 9000, 2 * this.k))]
  }
  process(s: Stereo) {
    if (this.k <= 0) return
    for (const f of this.f) run(f, s)
    const [l, r] = s, n = l.length, side: Stereo = [l.slice(), r.slice()]; run(this.side, side)
    const at = 1 - Math.exp(-1 / (SR * 0.006)), re = 1 - Math.exp(-1 / (SR * 0.16)), fa = 1 - Math.exp(-1 / (SR * 0.001)), fr = 1 - Math.exp(-1 / (SR * 0.05))
    const th = 0.09, ratio = 1 - 1 / (1 + 2 * this.k), make = Math.pow(10, 3.5 * this.k / 20)
    for (let i = 0; i < n; i++) {
      const a = l[i] * this.g, b = r[i] * this.g, e = (a * a + b * b) / 2; this.env += (e - this.env) * (e > this.env ? at : re)
      const h = (side[0][i] ** 2 + side[1][i] ** 2) / 2 * this.g * this.g; this.es += (h - this.es) * (h > this.es ? fa : fr)
      const v = Math.sqrt(this.env), z = Math.sqrt(this.es)
      let q = v > th ? Math.pow(th / v, ratio) : 1
      if (z > 0.05) q *= 1 - this.k * (1 - Math.pow(0.05 / z, 0.4))
      l[i] = a * q * make; r[i] = b * q * make
    }
  }
}
/** Volume percebido (ITU-R BS.1770, em LUFS), com descarte de silêncios. */
export class Loudness {
  private pre = bq([1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]); private rlb = bq([1, -2, 1, -1.99004745483398, 0.99007225036621]); private acc = 0; private n = 0; private b: number[] = []; peak = 0
  add(s: Stereo) {
    const w: Stereo = [s[0].slice(), s[1].slice()]; for (const x of s) for (const v of x) if (Math.abs(v) > this.peak) this.peak = Math.abs(v)
    run(this.pre, w); run(this.rlb, w)
    for (let i = 0; i < w[0].length; i++) { this.acc += w[0][i] ** 2 + w[1][i] ** 2; if (++this.n === SR / 10) { this.b.push(this.acc / this.n); this.acc = 0; this.n = 0 } }
  }
  get value() {
    const m = this.b.map((_, i, a) => i < 3 ? 0 : (a[i] + a[i - 1] + a[i - 2] + a[i - 3]) / 4).slice(3), L = (x: number) => -0.691 + 10 * Math.log10(x), avg = (x: number[]) => x.reduce((p, q) => p + q, 0) / x.length
    const loud = m.filter(x => x > 0 && L(x) > -70); if (!loud.length) return -Infinity
    const gate = L(avg(loud)) - 10; return L(avg(loud.filter(x => L(x) > gate)))
  }
}
