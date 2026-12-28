/** Sons e trilhas criados por cálculo no próprio aplicativo. Nada aqui vem de gravações de terceiros. */
export const RATE = 48000
type Buf = [Float32Array, Float32Array]
const TAU = Math.PI * 2
function rng(seed: number) { let s = seed | 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1 } }
/** Filtro de estado variável: devolve grave, faixa e agudo da mesma entrada. */
function svf() { let lo = 0, bd = 0; return (x: number, f: number, q = 0.7) => { const g = 2 * Math.sin(Math.PI * Math.min(0.24, f / RATE / 1)), r = 1 / q; let hi = 0; for (let k = 0; k < 2; k++) { lo += g * bd * 0.5; hi = x - lo - r * bd; bd += g * hi * 0.5 } return [lo, bd, hi] as const } }
const env = (t: number, a: number, d: number) => t < 0 ? 0 : t < a ? t / a : Math.exp(-(t - a) / d)
const bell = (x: number) => x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x)
/** Gera um som a partir de uma função do tempo; `pan` move entre os lados. */
function mk(sec: number, f: (t: number, i: number) => number, pan: (t: number) => number = () => 0, room = 0): Buf {
  const tail = room ? 0.7 : 0, n = Math.ceil((sec + tail) * RATE), l = new Float32Array(n), r = new Float32Array(n), m = Math.ceil(sec * RATE)
  for (let i = 0; i < m; i++) { const t = i / RATE, x = f(t, i) * Math.min(1, (m - i) / 300), p = Math.max(-1, Math.min(1, pan(t))); l[i] = x * Math.cos((p + 1) * Math.PI / 4) * 1.414; r[i] = x * Math.sin((p + 1) * Math.PI / 4) * 1.414 }
  if (room) reverb([l, r], room); return [l, r]
}
function reverb([l, r]: Buf, mix: number) {
  for (const [ch, off] of [[l, 0], [r, 23]] as const) {
    const n = ch.length, wet = new Float32Array(n)
    for (const [d0, fb] of [[1557, .78], [1617, .77], [1491, .76], [1422, .75], [1277, .77], [1356, .76]]) { const d = d0 * 2 + off, b = new Float32Array(d); let lp = 0; for (let i = 0; i < n; i++) { const y = b[i % d]; lp = y * 0.7 + lp * 0.3; b[i % d] = ch[i] + lp * fb; wet[i] += y / 6 } }
    for (const d0 of [225, 556]) { const d = d0 * 2 + off, b = new Float32Array(d); for (let i = 0; i < n; i++) { const y = b[i % d], x = wet[i] + y * 0.5; b[i % d] = x; wet[i] = y - x * 0.5 } }
    for (let i = 0; i < n; i++) ch[i] += wet[i] * mix
  }
}
function level(b: Buf, peak = 0.8): Buf { let m = 1e-6; for (const c of b) for (const x of c) m = Math.max(m, Math.abs(x)); for (const c of b) for (let i = 0; i < c.length; i++) c[i] *= peak / m; return b }
/** Senoide cuja frequência muda com o tempo, sem estalos. */
const sweep = (f: (t: number) => number) => { let p = 0; return (t: number) => { p += f(t) / RATE; return p } }
const sin = (p: number) => Math.sin(TAU * p), saw = (p: number) => 2 * (p - Math.floor(p + 0.5)), sqr = (p: number) => Math.tanh(6 * Math.sin(TAU * p)), tri = (p: number) => 2 * Math.abs(saw(p)) - 1

