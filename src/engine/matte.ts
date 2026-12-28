/**
 * Máscaras do recorte de fundo: guardadas em blocos comprimidos e lidas pelo tempo do arquivo original,
 * para que cortes, velocidade e exportação usem sempre a máscara do quadro certo.
 */
import type { Asset } from '../core/types'
import { assetBlob } from '../media/assets'

const MAGIC = 0x314d4b54, GROUP = 12, KEEP = 4
interface Head { w: number; h: number; ts: number[]; every: number; fps: number; off: number[] }
const pipe = async (b: BlobPart, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer())

export class MatteWriter {
  private parts: Blob[] = []; private buf: Uint8Array[] = []; private ts: number[] = []; private off = [0]
  constructor(private w: number, private h: number, private every: number, private fps: number) {}
  async add(t: number, m: Uint8Array) { this.ts.push(+t.toFixed(5)); this.buf.push(m); if (this.buf.length === GROUP) await this.flush() }
  private async flush() {
    if (!this.buf.length) return
    const n = this.w * this.h, o = new Uint8Array(n * this.buf.length); let prev: Uint8Array | null = null
    // 64 níveis bastam para a borda e deixam o arquivo várias vezes menor; cada quadro guarda só o que mudou
    this.buf.forEach((m, k) => { const q = new Uint8Array(n); for (let i = 0; i < n; i++) q[i] = m[i] >= 252 ? 63 : m[i] >> 2; for (let i = 0; i < n; i++) o[k * n + i] = prev ? q[i] ^ prev[i] : q[i]; prev = q })
    const z = await pipe(o as Uint8Array<ArrayBuffer>, new CompressionStream('deflate-raw')); this.parts.push(new Blob([z as Uint8Array<ArrayBuffer>])); this.off.push(this.off.at(-1)! + z.length); this.buf = []
  }
  async done(): Promise<Blob> {
    await this.flush(); const head = new TextEncoder().encode(JSON.stringify({ w: this.w, h: this.h, ts: this.ts, every: this.every, fps: this.fps, off: this.off } satisfies Head))
    return new Blob([new Uint32Array([MAGIC, head.length]), head, ...this.parts], { type: 'application/x-teku-mask' })
  }
}

export interface MatteFrame { px: Uint8Array; w: number; h: number; key: string }
export class Matte {
  private head?: Head; private file?: Blob; private base = 0; private groups = new Map<number, Uint8Array[]>(); private busy = new Map<number, Promise<void>>(); private opening?: Promise<void>
  private mixed?: MatteFrame; bad = false
  constructor(private id: string, private src: () => Promise<Blob>, private changed: () => void) {}
  private open() {
    return (this.opening ??= (async () => {
      const f = await this.src(), [m, n] = new Uint32Array(await f.slice(0, 8).arrayBuffer()); if (m !== MAGIC) throw new Error('máscara inválida')
      this.head = JSON.parse(await f.slice(8, 8 + n).text()); this.base = 8 + n; this.file = f
    })().catch(e => { this.bad = true; console.warn('máscara', e) }))
  }
  private load(g: number): Promise<void> {
    const hit = this.groups.get(g); if (hit) { this.groups.delete(g); this.groups.set(g, hit); return Promise.resolve() }
    let p = this.busy.get(g)
    if (!p) {
      p = (async () => {
        const h = this.head!, n = h.w * h.h, d = await pipe(this.file!.slice(this.base + h.off[g], this.base + h.off[g + 1]), new DecompressionStream('deflate-raw')), out: Uint8Array[] = []
        for (let k = 0; k * n < d.length; k++) { const q = d.subarray(k * n, (k + 1) * n); if (k) { const b = d.subarray((k - 1) * n, k * n); for (let i = 0; i < n; i++) q[i] ^= b[i] } out.push(q) }
        for (const q of out) for (let i = 0; i < n; i++) q[i] = q[i] === 63 ? 255 : q[i] * 4 + (q[i] >> 4)
        this.groups.set(g, out); while (this.groups.size > KEEP) this.groups.delete(this.groups.keys().next().value!)
      })().catch(e => { this.bad = true; console.warn('máscara', e) }).finally(() => { this.busy.delete(g); this.changed() })
      this.busy.set(g, p)
    }
    return p
  }
  /** Quadros vizinhos e mistura para o segundo `t`. Só há mistura quando a análise pulou quadros. */
  private find(t: number): [number, number, number] {
    const { ts, every, fps } = this.head!; let a = 0, b = ts.length - 1
    while (a < b) { const m = (a + b + 1) >> 1; if (ts[m] <= t + 2e-3) a = m; else b = m - 1 }
    if (every < 2 || a === ts.length - 1 || t <= ts[a]) return [a, a, 0]
    const shown = ts[a] + Math.floor((t - ts[a]) * fps + 0.05) / fps; return [a, a + 1, Math.min(1, Math.max(0, (shown - ts[a]) / (ts[a + 1] - ts[a])))]
  }
  async prepare(t: number) { await this.open(); if (this.bad) return; const [a, b] = this.find(t); await this.load(Math.floor(a / GROUP)); if (Math.floor(b / GROUP) !== Math.floor(a / GROUP)) { await this.load(Math.floor(b / GROUP)) } }
  /** Máscara pronta para uso, ou null enquanto carrega. */
  at(t: number): MatteFrame | null {
    if (this.bad) return null
    if (!this.head) { void this.open().then(this.changed); return null }
    const [a, b, k] = this.find(t), ga = Math.floor(a / GROUP), gb = Math.floor(b / GROUP), A = this.groups.get(ga)?.[a % GROUP], B = this.groups.get(gb)?.[b % GROUP], { w, h } = this.head
    if (!A) void this.load(ga); if (!B && gb !== ga) void this.load(gb)
    if ((gb + 1) * GROUP < this.head.ts.length && a % GROUP > GROUP / 2 && !this.groups.has(ga + 1)) void this.load(ga + 1)
    if (!A) return null
    if (k < 0.02 || !B) return { px: A, w, h, key: `${this.id}:${a}` }
    if (k > 0.98) return { px: B, w, h, key: `${this.id}:${b}` }
    const key = `${this.id}:${a}+${k.toFixed(2)}`; if (this.mixed?.key === key) return this.mixed
    const px = new Uint8Array(w * h), q = Math.round(k * 256); for (let i = 0; i < px.length; i++) px[i] = A[i] + ((B[i] - A[i]) * q >> 8)
    return (this.mixed = { px, w, h, key })
  }
}
const open = new Map<string, Matte>()
export const mattes = {
  changed: () => {},
  get(a: Asset | undefined): Matte | null { if (!a?.matteOf) return null; let m = open.get(a.id); if (!m) { m = new Matte(a.id, () => assetBlob(a), () => mattes.changed()); open.set(a.id, m); if (open.size > 8) open.delete(open.keys().next().value!) } return m },
}

