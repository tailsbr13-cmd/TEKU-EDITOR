import { describe, expect, it } from 'vitest'
import * as T from '../src/core/timeline'
import { newClip, newProject, style0, EQ_FREQS } from '../src/core/factory'
import type { Asset, Project } from '../src/core/types'
import { curve0, curveAt, curveTable, parseCube } from '../src/engine/color'
import { sceneCuts, SILENCE0, silentSpans } from '../src/ai/analyze'
import { Loudness, VoiceEnhancer } from '../src/engine/dsp'
import { crew } from '../src/ai/captions'
import { decodeText, parseSrt, toSrt } from '../src/core/srt'
import { buildCues, cleanWords, speechWindows } from '../src/ai/segment'
import { Equalizer, Limiter, LOOK, Resampler, SR, Stretcher, varispeed, type Source, type Stereo } from '../src/engine/dsp'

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
  it('limitador: segura picos sem distorcer e não toca no que cabe', () => {
    const tone = (a: number, n = 48000): Stereo => { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = a * Math.sin(2 * Math.PI * 1000 * i / 48000); return [x, x.slice()] }, thd = (x: Float32Array) => { let h = 0, f = 0; for (const k of [1, 2, 3, 5, 7, 9]) { let s = 0, c = 0; for (let i = 24000; i < 48000; i++) { s += x[i] * Math.sin(2 * Math.PI * 1000 * k * i / 48000); c += x[i] * Math.cos(2 * Math.PI * 1000 * k * i / 48000) } if (k === 1) f = Math.hypot(s, c); else h += s * s + c * c } return Math.sqrt(h) / f }
    const loud = tone(1.6); new Limiter().process(loud); expect(Math.max(...loud[0].map(Math.abs))).toBeLessThanOrEqual(.9701); expect(thd(loud[0])).toBeLessThan(.005)
    const ok = tone(.9), was = ok[0].slice(); new Limiter().process(ok); expect(ok[0].slice(LOOK)).toEqual(was.slice(0, 48000 - LOOK))
    const spike: Stereo = [new Float32Array(48000).fill(.1), new Float32Array(48000).fill(.1)]; spike[0][9000] = -4; new Limiter().process(spike); expect(Math.max(...spike[0].map(Math.abs))).toBeLessThanOrEqual(.9701); expect(spike[0][47000]).toBeCloseTo(.1, 3)
    const a = tone(1.6), b = tone(1.6), l = new Limiter(); new Limiter().process(a); for (let i = 0; i < 48000; i += 1000) l.process([b[0].subarray(i, i + 1000), b[1].subarray(i, i + 1000)]); expect(b[0]).toEqual(a[0])
  })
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