const whoosh = (sec: number, a: number, b: number, seed: number, q = 1.4) => () => { const n = rng(seed), f = svf(); return mk(sec, t => { const k = t / sec; return f(n(), a * Math.pow(b / a, bell(k * 0.98 + 0.01)), q)[1] * bell(k) ** 1.6 }, t => -0.8 + 1.6 * t / sec, 0.12) }
const notes = (seq: [number, number, number][], wave: (p: number) => number, dec: number, sec: number, room = 0) => () => mk(sec, t => { let s = 0; for (const [at, f, d] of seq) if (t >= at && t < at + d) s += wave((t - at) * f) * env(t - at, 0.004, dec) * Math.min(1, (at + d - t) * 200); return s }, () => 0, room)
export interface Sound { id: string; name: string; group: string; make: () => Buf }
export const SOUNDS: Sound[] = [
  { id: 'whoosh', name: 'Vento rápido', group: 'Transição', make: whoosh(0.45, 300, 3800, 11) }, { id: 'whoosh2', name: 'Vento longo', group: 'Transição', make: whoosh(1.1, 180, 2600, 12) }, { id: 'chicote', name: 'Chicote', group: 'Transição', make: whoosh(0.22, 700, 9000, 13, 2) },
  { id: 'subida', name: 'Subida', group: 'Transição', make: () => { const n = rng(5), f = svf(), p = sweep(t => 110 * Math.pow(8, t / 2)); return mk(2, t => { const k = t / 2; return (f(n(), 300 + 7000 * k * k, 2)[1] * 0.8 + saw(p(t)) * 0.16) * k * k }, () => 0, 0.1) } },
  { id: 'descida', name: 'Descida', group: 'Transição', make: () => { const n = rng(6), f = svf(), p = sweep(t => 900 * Math.pow(0.06, t / 1.4)); return mk(1.4, t => { const k = 1 - t / 1.4; return (f(n(), 200 + 5000 * k * k, 2)[1] * 0.7 + sin(p(t)) * 0.4) * Math.sqrt(k) }, () => 0, 0.15) } },
  { id: 'fita', name: 'Fita voltando', group: 'Transição', make: () => { const n = rng(8), p = sweep(t => 500 + 1900 * Math.abs(Math.sin(t * 21)) * (0.4 + t)); return mk(0.8, t => (saw(p(t)) * 0.3 + n() * 0.12) * bell(t / 0.8) ** 0.5) } },
  { id: 'impacto', name: 'Impacto grave', group: 'Impacto', make: () => { const n = rng(21), f = svf(), p = sweep(t => 38 + 90 * Math.exp(-t * 14)); return mk(1.6, t => Math.tanh(2 * sin(p(t)) * env(t, 0.002, 0.45)) + f(n(), 900, 0.7)[0] * env(t, 0.001, 0.07) * 1.4, () => 0, 0.35) } },
  { id: 'cinema', name: 'Estrondo de cinema', group: 'Impacto', make: () => { const n = rng(22), f = svf(), p = sweep(t => 31 + 50 * Math.exp(-t * 6)); return mk(3, t => Math.tanh(1.8 * sin(p(t)) * env(t, 0.004, 0.9)) + saw(t * 55) * saw(t * 55.4) * env(t, 0.01, 0.5) * 0.35 + f(n(), 420, 0.8)[0] * env(t, 0.002, 0.35) * 1.5, () => 0, 0.6) } },
  { id: 'soco', name: 'Pancada', group: 'Impacto', make: () => { const n = rng(23), f = svf(), p = sweep(t => 70 + 190 * Math.exp(-t * 45)); return mk(0.3, t => Math.tanh(2.4 * sin(p(t)) * env(t, 0.001, 0.06)) + f(n(), 2200, 0.8)[1] * env(t, 0.001, 0.018) * 1.6) } },
  { id: 'vidro', name: 'Estilhaço', group: 'Impacto', make: () => { const n = rng(24), hits = Array.from({ length: 26 }, (_, i) => [Math.abs(n()) ** 2 * 0.6 * (i ? 1 : 0), 2400 + Math.abs(n()) * 6500, 0.02 + Math.abs(n()) * 0.09]); return mk(1, t => { let s = n() * env(t, 0.001, 0.03) * 0.8; for (const [a, f, d] of hits) if (t > a) s += sin((t - a) * f) * Math.exp(-(t - a) / d) * 0.22; return s }, () => 0, 0.2) } },
  { id: 'pop', name: 'Pop', group: 'Interface', make: () => { const p = sweep(t => 300 + 900 * Math.min(1, t * 22)); return mk(0.12, t => sin(p(t)) * env(t, 0.003, 0.028)) } }, { id: 'bolha', name: 'Bolha', group: 'Interface', make: () => { const p = sweep(t => 420 + 1500 * t * t * 26); return mk(0.18, t => sin(p(t)) * bell(t / 0.18)) } },
  { id: 'clique', name: 'Clique', group: 'Interface', make: () => { const n = rng(31), f = svf(); return mk(0.06, t => f(n(), 3200, 3)[1] * (env(t, 0.0005, 0.004) + 0.5 * env(t - 0.028, 0.0005, 0.004))) } },
  { id: 'teclado', name: 'Digitação', group: 'Interface', make: () => { const n = rng(32), f = svf(), k = Array.from({ length: 13 }, (_, i) => i * 0.115 + Math.abs(n()) * 0.05); return mk(1.6, t => { let e = 0; for (const [i, a] of k.entries()) e += env(t - a, 0.0008, 0.006) * (0.6 + (i % 3) * 0.2) + env(t - a - 0.045, 0.0008, 0.004) * 0.35; return f(n(), 2300, 1.6)[1] * Math.min(1.4, e) }) } },
  { id: 'aviso', name: 'Notificação', group: 'Interface', make: notes([[0, 880, 0.5], [0.12, 1318.5, 0.6]], p => sin(p) + 0.25 * sin(p * 2) + 0.1 * sin(p * 3), 0.16, 0.7, 0.18) }, { id: 'certo', name: 'Acerto', group: 'Interface', make: notes([[0, 659.3, 0.5], [0.09, 830.6, 0.5], [0.18, 1318.5, 0.7]], p => sin(p) + 0.3 * sin(p * 2), 0.18, 0.85, 0.15) },
  { id: 'errado', name: 'Erro', group: 'Interface', make: notes([[0, 196, 0.17], [0.2, 147, 0.36]], p => sqr(p) * 0.6, 0.6, 0.6) }, { id: 'foto', name: 'Câmera', group: 'Interface', make: () => { const n = rng(33), f = svf(); return mk(0.28, t => f(n(), t < 0.1 ? 3500 : 2200, 1.3)[1] * (env(t, 0.001, 0.012) + 0.9 * env(t - 0.11, 0.001, 0.02) + 0.25 * bell((t - 0.02) / 0.1))) } },
  { id: 'boing', name: 'Mola', group: 'Humor', make: () => { const p = sweep(t => 170 + 90 * Math.sin(t * 58) * Math.exp(-t * 3) + 190 * t); return mk(0.8, t => (sin(p(t)) + 0.4 * tri(p(t) * 1)) * env(t, 0.004, 0.25)) } },
  { id: 'piada', name: 'Bateria de piada', group: 'Humor', make: () => { const n = rng(41), f = svf(), tom = (t: number, f0: number) => t < 0 ? 0 : sin(f0 * t + f0 * 0.05 * (1 - Math.exp(-t * 20))) * env(t, 0.002, 0.12), sn = (t: number) => env(t, 0.001, 0.06); return mk(1.5, t => { const x = n(); return tom(t, 190) + 0.5 * x * sn(t) + tom(t - 0.17, 130) + 0.4 * x * sn(t - 0.17) + f(x, 7000, 0.7)[2] * env(t - 0.42, 0.001, 0.3) * 0.7 }, () => 0, 0.12) } },
  { id: 'triste', name: 'Trombone triste', group: 'Humor', make: () => { const ns = [[0, 233, 0.32], [0.36, 220, 0.32], [0.72, 207.6, 0.32], [1.08, 196, 1.1]], f = svf(), p = sweep(t => { const x = ns.filter(q => t >= q[0]).at(-1)!; return x[1] * (1 + (x[0] > 1 ? 0.025 * Math.sin((t - x[0]) * 34) - 0.05 * (t - x[0]) : 0)) }); return mk(2.2, t => { const x = ns.filter(q => t >= q[0]).at(-1)!, u = t - x[0], a = u < x[2] ? Math.min(1, u * 25) * Math.min(1, (x[2] - u) * 12) : 0; return f(saw(p(t)), 500 + 1300 * a, 1.5)[0] * a }, () => 0, 0.15) } },
  { id: 'buzina', name: 'Buzina', group: 'Humor', make: () => mk(0.75, t => (sqr(t * 392) + sqr(t * 494) + 0.6 * sqr(t * 587)) * 0.3 * Math.min(1, t * 60) * (t % 0.24 < 0.17 || t > 0.46 ? 1 : 0)) }, { id: 'grilo', name: 'Grilos', group: 'Humor', make: () => mk(2.4, t => { const u = t % 0.8; return sin(t * 4300) * (u < 0.34 ? Math.abs(Math.sin(u * 92)) ** 3 * bell(u / 0.34) : 0) + sin(t * 3950) * 0.35 * Math.abs(Math.sin(t * 70)) ** 5 * bell((t % 1.1) / 0.5) }, t => Math.sin(t) * 0.4) },
  { id: 'moeda', name: 'Moeda', group: 'Jogos', make: notes([[0, 987.8, 0.08], [0.08, 1318.5, 0.5]], p => sqr(p) * 0.5, 0.2, 0.6) }, { id: 'pulo', name: 'Pulo', group: 'Jogos', make: () => { const p = sweep(t => 220 + 620 * t / 0.24); return mk(0.24, t => sqr(p(t)) * 0.5 * (1 - t / 0.24)) } },
  { id: 'laser', name: 'Laser', group: 'Jogos', make: () => { const p = sweep(t => 160 + 2300 * Math.exp(-t * 13)); return mk(0.32, t => (saw(p(t)) * 0.6 + sin(p(t)) * 0.4) * env(t, 0.002, 0.11)) } }, { id: 'poder', name: 'Poder', group: 'Jogos', make: notes([392, 494, 587, 784, 988, 1175].map((f, i) => [i * 0.075, f, i === 5 ? 0.4 : 0.09] as [number, number, number]), p => sqr(p) * 0.45, 0.3, 0.85) },
  { id: 'fim', name: 'Fim de jogo', group: 'Jogos', make: notes([[0, 523, 0.18], [0.2, 392, 0.18], [0.4, 330, 0.18], [0.6, 262, 0.7]], p => tri(p), 0.4, 1.35, 0.1) },
  { id: 'chuva', name: 'Chuva', group: 'Ambiente', make: () => { const n = rng(51), f = svf(), g = svf(); let d = 0; return mk(8, t => { const x = n(); if (Math.abs(x) > 0.9994) d = 1; d *= 0.99; return (f(x, 1500, 0.6)[2] * 0.25 + g(x, 500, 0.6)[0] * 0.3 + d * x * 0.4) * Math.min(1, t * 2, (8 - t) * 2) }, t => 0.2 * Math.sin(t)) } },
  { id: 'mar', name: 'Mar', group: 'Ambiente', make: () => { const n = rng(52), f = svf(); return mk(9, t => { const w = 0.5 + 0.5 * Math.sin(t * 1.4 - 1.5); return f(n(), 300 + 2400 * w * w, 0.6)[0] * (0.2 + 0.8 * w ** 2) * Math.min(1, t, 9 - t) }, t => 0.5 * Math.sin(t * 0.7)) } }, { id: 'vento', name: 'Vento', group: 'Ambiente', make: () => { const n = rng(53), f = svf(); return mk(8, t => f(n(), 380 + 260 * Math.sin(t * 1.1) + 160 * Math.sin(t * 2.7), 5)[1] * (0.6 + 0.4 * Math.sin(t * 0.8)) * Math.min(1, t, 8 - t), t => 0.5 * Math.sin(t * 0.5)) } },
  { id: 'chiado', name: 'TV sem sinal', group: 'Ambiente', make: () => { const n = rng(54), f = svf(); return mk(3, t => f(n(), 5000, 0.7)[0] * (0.85 + 0.15 * sqr(t * 60)) + sin(t * 60) * 0.06) } },
  { id: 'coracao', name: 'Batimento', group: 'Suspense', make: () => { const b = (t: number) => t < 0 ? 0 : sin(52 * t + 1.1 * (1 - Math.exp(-t * 30))) * env(t, 0.004, 0.07); return mk(3.4, t => { const u = t % 0.85; return b(u) + 0.75 * b(u - 0.24) }, () => 0, 0.1) } },
  { id: 'tensao', name: 'Tensão', group: 'Suspense', make: () => { const f = svf(); return mk(6, t => f(saw(t * 55) + saw(t * 55.3) + saw(t * 58.3) * Math.min(1, t / 4), 180 + 900 * (t / 6) ** 2, 2)[0] * 0.4 * Math.min(1, t, (6 - t) * 2), t => 0.4 * Math.sin(t * 2), 0.3) } },
  { id: 'relogio', name: 'Relógio', group: 'Suspense', make: () => { const n = rng(61), f = svf(); return mk(4, t => { const u = t % 0.5, k = Math.floor(t / 0.5) % 2; return f(n(), k ? 2600 : 3500, 7)[1] * env(u, 0.0005, 0.008) + sin(u * (k ? 1500 : 2050)) * env(u, 0.0005, 0.007) * 0.5 }, () => 0, 0.08) } },
]

