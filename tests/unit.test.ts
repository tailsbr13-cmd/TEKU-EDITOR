import { describe, expect, it } from 'vitest'
import * as T from '../src/core/timeline'
import { newClip, newProject, style0, EQ_FREQS } from '../src/core/factory'
import type { Asset, Project } from '../src/core/types'
import { curve0, curveAt, curveTable, parseCube } from '../src/engine/color'
import { decodeText, parseSrt, toSrt } from '../src/core/srt'
import { buildCues, cleanWords, speechWindows } from '../src/ai/segment'
import { Equalizer, limit, Resampler, SR, Stretcher, varispeed, type Source, type Stereo } from '../src/engine/dsp'

const asset = (id = 'a', dur = 10): Asset => ({ id, kind: 'video', name: id, size: 1, storage: 'app', path: id, mime: '', dur, w: 1920, h: 1080, fps: 30, hasAudio: true })
const vid = (o = {}) => newClip('video', { assetId: 'a', dur: 10, ...o })
function proj(...durs: number[]): Project { const p = newProject('t'); p.assets.push(asset()); T.insertMain(p, durs.map(d => vid({ dur: d })), 0); return p }
const starts = (p: Project) => T.mainClips(p).map(c => +c.start.toFixed(3))

describe('linha do tempo', () => {
  it('mantém a trilha principal contígua', () => { const p = proj(3, 4, 2); expect(starts(p)).toEqual([0, 3, 7]); T.deleteClips(p, [T.mainClips(p)[1].id]); expect(starts(p)).toEqual([0, 3]) })
  it('divide e junta sem perder conteúdo', () => {
    const p = proj(6), c = T.mainClips(p)[0]; T.setSpeed(p, c.id, 2); expect(c.dur).toBe(3)
    const r = T.splitClip(p, c.id, 1)!; const b = T.getClip(p, r)!
    expect([c.dur, b.start, b.in, b.dur]).toEqual([1, 1, 2, 2]); expect(T.joinNext(p, c.id)).toBe(true); expect([p.clips.length, c.dur]).toEqual([1, 3])
  })
  it('não divide na borda', () => { const p = proj(3); expect(T.splitClip(p, p.clips[0].id, 0.01)).toBeNull() })
  it('divide keyframes interpolando na emenda', () => {
    const p = proj(4), c = p.clips[0]; c.keys = [{ ...c.tf, x: 0, t: 0, ease: 'linear' }, { ...c.tf, x: 1, t: 4, ease: 'linear' }]
    const r = T.getClip(p, T.splitClip(p, c.id, 1)!)!; expect(T.transformAt(c, 1).x).toBeCloseTo(.25); expect(T.transformAt(r, 0).x).toBeCloseTo(.25); expect(T.transformAt(r, 3).x).toBeCloseTo(1)
  })
  it('apara respeitando os limites do arquivo', () => {
    const p = proj(4), c = p.clips[0]; T.trimClip(p, c.id, 'r', 99); expect(c.dur).toBe(10); T.trimClip(p, c.id, 'l', 2); expect([c.start, c.in, c.dur]).toEqual([0, 2, 8]); T.trimClip(p, c.id, 'l', -5); expect([c.in, c.dur]).toEqual([0, 10])
  })
  it('transições sobrepõem e são limitadas', () => { const p = proj(2, 2); T.mainClips(p)[1].trans = { type: 'fade', dur: 9 }; T.relayout(p); const c = T.mainClips(p)[1]; expect(c.trans!.dur).toBeCloseTo(1.8); expect(c.start).toBeCloseTo(.2) })
  it('camadas acompanham o vídeo e não se sobrepõem', () => {
    const p = proj(3, 3), t = newClip('text', { dur: 1, text: 'x', style: style0() }); T.addLayer(p, t, 4); T.deleteClips(p, [T.mainClips(p)[0].id]); expect(t.start).toBe(1)
    const u = newClip('text', { dur: 1, text: 'y', style: style0() }); T.addLayer(p, u, 1.5); expect(u.trackId).not.toBe(t.trackId)
  })
  it('reordena clipes', () => { const p = proj(3, 2, 1), [a, b, c] = T.mainClips(p); T.moveClip(p, c.id, 0, p.tracks[0].id); expect(T.mainClips(p).map(x => x.id)).toEqual([c.id, a.id, b.id]); expect(starts(p)).toEqual([0, 1, 4]) })
  it('move de camada para a principal e de volta', () => { const p = proj(3), l = vid({ dur: 2 }); T.addLayer(p, l, 1); T.moveClip(p, l.id, 5, p.tracks[0].id); expect(T.mainClips(p).length).toBe(2); const tr = { ...p.tracks[1] }; T.moveClip(p, l.id, 0, tr.id); expect(T.isMain(p, l)).toBe(false) })
  it('separa o som', () => { const p = proj(3), id = T.extractAudio(p, p.clips[0].id)!; expect(T.getClip(p, id)!.type).toBe('audio'); expect(p.clips[0].muted).toBe(true); expect(p.tracks.at(-1)!.kind).toBe('audio') })
  it('congela quadro no meio', () => { const p = proj(4); T.insertFreeze(p, p.clips[0].id, 1, 'img', 2); expect(T.mainClips(p).map(c => [c.type, c.start, c.dur])).toEqual([['video', 0, 1], ['image', 1, 2], ['video', 3, 3]]) })
  it('fades e envelope de volume', () => { const c = newClip('audio', { dur: 4, fadeIn: 1, fadeOut: 2, volume: .5 }); expect([0, .5, 1.5, 3, 4].map(t => T.gainAt(c, t))).toEqual([0, .25, .5, .25, 0]); c.volKeys = [{ t: 1, v: 1 }, { t: 2, v: 0 }]; expect(T.gainAt(c, 1.5)).toBeCloseTo(.25) })
  it('duplica e une legendas com palavras', () => {
    const p = proj(5), c = newClip('text', { caption: true, text: 'a b c d', dur: 2, style: style0(), words: 'abcd'.split('').map((w, i) => ({ w, t0: i / 2, t1: i / 2 + .5 })) }); T.addLayer(p, c, 1)
    const r = T.getClip(p, T.splitClip(p, c.id, 2)!)!; expect([c.text, r.text, r.words![0].t0]).toEqual(['a b', 'c d', 0]); T.joinNext(p, c.id); expect([c.text, c.words!.length, c.dur]).toEqual(['a b c d', 4, 2])
  })
})
describe('SRT', () => {
  it('lê variações e grava de volta', () => {
    const q = parseSrt('\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Olá</i>\r\nmundo\r\n\r\n2\r\n01:02:03.5 --> 01:02:04,000\r\nTchau\r\n'); expect(q).toEqual([{ a: 1, b: 2.5, text: 'Olá\nmundo' }, { a: 3723.5, b: 3724, text: 'Tchau' }])
    const s = toSrt(q.map(x => newClip('text', { caption: true, start: x.a, dur: x.b - x.a, text: x.text }))); expect(s).toContain('01:02:03,500 --> 01:02:04,000'); expect(parseSrt(s)).toEqual(q)
  })
  it('sem linha em branco entre blocos', () => expect(parseSrt('1\n00:00:01,000 --> 00:00:02,000\nA\n2\n00:00:02,000 --> 00:00:03,000\nB').map(x => x.text)).toEqual(['A', 'B']))
  it('acentos em Windows-1252', () => expect(decodeText(new Uint8Array([0x61, 0xe7, 0xe3, 0x6f]).buffer)).toBe('ação'))
})
describe('legendas automáticas', () => {
  const W = (s: string, step = .3) => s.split(' ').map((w, i) => ({ w, t0: i * step, t1: i * step + step }))
  it('quebra por pontuação e limite', () => { const c = buildCues(W('Olá, tudo bem? Hoje vamos aprender a editar um vídeo completo do zero no celular.'), 'frases'); expect(c[0].text).toBe('Olá, tudo bem?'); expect(c.every(x => x.text.length <= 42)).toBe(true); expect(c.map(x => x.text).join(' ')).toContain('no celular.'); c.slice(1).forEach((x, i) => expect(x.a).toBeGreaterThanOrEqual(c[i].b - 1e-6)) })
  it('modo curto e palavra', () => { expect(buildCues(W('um dois três quatro cinco seis'), 'curtas').every(c => c.words.length <= 4)).toBe(true); expect(buildCues(W('a b c'), 'palavra').length).toBe(3) })
  it('janelas de fala', () => { const v = Array.from({ length: 6000 }, (_, i) => (i > 200 && i < 1000) || (i > 4000 && i < 5500) ? 1 : 0), w = speechWindows(v, 60); expect(w.length).toBe(2); expect(w[0].a).toBeCloseTo(1.76, 1); expect(w.every(x => x.b - x.a <= 28)).toBe(true) })
  it('limpa alucinações e junta pontuação', () => { expect(cleanWords([{ text: ' Legendas pela comunidade Amara.org', timestamp: [0, 1] }], { a: 0, b: 5 })).toEqual([]); expect(cleanWords([{ text: ' oi', timestamp: [0, .4] }, { text: '!', timestamp: [.4, .5] }], { a: 10, b: 12 })).toEqual([{ w: 'oi!', t0: 10, t1: 10.5 }]) })
  it('reúne pedaços de palavra', () => expect(cleanWords([{ text: ' com', timestamp: [0, .2] }, { text: 'pleto', timestamp: [.2, .5] }, { text: ' já', timestamp: [.5, .8] }], { a: 0, b: 2 }).map(w => w.w)).toEqual(['completo', 'já']))
})
describe('áudio', () => {
  const sine = (f: number, amp = .5): Source => { let k = 0; return { async read(n) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = amp * Math.sin(2 * Math.PI * f * k++ / SR); return [a, a.slice()] as Stereo } } }
  const freq = (x: Float32Array) => { let z = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) z++; return z * SR / x.length }
  const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)
  const take = async (s: Source, blocks = 20) => { const o = new Float32Array(blocks * 4800); for (let i = 0; i < blocks; i++) o.set((await s.read(4800))[0], i * 4800); return o.subarray(9600) }
  it('reamostra mudando o tom', async () => expect(freq(await take(new Resampler(sine(440), 2)))).toBeCloseTo(880, -1))
  it('estica sem mudar o tom', async () => { for (const t of [.5, 1.5, 2]) { const x = await take(new Stretcher(sine(440), t)); expect(Math.abs(freq(x) - 440)).toBeLessThan(8); expect(rms(x)).toBeGreaterThan(.3) } })
  it('velocidade com e sem tom, e semitons', async () => { expect(Math.abs(freq(await take(varispeed(sine(300), 2, 0, true))) - 300)).toBeLessThan(8); expect(Math.abs(freq(await take(varispeed(sine(300), 2, 0, false))) - 600)).toBeLessThan(8); expect(Math.abs(freq(await take(varispeed(sine(300), 1, 12, true))) - 600)).toBeLessThan(10) })
  it('equalizador muda só a banda escolhida', async () => { const g = async (f: number, eq: number[]) => { const [a, b] = await sine(f).read(48000); new Equalizer(eq, EQ_FREQS).process([a, b]); return 20 * Math.log10(rms(a.subarray(4800)) / (.5 / Math.SQRT2)) }; expect(await g(60, [12, 0, 0, 0, 0])).toBeGreaterThan(5); expect(Math.abs(await g(3600, [12, 0, 0, 0, 0]))).toBeLessThan(.5); expect(await g(910, [0, 0, -12, 0, 0])).toBeCloseTo(-12, 0); expect(await g(18000, [0, 0, 0, 0, 12])).toBeGreaterThan(9) })
  it('limitador nunca passa de 1', () => { const x = new Float32Array([.5, -.79, 1.5, -4]); limit(x); expect(x[0]).toBe(.5); expect(Math.max(...x.map(Math.abs))).toBeLessThanOrEqual(1) })
})