/**
 * Firma a máscara entre quadros: apaga falhas de um quadro só (o vizinho anterior e o seguinte concordam entre si)
 * e amortece oscilações pequenas, sem atrasar movimentos de verdade.
 */
export class Steady {
  private last: Uint8Array | null = null; private cur: { t: number; m: Uint8Array } | null = null
  constructor(private out: (t: number, m: Uint8Array) => Promise<void>) {}
  async push(t: number, m: Uint8Array) { const c = this.cur; this.cur = { t, m }; if (c) await this.emit(c, m) }
  async end() { if (this.cur) await this.emit(this.cur, null); this.cur = null }
  private async emit({ t, m }: { t: number; m: Uint8Array }, next: Uint8Array | null) {
    const p = this.last, o = m.slice()
    if (p) {
      let d = 0; for (let i = 0; i < m.length; i += 7) d += Math.abs(m[i] - p[i])
      if (d / (m.length / 7) < 45) for (let i = 0; i < m.length; i++) {
        let v = m[i]; const a = p[i]
        if (next && Math.abs(a - next[i]) < 28 && Math.abs(v - a) > 28 && Math.abs(v - next[i]) > 28) v = (a + next[i]) >> 1
        const e = v - a; o[i] = Math.abs(e) < 48 ? a + e * 0.55 : v
      }
    }
    this.last = o; await this.out(t, o)
  }
}
/** Pessoa ou objeto? Decide comparando os dois recortes: em cenas com pessoa eles concordam e o de pessoa é nítido. */
export function looksLikePerson(person: Uint8Array, pw: number, ph: number, thing: Uint8Array, tw: number, th: number) {
  let inter = 0, uni = 0, soft = 0, area = 0
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const a = person[Math.floor((y + .5) * ph / 96) * pw + Math.floor((x + .5) * pw / 96)], b = thing[Math.floor((y + .5) * th / 96) * tw + Math.floor((x + .5) * tw / 96)]
    if (a > 25 && a < 230) soft++; if (a > 128) area++; if (a > 128 && b > 128) inter++; if (a > 128 || b > 128) uni++
  }
  return { iou: uni ? inter / uni : 0, soft: area ? soft / area : 9, area: area / 9216 }
}