/* ---------- trilhas ---------- */
export interface Track { id: string; name: string; mood: string; bpm: number; bars: number }
export const TRACKS: Track[] = [
  { id: 'pulso', name: 'Pulso', mood: 'Eletrônica, para cortes rápidos', bpm: 124, bars: 24 }, { id: 'impulso', name: 'Impulso', mood: 'Trap pesado, para jogos e anime', bpm: 140, bars: 24 },
  { id: 'brisa', name: 'Brisa', mood: 'Calma, para falas e rotina', bpm: 82, bars: 16 }, { id: 'sol', name: 'Dia de sol', mood: 'Alegre, para viagem e família', bpm: 110, bars: 20 }, { id: 'jornada', name: 'Jornada', mood: 'Épica, para aberturas', bpm: 96, bars: 16 },
]
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
/** Toca a trilha compasso por compasso; `on` permite mostrar andamento e não travar a tela. */
export async function renderTrack(id: string, on: (k: number) => Promise<void> = async () => {}): Promise<Buf> {
  const tk = TRACKS.find(x => x.id === id)!, beat = 60 / tk.bpm, n = Math.ceil((tk.bars * 4 * beat + 1.6) * RATE), dry: Buf = [new Float32Array(n), new Float32Array(n)], wet: Buf = [new Float32Array(n), new Float32Array(n)], R = rng(77), duck = new Float32Array(n).fill(1)
  /** Soma uma nota no instante `b` (em tempos). */
  const add = (b: number, sec: number, g: number, pan: number, f: (t: number) => number, w = 0, d = false) => { const s = Math.round(b * beat * RATE), m = Math.min(n - s, Math.ceil(sec * RATE)), gl = g * Math.cos((pan + 1) * Math.PI / 4) * 1.414, gr = g * Math.sin((pan + 1) * Math.PI / 4) * 1.414; for (let i = 0; i < m; i++) { const x = f(i / RATE) * Math.min(1, (m - i) / 200) * (d ? duck[s + i] : 1); dry[0][s + i] += x * gl; dry[1][s + i] += x * gr; if (w) { wet[0][s + i] += x * gl * w; wet[1][s + i] += x * gr * w } } }
  const kick = (b: number, g = 1, deep = 45) => { const s = Math.round(b * beat * RATE), L = Math.round(beat * 0.8 * RATE); for (let i = 0; i < L && s + i < n; i++) duck[s + i] = Math.min(duck[s + i], 0.35 + 0.65 * (i / L)); let p = 0; add(b, 0.4, g * 0.9, 0, t => { p += (deep + 130 * Math.exp(-t * 38)) / RATE; return Math.tanh(1.6 * sin(p) * env(t, 0.001, 0.13)) }) }
  const snare = (b: number, g = 1, clap = false) => { const f = svf(); add(b, 0.28, g * 0.5, 0, t => { const x = R(), e = clap ? env(t, 0.001, 0.008) + env(t - 0.011, 0.001, 0.008) + env(t - 0.023, 0.001, 0.075) : env(t, 0.001, 0.07); return f(x, clap ? 1500 : 2600, 0.9)[1] * e * 1.7 + (clap ? 0 : sin(185 * t) * env(t, 0.001, 0.045)) }, 0.25) }
  const hat = (b: number, g = 1, open = false, pan = 0.2) => { const f = svf(); add(b, open ? 0.22 : 0.06, g * 0.2, pan, t => f(R(), 8500, 0.8)[2] * env(t, 0.0008, open ? 0.075 : 0.018)) }
  const bass = (b: number, m: number, len: number, g = 1, dirt = 0) => { const f = svf(), h = hz(m); add(b, len * beat, g * 0.42, 0, t => { const x = dirt ? Math.tanh((1 + dirt * 2) * sin(h * t)) : f(saw(h * t) + 0.5 * sqr(h * t), 260 + 700 * Math.exp(-t * 9), 1.1)[0]; return x * Math.min(1, t * 120) * (dirt ? Math.exp(-t * 1.2) : 1) }, 0, !dirt) }
  const pluck = (b: number, m: number, g = 1, pan = 0, dec = 0.16, tone = 1) => { const h = hz(m); add(b, dec * 5, g * 0.17, pan, t => (sin(h * t) + 0.5 * tone * tri(2 * h * t) * Math.exp(-t * 9) + 0.25 * tone * sin(3 * h * t) * Math.exp(-t * 16)) * env(t, 0.003, dec), 0.5) }
  const pad = (b: number, ms: number[], len: number, g = 1, bright = 900) => ms.forEach((m, i) => { const f = svf(), h = hz(m), L = len * beat; add(b, L + 0.25, g * 0.1, i % 2 ? 0.45 : -0.45, t => f(saw(h * t) + saw(h * 1.004 * t) + saw(h * 0.996 * t), bright, 0.7)[0] * Math.min(1, t * 5) * Math.min(1, (L + 0.25 - t) * 4), 0.45, true) })
  const B = tk.bars
  for (let q = 0; q < B; q++) {
    const b = q * 4, full = q >= 4 && q < B - 2, last = q === B - 1
    if (id === 'pulso') {
      const root = [57, 53, 60, 55][q % 4], min = q % 4 === 0, ch = [root, root + (min ? 3 : 4), root + 7, root + 12]
      if (!last) for (let k = 0; k < 4; k++) { kick(b + k); if (q >= 2) hat(b + k + 0.5, 1, k % 2 === 1); if (full && k % 2) snare(b + k, 0.9, true); if (full) { hat(b + k + 0.25, 0.4); hat(b + k + 0.75, 0.5) } } else kick(b)
      if (q >= 2 && !last) for (let k = 0; k < 8; k++) if (k % 2 || !full) bass(b + k / 2, root - 24 + (k === 7 ? 12 : 0), 0.45)
      pad(b, ch.map(x => x), 4, 0.8, full ? 1300 : 600); if (full) for (let k = 0; k < 16; k++) pluck(b + k / 4, ch[[0, 2, 3, 1, 2, 3, 0, 2][k % 8]] + 12, k % 4 ? 0.7 : 1, k % 2 ? 0.4 : -0.4, 0.09)
    } else if (id === 'impulso') {
      const root = [45, 45, 41, 43][q % 4], mel = [[0, 69], [0.75, 72], [1.5, 76], [2.5, 75], [3, 72]]
      for (const [k, m] of mel) pluck(b + k, m + (q % 4 === 2 ? -4 : q % 4 === 3 ? -2 : 0), 1, k % 1 ? 0.3 : -0.3, 0.3, 1.4); pad(b, [root + 12, root + 19, root + 24], 4, 0.6, 500)
      if (full) { kick(b, 1, 40); kick(b + 1.75, 0.8, 40); if (q % 2) kick(b + 2.5, 0.9, 40); snare(b + 2, 1.1); snare(b + 2, 0.7, true); bass(b, root - 12, 1.6, 1.15, 1); bass(b + 1.75, root - 12, 0.7, 1, 1); bass(b + 2.5, root - 12 + (q % 4 === 3 ? 3 : 0), 1.3, 1, 1)
        for (let k = 0; k < 8; k++) hat(b + k / 2, k % 2 ? 0.7 : 1); if (q % 2) for (let k = 0; k < 6; k++) hat(b + 3 + k / 6, 0.4 + k * 0.1, false, -0.3); if (q % 4 === 3) for (let k = 0; k < 4; k++) hat(b + 1.5 + k / 8, 0.6) } else if (q >= 2 || last) kick(b, 1, 40)
    } else if (id === 'brisa') {
      const ch = [[50, 60, 64, 65, 69], [43, 59, 62, 65, 69], [48, 59, 62, 64, 67], [45, 60, 64, 67, 71]][q % 4]
      ch.slice(1).forEach((m, i) => { pluck(b + i * 0.03, m, 1.3, i % 2 ? 0.3 : -0.3, 0.9, 0.35); if (!last) pluck(b + 2.5 + i * 0.03, m, 0.8, i % 2 ? 0.3 : -0.3, 0.6, 0.3) }); bass(b, ch[0] - 12, 1.8, 0.7); if (!last) bass(b + 2.5, ch[0] - 12, 1.2, 0.6)
      if (q >= 2 && !last) { kick(b, 0.65); kick(b + 2.5, 0.55); snare(b + 1, 0.45); snare(b + 3, 0.45); for (let k = 0; k < 4; k++) { hat(b + k, 0.5); hat(b + k + 0.58, 0.35) } }
      if (full) for (const [k, i, o] of [[0.5, 3, 12], [1.25, 4, 12], [2, 2, 12], [3.25, 3, 12]]) if ((q + k * 4) % 3 !== 1) pluck(b + k, ch[i] + o, 0.7, 0.4, 0.35, 0.6)
    } else if (id === 'sol') {
      const root = [60, 55, 57, 53][q % 4], ch = [root, root + (q % 4 === 2 ? 3 : 4), root + 7], mel = [[0, 12], [0.5, 16], [1, 19], [2, 16], [2.5, 14], [3, 12]]
      for (const k of [0, 1, 1.5, 2.5, 3, 3.5]) ch.forEach((m, i) => pluck(b + k + i * 0.018, m + 12, k % 1 ? 0.7 : 1, 0.25, 0.13, 1.5)); if (!last) { bass(b, root - 24, 0.9); bass(b + 1.5, root - 17, 0.5, 0.8); bass(b + 2, root - 24, 0.9); bass(b + 3.5, root - 17, 0.4, 0.8) }
      if (q >= 2 && !last) { kick(b, 0.85); kick(b + 2, 0.85); snare(b + 1, 0.8, true); snare(b + 3, 0.8, true); for (let k = 0; k < 8; k++) hat(b + k / 2, k % 2 ? 0.8 : 0.4, false, -0.25) } if (full && q % 4 !== 3) for (const [k, i] of mel) pluck(b + k, 60 + [i, i - 1, i, i - 3][q % 4], 1.1, -0.3, 0.22, 0.5); if (last) kick(b, 0.8)
    } else {
      const root = [45, 41, 48, 43][q % 4], third = q % 4 === 0 ? 3 : 4, up = Math.min(1, 0.35 + q / B); pad(b, [root + 12, root + 12 + third, root + 19, root + 24], 4, 1.3 * up, 500 + 1500 * up); bass(b, root - 12, 3.8, 0.7 * up)
      for (let k = 0; k < 8; k++) pluck(b + k / 2, root + 24 + [0, 7, 12, 7, third + 12, 7, 12, 7][k], 0.9 * up, k % 2 ? 0.35 : -0.35, 0.18, 1.2); if (q >= 4 && !last) { kick(b, 1, 50); kick(b + 1.5, 0.6, 55); kick(b + 2, 0.9, 50); kick(b + 3, 0.6, 60); kick(b + 3.5, 0.7, 60); if (q >= 8) snare(b + 2, 0.7) } else if (last) { kick(b, 1.1, 40); hat(b, 2, true) }
    }
    await on((q + 1) / B * 0.9)
  }
  reverb(wet, 1); for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) dry[c][i] = Math.tanh((dry[c][i] + wet[c][i] * 0.35 - 0) * 0.9)
  return level(dry, 0.82)
}
export const trackBeats = (t: Track) => ({ bpm: t.bpm, down: 0, times: Array.from({ length: t.bars * 4 }, (_, i) => +(i * 60 / t.bpm).toFixed(4)) })
export const renderSound = (id: string) => level(SOUNDS.find(s => s.id === id)!.make())
export function wav([l, r]: Buf): Blob {
  const n = l.length, b = new DataView(new ArrayBuffer(44 + n * 4)), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)) }
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 4, true)
  for (let i = 0; i < n; i++) { b.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true); b.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true) } return new Blob([b], { type: 'audio/wav' })
}