describe('etapa 3', () => {
  const cap = (start: number, dur: number, n = 2) => newClip('text', { caption: true, text: 'a b', start, dur, style: style0(), words: Array.from({ length: n }, (_, i) => ({ w: 'x', t0: i * dur / n, t1: (i + 1) * dur / n })) })
  it('corta trechos da principal e leva legendas, som separado e marcadores', () => {
    const p = proj(10, 5), c = T.mainClips(p)[0], b = T.mainClips(p)[1], au = T.extractAudio(p, c.id)!
    T.addLayer(p, cap(1, 1), 1); T.addLayer(p, cap(6, 2), 6); p.markers = [{ id: 'm', t: 9, label: '', color: '' }]
    expect(T.cutRanges(p, c.id, [[2, 4], [7, 7.5]])).toBe(2)
    expect(T.mainClips(p).map(x => [x.start, x.in, x.dur].map(v => +v.toFixed(3)))).toEqual([[0, 0, 2], [2, 4, 3], [5, 7.5, 2.5], [7.5, 0, 5]]); expect(b.start).toBeCloseTo(7.5)
    const s = p.clips.filter(x => x.type === 'audio').sort((x, y) => x.start - y.start); expect(s.some(x => x.id === au)).toBe(true); expect(s.map(x => [x.start, x.in, x.dur].map(v => +v.toFixed(3)))).toEqual([[0, 0, 2], [2, 4, 3], [5, 7.5, 2.5]])
    const k = p.clips.filter(x => x.caption); expect(k.map(x => [+x.start.toFixed(3), +x.dur.toFixed(3)])).toEqual([[1, 1], [4, 1.5]]); expect(k[1].words![1].t1).toBeCloseTo(1.5); expect(p.markers[0].t).toBeCloseTo(6.5)
  })
  it('corta começo e fim, com velocidade', () => { const p = proj(8), c = p.clips[0]; T.setSpeed(p, c.id, 2); T.cutRanges(p, c.id, [[0, 1], [3, 4]]); expect(T.mainClips(p).map(x => [x.start, x.in, x.dur])).toEqual([[0, 2, 2]]) })
  it('trilha de áudio fecha os espaços', () => { const p = proj(3), a = newClip('audio', { assetId: 'a', dur: 6 }); T.addLayer(p, a, 1); T.cutRanges(p, a.id, [[2, 3]]); expect(T.trackClips(p, a.trackId).map(x => [x.start, x.in, x.dur])).toEqual([[1, 0, 2], [3, 3, 3]]) })
  it('não apaga o clipe inteiro nem deixa farelos', () => { const p = proj(4), c = p.clips[0]; expect(T.cutRanges(p, c.id, [[0, 4]])).toBe(0); expect(T.tidyRanges([[1, 2], [2.05, 3], [3.95, 4]], 4)).toEqual([[1, 3]]) })
  it('divide em várias cenas', () => { const p = proj(6); expect(T.splitMany(p, p.clips[0].id, [4, 1.5]).length).toBe(3); expect(starts(p)).toEqual([0, 1.5, 4]) })
  it('move, cola e leva em bloco', () => {
    const p = proj(1, 2, 3), [a, b, c] = T.mainClips(p), t = cap(1, 1), u = cap(3, 1); p.anchor = false; T.addLayer(p, t, 1); T.addLayer(p, u, 3, t.trackId)
    T.shiftClips(p, [t.id, u.id], -5); expect([t.start, u.start]).toEqual([0, 2]); T.moveMainBlock(p, [a.id, c.id], 1); expect(T.mainClips(p).map(x => x.id)).toEqual([b.id, a.id, c.id])
    const ids = T.pasteClips(p, [structuredClone(t), structuredClone(u)], 10); expect(ids.map(i => T.getClip(p, i)!.start)).toEqual([10, 12]); const m = T.pasteClips(p, [structuredClone(b)], 0, b.id); expect(T.mainClips(p)[1].id).toBe(m[0])
  })
  it('acha silêncios por fala e por volume', () => {
    const vad = new Float32Array(600), db = new Float32Array(600).fill(-70); vad.fill(1, 100, 300); db.fill(-20, 100, 300); vad.fill(1, 330, 400); db.fill(-20, 330, 400); vad.fill(1, 500, 503); db.fill(-20, 450, 600)
    expect(silentSpans({ vad, db }, SILENCE0)).toEqual([[0, .85], [4.15, 6]]); expect(silentSpans({ vad, db }, { ...SILENCE0, mode: 'volume', min: .4 })).toEqual([[0, .85], [4.15, 4.35]])
  })
  it('acha cortes de cena e ignora movimento contínuo', () => { const t = Array.from({ length: 200 }, (_, i) => i / 30), score = t.map(() => .02); score[60] = .5; score.fill(.3, 100, 140); expect(sceneCuts({ t, score }, .5)).toEqual([2]) })
  it('mede volume percebido', () => { const n = SR * 3, x = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 997 * i / SR) * Math.pow(10, -23 / 20)), l = new Loudness(); l.add([x, x.slice()]); expect(l.value).toBeCloseTo(-23, 0) })
  it('voz: nivela trechos altos e baixos', () => { const g = (amp: number) => { const v = new VoiceEnhancer(1, 1), x = Float32Array.from({ length: SR }, (_, i) => amp * Math.sin(2 * Math.PI * 800 * i / SR)), s: Stereo = [x, x.slice()]; v.process(s); return Math.max(...s[0].subarray(SR / 2)) }; const d = 20 * Math.log10(g(.6) / g(.08)); expect(d).toBeLessThan(12); expect(d).toBeGreaterThan(2); expect(g(.08)).toBeGreaterThan(.09) })
})