describe('cor', () => {
  it('curva passa pelos pontos, sem ondas', () => { const f = curveAt([[0, 0], [.25, .1], [.75, .9], [1, 1]]); expect(f(.25)).toBeCloseTo(.1); expect(f(.75)).toBeCloseTo(.9); let a = -1; for (let x = 0; x <= 1; x += .01) { expect(f(x)).toBeGreaterThanOrEqual(a - 1e-9); a = f(x) } })
  it('curva neutra não altera nada', () => { const t = curveTable(curve0()); for (let i = 0; i < 256; i++) expect(t[i * 4]).toBe(i) })
  it('lê LUT 3D, 1D e domínio', () => {
    const id = (n: number, m = 1) => { let s = ''; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) s += [r, g, b].map(x => x / (n - 1) * m).join(' ') + '\n'; return s }
    const l = parseCube('TITLE "x"\n# nota\nLUT_3D_SIZE 2\n' + id(2)); expect(l.size).toBe(2); expect([...l.data.slice(4, 8)]).toEqual([1, 0, 0, 1])
    const o = parseCube('LUT_1D_SIZE 2\n1 1 1\n0 0 0'); expect(o.size).toBe(33); expect(o.data[0]).toBe(1); expect(o.data.at(-2)).toBe(0)
    const d = parseCube('LUT_3D_SIZE 3\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n' + id(3)); expect(d.data[2 * 4]).toBeCloseTo(.5)
    expect(() => parseCube('LUT_3D_SIZE 3\n0 0 0')).toThrow()
  })
})