import { advance, SHAPES, span, type Ramp } from '../src/core/ramp'
import { beatsOf, findBeats, fitToBeats, Onsets, rescale, velocity } from '../src/core/rhythm'
describe('velocidade variável', () => {
  it('ida e volta entre arquivo e linha do tempo', () => {
    for (const { pts } of SHAPES) { const r = pts.map(([x, v]) => [2 + x * 6, v]) as Ramp, L = span(r, 2, 8); let sum = 0; for (let i = 0; i < 6e4; i++) { const s = 2 + (i + .5) / 1e4; const k = r.findIndex(q => q[0] >= s), a = r[k - 1], b = r[k]; sum += 1e-4 / (a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0])) } expect(L).toBeCloseTo(sum, 3); expect(advance(r, 2, L)).toBeCloseTo(8, 6); expect(advance(r, 8, -L)).toBeCloseTo(2, 6); expect(span(r, 2, advance(r, 2, L * .37))).toBeCloseTo(L * .37, 6) }
  })
  it('dividir, aparar e juntar não mudam a imagem de cada instante', () => {
    const p = proj(6), c = p.clips[0]; T.setRamp(p, c.id, SHAPES[0].pts); const D = c.dur, img = (t: number) => { const k = T.mainClips(p).find(x => t >= x.start && t < T.end(x))!; return T.sourceTime(k, t) }, ts = [.1, .8, 1.7, 2.4, D - .1], ref = ts.map(img)
    T.splitClip(p, c.id, 1.2); T.splitClip(p, T.mainClips(p)[1].id, 2.1); expect(T.mainClips(p).length).toBe(3); ts.map(img).forEach((v, i) => expect(v).toBeCloseTo(ref[i], 5)); T.mainClips(p).forEach(k => expect(T.sourceTime(k, T.end(k))).toBeCloseTo(k.in + k.dur * k.speed, 6))
    T.joinNext(p, c.id); T.joinNext(p, c.id); expect(T.mainClips(p).length).toBe(1); expect(c.dur).toBeCloseTo(D, 6); T.trimClip(p, c.id, 'l', .8); expect(T.sourceTime(c, 0)).toBeCloseTo(ref[1], 5); T.trimClip(p, c.id, 'r', 999); expect(T.sourceTime(c, T.end(c))).toBeCloseTo(10, 5); T.trimClip(p, c.id, 'l', -99); expect(c.in).toBeCloseTo(0, 5)
    T.setRamp(p, c.id, null); expect([c.speed, +c.dur.toFixed(4)]).toEqual([1, 10])
  })
  it('som acompanha a curva, com e sem o tom original', async () => {
    const r: Ramp = [[0, .5], [2, 2], [4, 1]], D = span(r, 0, 4), at = (i: number) => { const e = 1e-4, t = i / SR; return (advance(r, 0, t + e) - advance(r, 0, t)) / e }
    // um clique a cada 0,5 s do arquivo precisa sair no instante previsto pela curva
    for (const keep of [false, true]) { let k = 0; const src: Source = { async read(n) { const o: Stereo = [new Float32Array(n), new Float32Array(n)]; for (let i = 0; i < n; i++, k++) { const m = k % 24000; o[0][i] = o[1][i] = m < 240 ? Math.sin(m * .4) * (1 - m / 240) : 0 } return o } }, v = varispeed(src, 1, 0, keep, at), n = Math.floor(D * SR), [l] = await v.read(n)
      for (let s = .5; s < 4; s += .5) { const t = span(r, 0, s), a = Math.floor((t - .06) * SR); let pk = 0, w = 0; for (let i = a; i < a + .12 * SR; i++) if (Math.abs(l[i] ?? 0) > pk) { pk = Math.abs(l[i]); w = i } expect(pk, `${keep} ${s}`).toBeGreaterThan(keep ? .1 : .3); expect(Math.abs(w / SR - t)).toBeLessThan(keep ? .03 : .008) } }
  })
})
describe('ritmo', () => {
  const song = (bpm: number, off: number, len: number, f: (b: number) => number, noise = .02) => { const o = new Onsets(), n = Math.floor(len * 100), P = 60 / bpm; let sd = 7; for (let h = 0; h < n; h++) { const l = new Float32Array(480); for (let i = 0; i < 480; i++) { const t = (h * 480 + i) / SR - off, b = Math.floor(t / P), x = t - b * P; sd = (sd * 16807) % 2147483647; const w = sd / 2147483647 - .5; l[i] = w * noise + .05 * Math.sin(t * 1400) + (t >= 0 ? f(b) * Math.exp(-x * 26) * Math.sin(2 * Math.PI * 62 * x) + .25 * Math.exp(-(x % (P / 2)) * 90) * w : 0) } o.push(l, l) } return o }
  it.each([[128, .21], [92.5, .4], [150, .05], [174, .3], [70, .5], [100, 0], [110, .12], [140, .33], [160, .2]])('%d bpm', (bpm, off) => {
    const b = findBeats(song(bpm, off, 24, k => k % 4 === 0 ? 1 : .55))!; expect(b).toBeTruthy(); const k = b.bpm / bpm; expect([.5, 1, 2].some(x => Math.abs(k - x) < .006), 'achou ' + b.bpm).toBe(true)
    const P = 60 / bpm * Math.min(1, 1 / k), er = b.times.slice(2, -2).map(t => { const x = (t - off) / P; return (x - Math.round(x)) * P }); expect(Math.max(...er.map(Math.abs))).toBeLessThan(.012)
    if (Math.abs(k - 1) < .01) expect(Math.abs(Math.round((b.times[b.down] - off) / P) % 4), JSON.stringify(b.bpm)).toBe(0)
  })
  it('não inventa batida em silêncio nem em ruído contínuo', () => { const z = new Onsets(), q = new Onsets(); let s = 3; for (let i = 0; i < 1500; i++) { z.push(new Float32Array(480), new Float32Array(480)); const x = Float32Array.from({ length: 480 }, () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - .5) * .3 }); q.push(x, x) } expect(findBeats(z)).toBeNull(); expect(findBeats(q)).toBeNull() })
  const music = (p: Project, start = 0) => { p.assets.push({ ...asset('m', 60), kind: 'audio', beats: { bpm: 120, times: Array.from({ length: 119 }, (_, i) => .25 + i * .5), down: 1 } }); const m = newClip('audio', { assetId: 'm', dur: 60 }); T.addLayer(p, m, start); return m }
  it('encaixa as emendas na batida mais próxima sem mover a música', () => {
    const p = proj(2.1, 3.4, 1.9), m = music(p, 1); const n = fitToBeats(p, beatsOf(p, m), 0, [m.id]); expect(n).toBe(3); T.mainClips(p).forEach(c => expect((T.end(c) - 1.25) / .5 % 1).toBeCloseTo(0, 5)); expect(m.start).toBe(1); expect(T.mainClips(p).map(c => +c.dur.toFixed(2))).toEqual([2.25, 3.5, 2])
  })
  it('monta com duração em batidas, respeita transições e o fim do arquivo', () => {
    const p = proj(9, 9, 9), m = music(p), b = beatsOf(p, m); T.mainClips(p)[1].trans = { type: 'fade', dur: .4 }; T.mainClips(p)[2].in = 9.2; T.mainClips(p)[2].dur = .8; fitToBeats(p, b, 4, [m.id]); const [x, y, z] = T.mainClips(p); expect(y.start + .2).toBeCloseTo(1.75, 5); expect(T.end(y)).toBeCloseTo(3.75, 5); expect(z.in + z.dur).toBeLessThanOrEqual(10.001); expect(T.end(z)).toBeCloseTo(4.25, 5); expect(x.start).toBe(0)
  })
  it('batida forte, metade e dobro', () => { const p = proj(4), m = music(p); expect(beatsOf(p, m, 4).slice(0, 2)).toEqual([.75, 2.75]); const b = p.assets.at(-1)!.beats!, h = rescale(b, .5); expect([h.bpm, h.times[0], h.times[h.down]]).toEqual([60, .75, .75]); expect(rescale(b, 2).times.slice(0, 3)).toEqual([.25, .5, .75]) })
  it('velocidade na batida mantém duração e trecho', () => { const p = proj(6), m = music(p), c = p.clips[0]; c.dur = 5; expect(velocity(p, c.id, beatsOf(p, m), .8)).toBe(true); expect(c.dur).toBe(5); expect(T.sourceTime(c, 5)).toBeCloseTo(5, 5); expect(T.speedAt(c, 2.25)).toBeGreaterThan(T.speedAt(c, 2.5) * 2) })
})

import { fillTemplate, templateTexts, toTemplate } from '../src/core/template'
import { renderSound, renderTrack, SOUNDS, trackBeats, TRACKS } from '../src/engine/synth'
describe('modelos', () => {
  const base = () => { const p = proj(2, 3, 2), t = newClip('text', { text: 'Oi', dur: 2 }), cap = newClip('text', { text: 'fala', caption: true, dur: 1 }); p.assets.push({ ...asset('m', 60), kind: 'audio' }); T.addLayer(p, t, 0.5); T.addLayer(p, cap, 1); T.addLayer(p, newClip('audio', { assetId: 'm', dur: 7 }), 0); return p }
  it('guarda ritmo, textos e música, e solta as mídias', () => {
    const p = base(), ids = new Set(T.mainClips(p).map(c => c.id)), t = toTemplate(p, 'Meu', ids); expect(t.template!.slots).toBe(3); expect(t.assets.map(a => a.id)).toEqual(['m']); expect(t.clips.some(c => c.caption)).toBe(false); expect(p.clips.some(c => c.slot !== undefined)).toBe(false); expect(templateTexts(t).length).toBe(1)
    const q = fillTemplate(t, [asset('n1', 30), { ...asset('n2', 0), kind: 'image' }], { [templateTexts(t)[0].id]: 'Olá' }); expect(T.mainClips(q).map(c => [c.assetId, c.type, +c.dur.toFixed(3), +c.start.toFixed(3)])).toEqual([['n1', 'video', 2, 0], ['n2', 'image', 3, 2], ['n1', 'video', 2, 5]])
    expect(T.mainClips(q)[2].in).toBeCloseTo(2, 5); expect(q.clips.find(c => c.type === 'text')!.text).toBe('Olá'); expect(q.template).toBeUndefined(); expect(q.id).not.toBe(t.id); expect(T.projectDur(q)).toBeCloseTo(7, 5)
  })
  it('vídeo curto desacelera e depois encurta, sem passar do fim do arquivo', () => {
    const p = base(), t = toTemplate(p, 'x', new Set(T.mainClips(p).map(c => c.id))), q = fillTemplate(t, [asset('c', 1.2)]); const cs = T.mainClips(q); expect(cs[0].dur).toBeCloseTo(2, 5); expect(cs[1].dur).toBeCloseTo(2.4, 5); for (const c of cs) expect(c.in + c.dur * c.speed).toBeLessThanOrEqual(1.2001); expect(cs[2].start).toBeCloseTo(4.4, 5); expect(q.clips.find(c => c.type === 'audio')!.start).toBe(0)
  })
  it('curva de velocidade acompanha o trecho novo', () => { const p = base(), c = T.mainClips(p)[0]; T.setRamp(p, c.id, SHAPES[0].pts); const d = c.dur, q = fillTemplate(toTemplate(p, 'x', new Set(T.mainClips(p).map(x => x.id))), [asset('n', 40)]), k = T.mainClips(q)[0]; expect(k.dur).toBeCloseTo(d, 6); expect(T.sourceTime(k, d) - k.in).toBeCloseTo(k.dur * k.speed, 5) })
  it('só troca o que foi escolhido', () => { const p = base(), one = T.mainClips(p)[1]; const t = toTemplate(p, 'x', new Set([one.id]), false); expect(t.template!.slots).toBe(1); expect(t.clips.some(c => c.type === 'audio')).toBe(false); expect(T.mainClips(fillTemplate(t, [asset('z', 9)])).filter(c => c.assetId === 'z').length).toBe(1) })
})
describe('sons próprios', () => {
  it.each(SOUNDS.map(s => [s.id]))('%s é limpo e audível', id => { const [l, r] = renderSound(id); let pk = 0, q = 0, dc = 0; for (let i = 0; i < l.length; i++) { expect(Number.isFinite(l[i])).toBe(true); pk = Math.max(pk, Math.abs(l[i]), Math.abs(r[i])); q += l[i] ** 2; dc += l[i] } expect(pk).toBeCloseTo(.8, 2); expect(Math.sqrt(q / l.length)).toBeGreaterThan(.01); expect(Math.abs(dc / l.length)).toBeLessThan(.03); expect(Math.abs(l.at(-1)!)).toBeLessThan(.05) })
  it.each(TRACKS.map(t => [t.id, t] as const))('trilha %s tem a batida onde diz', async (id, t) => { const [l, r] = await renderTrack(id), o = new Onsets(); let pk = 0; for (let i = 0; i + 480 <= l.length; i += 480) o.push(l.slice(i, i + 480), r.slice(i, i + 480)); for (const x of l) pk = Math.max(pk, Math.abs(x)); expect(pk).toBeLessThanOrEqual(.83); const b = findBeats(o); expect(b, 'sem batida').toBeTruthy(); const P = 60 / t.bpm, k = b!.bpm / t.bpm; expect([.5, 1, 2].some(x => Math.abs(k - x) < .01), 'achou ' + b!.bpm).toBe(true); const e = b!.times.map(x => { const y = x / (P / 2); return Math.abs(y - Math.round(y)) * P / 2 }); expect(e.sort((a, z) => a - z)[e.length >> 1]).toBeLessThan(.015); expect(trackBeats(t).times.length).toBe(t.bars * 4) }, 30000)
})
import { EFFECTS, FX_GROUPS, HOT_FX, HOT_TR, TRANS_GROUPS, TRANSITIONS } from '../src/engine/looks'
import { onBeat } from '../src/engine/compositor'
import { fxDef } from '../src/engine/fx'
describe('biblioteca de efeitos e transições', () => {
  it.each([['efeitos', EFFECTS, FX_GROUPS, HOT_FX], ['transições', TRANSITIONS, TRANS_GROUPS, HOT_TR]] as const)('%s: sem repetição, todos com categoria', (_, all, groups, hot) => {
    const g = groups.map(x => x[0] as string); expect(new Set(all.map(x => x.id)).size).toBe(all.length); expect(new Set(all.map(x => x.name)).size).toBe(all.length)
    expect(all.filter(x => !g.includes(x.group)).map(x => x.id)).toEqual([]); expect(g.filter(k => !all.some(x => x.group === k))).toEqual([]); expect(hot.filter(h => !all.some(x => x.id === h))).toEqual([]); expect(new Set(hot).size).toBe(hot.length)
  })
  it('todo efeito e transição da 1.5 continua existindo', () => {
    for (const id of ['mosaic', 'blur', 'zoomblur', 'glitch', 'rgb', 'shake', 'pulse', 'vhs', 'grain', 'wave', 'mirror', 'flash', 'leak', 'vignette', 'edges', 'poster', 'negative']) expect(EFFECTS.some(e => e.id === id), id).toBe(true)
    for (const id of ['fade', 'black', 'white', 'slideL', 'slideR', 'slideU', 'slideD', 'wipe', 'clock', 'circle', 'zoom', 'spin', 'blur', 'pixel', 'glitch', 'blinds', 'flash', 'whip', 'shake', 'diag', 'doors', 'diamond', 'heart', 'ripple', 'leak', 'burn']) expect(TRANSITIONS.some(e => e.id === id), id).toBe(true)
  })
  it('na batida, efeito com ciclo próprio começa junto com ela e não repete', () => {
    const e = { id: 'soco', amount: 1, speed: 1, region: false, w: 1, h: 1, feather: 0, round: false, beats: [1, 2] }, f = fxDef('soco')!
    expect(onBeat(e, 1, f)[1]).toBeCloseTo(0); expect(onBeat(e, 1.2, f)[1] * f.cyc!).toBeCloseTo(.5); expect(onBeat(e, 1.9, f)[0]).toBe(0)
  })
  it('nada pisca mais de 3 vezes por segundo na velocidade normal', () => { expect(EFFECTS.filter(e => e.flash).map(e => fxDef(e.id)?.cyc ?? 3).every(c => c <= 3)).toBe(true) })
})

import { branch, EFFECT, TRANS } from '../src/engine/shaders'
describe('programas antigos separados', () => {
  it.each([['efeitos', EFFECT, 17], ['transições', TRANS, 26]] as const)('%s: cada tipo sai com um ramo só e chaves fechadas', (_, src, n) => {
    const all = new Set<string>(); for (let i = 0; i < n; i++) { const s = branch(src, i); all.add(s.replace(/const int ty=\d+;/, '')); expect(s).toContain(`const int ty=${i};`); expect(s).not.toContain('uniform int ty'); expect(s).not.toMatch(/if\(ty==/); expect(s.split('{').length, `chaves ${i}`).toBe(s.split('}').length); expect(s.split('(').length).toBe(s.split(')').length) }
    // Preto e Branco dividem o mesmo ramo
    expect(all.size).toBe(n === 26 ? 25 : 17)
  })
})
describe('o que está por cima acompanha o vídeo', () => {
  // três clipes de 10 s; cada legenda fica presa a um segundo do arquivo original
  const mk = () => { const p = newProject('x'); for (const k of ['a', 'b', 'c']) { p.assets.push(asset(k, 20)); T.insertMain(p, [newClip('video', { id: k, assetId: k, dur: 10 })], 1e9) } for (const [id, t] of [['A0', 0], ['A5', 5], ['A8', 8], ['B2', 12], ['B5', 15], ['C5', 25]] as const) T.addLayer(p, newClip('text', { id, caption: true, text: id, dur: 1, style: style0() }), t); return p }
  const said = (p: Project, id: string) => { const l = id[0].toLowerCase(), s = +id[1], c = p.clips.find(c => c.type === 'video' && c.assetId === l && s >= c.in - 1e-6 && s < c.in + c.dur * c.speed - 1e-6); return c ? c.start + T.outAt(c, s) : null }
  const check = (p: Project) => { for (const id of ['A0', 'A5', 'A8', 'B2', 'B5', 'C5']) { const c = T.getClip(p, id), w = said(p, id); if (w === null) expect(c, id).toBeUndefined(); else expect(c?.start, id).toBeCloseTo(w, 4) } expect(p.tracks.length).toBe(2) }
  const ops: [string, (p: Project) => void][] = [
    ['aparar o começo', p => T.trimClip(p, 'a', 'l', 3)], ['aparar o começo do segundo', p => T.trimClip(p, 'b', 'l', 11)], ['aparar o fim', p => T.trimClip(p, 'a', 'r', 6)],
    ['acelerar', p => T.setSpeed(p, 'a', 2)], ['câmera lenta', p => T.setSpeed(p, 'b', .5)], ['curva de velocidade', p => T.setRamp(p, 'a', [[0, 1], [.5, 4], [1, 1]])], ['voltar da curva', p => { T.setRamp(p, 'a', [[0, 1], [.5, 4], [1, 1]]); T.setRamp(p, 'a', null) }],
    ['congelar', p => { T.insertFreeze(p, 'a', 6.5, 'img', 2) }], ['excluir', p => T.deleteClips(p, ['b'])], ['excluir o primeiro', p => T.deleteClips(p, ['a'])], ['excluir dois', p => T.deleteClips(p, ['a', 'b'])],
    ['inserir antes de tudo', p => T.insertMain(p, [newClip('image', { dur: 5 })], 0)], ['mover para o início', p => T.moveClip(p, 'c', 0, p.tracks[0].id)], ['dividir e excluir', p => { const r = T.splitClip(p, 'a', 6.5)!; T.deleteClips(p, [r]) }], ['tudo junto', p => { T.setSpeed(p, 'a', 1.5); T.trimClip(p, 'b', 'l', T.getClip(p, 'b')!.start + 1); T.moveClip(p, 'c', 0, p.tracks[0].id); T.setSpeed(p, 'b', 3) }],
  ]
  for (const [n, f] of ops) it(n, () => { const p = mk(); f(p); check(p) })
  it('a legenda sobre um corte guarda só a parte que ficou, com as palavras no tempo', () => {
    const p = mk(), c = newClip('text', { id: 'X', caption: true, text: 'um dois', dur: 2, style: style0(), words: [{ w: 'um', t0: 0, t1: 1 }, { w: 'dois', t0: 1, t1: 2 }] }); T.addLayer(p, c, 9); T.deleteClips(p, ['a']); expect([c.start, c.dur, c.words![1].t0]).toEqual([0, 1, 0])
    const q = mk(), d = newClip('text', { caption: true, text: 'um dois', dur: 2, style: style0(), words: [{ w: 'um', t0: 0, t1: 1 }, { w: 'dois', t0: 1, t1: 2 }] }); T.addLayer(q, d, 3); T.setSpeed(q, 'a', 2); expect([d.start, d.dur, d.words![1].t0]).toEqual([1.5, 1, .5])
  })
  it('trilha sonora e o que cobre o vídeo todo continuam no zero', () => {
    const p = mk(), m = newClip('audio', { assetId: 'm', dur: 40 }), f = newClip('image', { assetId: 'f', dur: 30 }), t = newClip('text', { dur: 3, text: 'Título', style: style0() }); T.addLayer(p, m, 0); T.addLayer(p, f, 0); T.addLayer(p, t, 0); T.insertMain(p, [newClip('image', { dur: 5 })], 0); expect([m.start, f.start, t.start]).toEqual([0, 0, 5])
  })
  it('camadas comuns não somem com o clipe, nem as legendas de trilha bloqueada', () => { const p = mk(), t = newClip('text', { dur: 1, text: 'x', style: style0() }); T.addLayer(p, t, 17); p.tracks.find(x => x.id === T.getClip(p, 'B2')!.trackId)!.locked = true; T.deleteClips(p, ['b']); expect(p.clips).toContain(t); expect(T.getClip(p, 'B2')).toBeDefined() })
  it('imagem aparada no começo', () => { const p = newProject('x'), g = newClip('image', { id: 'i', dur: 6 }), t = newClip('text', { dur: 1, text: 'x', style: style0() }); T.insertMain(p, [g], 0); T.addLayer(p, t, 4); T.trimClip(p, 'i', 'l', 2); expect(t.start).toBe(2); T.trimClip(p, 'i', 'r', 3); expect(t.start).toBe(2) })
  it('com o acompanhamento desligado nada se move', () => { const p = mk(); p.anchor = false; T.deleteClips(p, ['a']); expect(T.getClip(p, 'B2')!.start).toBe(12) })
  it('marcadores', () => {
    const M = (p: Project, ...l: [number, string][]) => { p.markers = l.map(([t, label], i) => ({ id: `m${i}`, t, label, color: '#fff' })) }, ts = (p: Project) => p.markers!.map(m => +m.t.toFixed(3))
    let p = mk(); M(p, [5, ''], [6, 'Capítulo'], [12, ''], [40, '']); T.deleteClips(p, ['a']); expect(ts(p)).toEqual([0, 2, 40]); expect(p.markers![0].label).toBe('Capítulo')
    p = mk(); M(p, [5, ''], [12, '']); T.setSpeed(p, 'a', 2); expect(ts(p)).toEqual([2.5, 7]); p = mk(); M(p, [1, ''], [2, ''], [5, '']); T.trimClip(p, 'a', 'l', 3); expect(ts(p)).toEqual([0, 2])
  })
  it('é rápido com 300 clipes e 3000 legendas', () => {
    const p = newProject('x'); p.assets.push(asset('a', 1e5)); for (let i = 0; i < 300; i++) p.clips.push(newClip('video', { id: 'v' + i, assetId: 'a', trackId: p.tracks[0].id, start: i * 10, dur: 10 })); p.tracks.push({ id: 'tx', kind: 'text', name: 'L', muted: false, hidden: false, locked: false }); for (let i = 0; i < 3000; i++) p.clips.push(newClip('text', { caption: true, trackId: 'tx', start: i, dur: .9, style: style0(), text: 'x' }))
    const t = performance.now(); T.trimClip(p, 'v0', 'r', 8); expect(performance.now() - t).toBeLessThan(120); expect([p.tracks.length, p.clips.length]).toEqual([2, 3298])
  })
})
describe('proteções da edição', () => {
  it('juntar recusa quando o segundo tem ajustes próprios', () => {
    const p = proj(6), a = p.clips[0], b = T.getClip(p, T.splitClip(p, a.id, 3)!)!; expect(T.joinLoss(a, b)).toEqual([]); b.filter.id = 'noir'; b.volume = .5; expect(T.joinLoss(a, b)).toEqual(['volume', 'filtro']); expect(T.joinNext(p, a.id)).toBe(false); expect(p.clips.length).toBe(2)
    b.filter.id = a.filter.id; b.volume = 1; expect(T.joinNext(p, a.id)).toBe(true)
  })
  it('juntar mantém o que está por cima', () => { const p = proj(6), t = newClip('text', { caption: true, dur: 1, text: 'x', style: style0() }); T.addLayer(p, t, 4); T.splitClip(p, p.clips[0].id, 3); T.joinNext(p, T.mainClips(p)[0].id); expect([t.start, p.clips.length]).toEqual([4, 2]) })
  it('keyframes sobrevivem ao ir para a trilha principal', () => { const p = proj(3), l = vid({ dur: 2 }); l.keys = [{ ...l.tf, t: 0, ease: 'linear' }, { ...l.tf, scale: 2, t: 2, ease: 'linear' }]; T.addLayer(p, l, 1); T.moveClip(p, l.id, 5, p.tracks[0].id); expect(T.isMain(p, l)).toBe(true); expect(T.transformAt(l, 1).scale).toBeCloseTo((l.tf.scale + 2) / 2) })
})
describe('precisão de quadro', () => {
  it('corta e apara de um em um quadro', () => { const p = proj(4), c = p.clips[0], r = T.splitClip(p, c.id, 1)!; expect(T.splitClip(p, r, 1 + 1 / 30)).not.toBeNull(); expect(T.mainClips(p)[1].dur).toBeCloseTo(1 / 30); T.trimClip(p, c.id, 'r', 0); expect(c.dur).toBeCloseTo(1 / 30); expect(T.splitClip(p, c.id, .01)).toBeNull() })
  it('velocidade, curva, transição e importação caem em quadros inteiros', () => {
    const p = proj(7, 6, 5), whole = () => T.mainClips(p).every(c => Math.abs(T.end(c) * 30 - Math.round(T.end(c) * 30)) < 1e-6), [a, b, c] = T.mainClips(p); T.setSpeed(p, a.id, 1.37); expect(whole()).toBe(true); T.setRamp(p, b.id, [[0, 1], [.4, 3.3], [1, .7]]); expect(whole()).toBe(true); expect(T.sourceTime(b, T.end(b))).toBeCloseTo(6, 1)
    c.trans = { type: 'fade', dur: .333 }; T.relayout(p); expect(whole()).toBe(true); const q = newProject('x'); q.assets.push(asset('a', 6.0227)); T.insertMain(q, [vid({ dur: 6.0227 }), vid({ dur: 6.0227 })], 0); expect(T.mainClips(q)[1].start * 30).toBeCloseTo(180, 6)
  })
  it('efeito dividido continua de onde parou, e juntar desfaz', () => {
    const p = proj(8), e = newClip('effect', { dur: 4, effect: { id: 'aproxima', amount: 1, speed: 1, region: false, w: 1, h: 1, feather: 0, round: false } }); T.addLayer(p, e, 1); const r = T.getClip(p, T.splitClip(p, e.id, 2)!)!; expect([e.phase, e.total, r.phase, r.total]).toEqual([0, 4, 1, 4]); const s = T.getClip(p, T.splitClip(p, r.id, 4)!)!; expect(s.phase).toBe(3); T.joinNext(p, r.id); T.joinNext(p, e.id); expect([e.dur, e.total, e.phase]).toEqual([4, undefined, undefined])
  })
})
describe('som ligado ao vídeo', () => {
  // aplica uma edição como o editor faz: compara o antes e o depois
  const mk = () => { const p = newProject('x'); p.assets.push(asset('a', 20), asset('b', 20)); for (const k of ['a', 'b']) T.insertMain(p, [newClip('video', { id: k, assetId: k, dur: 10 })], 1e9); T.extractAudio(p, 'b'); return p }, run = (p: Project, f: (p: Project) => void) => { const old = structuredClone(p); f(p); return T.syncLinks(p, old) }
  const together = (p: Project) => { const vs = p.clips.filter(c => c.type === 'video' && c.link); for (const v of vs) { const a = T.partner(p, v)!; expect(a).toBeDefined(); for (const k of ['start', 'dur', 'in', 'speed'] as const) expect(a[k], k).toBeCloseTo(v[k], 5) } return vs.length }
  const ops: [string, (p: Project) => void, number][] = [['aparar começo', p => T.trimClip(p, 'b', 'l', 13), 1], ['aparar fim', p => T.trimClip(p, 'b', 'r', 15), 1], ['aparar o anterior', p => T.trimClip(p, 'a', 'l', 2), 1], ['velocidade', p => T.setSpeed(p, 'b', 2), 1], ['curva', p => T.setRamp(p, 'b', [[0, 1], [.5, 3], [1, 1]]), 1], ['dividir', p => { T.splitClip(p, 'b', 14) }, 2], ['mover', p => T.moveClip(p, 'b', 0, p.tracks[0].id), 1], ['congelar', p => { T.insertFreeze(p, 'b', 14, 'img', 2) }, 2], ['duplicar', p => { T.duplicateClip(p, 'b') }, 2], ['cortar trechos', p => { T.cutRanges(p, 'b', [[2, 3], [6, 7]]) }, 3], ['transição', p => { const b = T.mainPositions(p); T.getClip(p, 'b')!.trans = { type: 'fade', dur: 1 }; T.relayout(p, b) }, 1], ['virar camada', p => { p.tracks.push({ id: 'L', kind: 'layer', name: '', muted: false, hidden: false, locked: false }); T.moveClip(p, 'b', 3, 'L') }, 1]]
  for (const [n, f, k] of ops) it(n, () => { const p = mk(); expect(run(p, f)).toBe(0); expect(together(p)).toBe(k) })
  it('excluir leva o som junto', () => { const p = mk(); run(p, p => T.deleteClips(p, ['b'])); expect(p.clips.map(c => c.id)).toEqual(['a']) })
  it('corte em L continua no lugar certo', () => { const p = mk(), a = T.partner(p, T.getClip(p, 'b')!)!; expect(run(p, p => T.trimClip(p, a.id, 'l', 12))).toBe(0); run(p, p => T.trimClip(p, 'a', 'r', 6)); expect([a.start, a.in]).toEqual([8, 2]) })
  it('mover só o som desfaz a ligação', () => { const p = mk(), a = T.partner(p, T.getClip(p, 'b')!)!; expect(run(p, p => T.moveClip(p, a.id, 15, a.trackId))).toBe(1); expect(p.clips.some(c => c.link)).toBe(false) })
})

it('reconhecedores em paralelo só onde ajudam', () => { const B = 'whisper-base'; expect([crew(B, 9, true, 8, 8), crew(B, 9, false, 8, 8), crew(B, 9, false, 8, 4), crew(B, 9, false, 8, 2), crew(B, 1, false, 8, 8), crew('whisper-small', 9, false, 8, 8)]).toEqual([1, 3, 2, 1, 1, 1]) })
describe('ajustes animados e copiar ajustes', () => {
  const key = (t: number, v: number, ease: 'linear' | 'inout' = 'linear') => ({ t, v, ease })
  it('valor no tempo, curva livre e clipe calculado', () => {
    expect(T.valueAt([key(1, 0), key(3, 1)], 2)).toBeCloseTo(.5); expect([T.ease(0, [.3, 0, .3, 1.45]), T.ease(1, [.3, 0, .3, 1.45])]).toEqual([0, 1]); expect(T.ease(.7, [.3, 0, .3, 1.45])).toBeGreaterThan(1); expect(T.ease(.5, [.33, .33, .67, .67])).toBeCloseTo(.5, 2)
    const c = vid({ dur: 4 }); T.setAuto(c, 'adj.brightness', 0, 0); T.setAuto(c, 'adj.brightness', 4, 1); const l = T.live(c, 4); expect([l.adj.brightness, c.adj.brightness]).toEqual([1, 0]); expect(T.live(vid(), 1).auto).toBeUndefined()
    T.setParam(c, 'adj.brightness', .3, 4); expect(c.auto!['adj.brightness'].length).toBe(2); T.dropAuto(c, 'adj.brightness', 0); T.dropAuto(c, 'adj.brightness', 4); expect([c.auto, c.adj.brightness]).toEqual([undefined, .3])
  })
  it('acompanha dividir, aparar, velocidade e juntar', () => {
    const p = proj(8), c = p.clips[0]; c.auto = { 'filter.amount': [key(0, 0), key(8, 1)] }; const v = (t: number) => { const x = T.mainClips(p).filter(x => t >= x.start - 1e-6).at(-1)!; return T.valueAt(x.auto!['filter.amount'], t - x.start) }
    T.splitClip(p, c.id, 2); expect([v(1), v(5)].map(x => +x.toFixed(4))).toEqual([.125, .625]); expect(T.joinLoss(T.mainClips(p)[0], T.mainClips(p)[1])).toEqual([]); T.joinNext(p, c.id); expect(v(5)).toBeCloseTo(.625); T.trimClip(p, c.id, 'l', 2); expect(v(3)).toBeCloseTo(.625); T.setSpeed(p, c.id, 2); expect(v(1.5)).toBeCloseTo(.625)
  })
  it('SRT de um trecho começa do zero', () => { const c = newClip('text', { caption: true, start: 5, dur: 2, text: 'Oi' }); expect(toSrt([c], [6, 9])).toContain('00:00:00,000 --> 00:00:01,000'); expect(toSrt([c], [8, 9])).toBe('') })
})

describe('relógio', () => { it('não mostra centésimos impossíveis', async () => { const { time } = await import('../src/core/clock'); expect([time(4.99999999, 30), time(5, 30), time(4.29, 30), time(3725.5), time(59.999999999, 30)]).toEqual(['00:05.00', '00:05.00', '00:04.29', '1:02:05', '01:00.00']) }) })
