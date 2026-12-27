import type { Project, Word } from '../core/types'
import { Mixer } from '../engine/audio'
import { Resampler, SR, type Stereo } from '../engine/dsp'
import { isTimed, projectDur } from '../core/timeline'
import { NoiseEngine } from './denoise'
import { cleanWords, fullWindows, speechWindows } from './segment'

export const LANGS = [['portuguese', 'Português (Brasil)'], ['english', 'Inglês'], ['spanish', 'Espanhol'], ['french', 'Francês'], ['italian', 'Italiano'], ['german', 'Alemão'], ['japanese', 'Japonês'], ['korean', 'Coreano'], ['chinese', 'Chinês'], ['russian', 'Russo'], ['arabic', 'Árabe'], ['hindi', 'Hindi']] as const
/** idiomas escritos sem espaço entre palavras */
export const NO_SPACE = new Set<string>(['japanese', 'chinese'])
export const MODELS = [
  { id: 'onnx-community/whisper-base_timestamped', name: 'Rápido', note: 'Já vem no aplicativo. Funciona sem internet.' },
  { id: 'onnx-community/whisper-small_timestamped', name: 'Preciso', note: 'Baixa cerca de 250 MB uma única vez. Acerta mais, demora mais.' },
] as const

type Reply = { ok?: boolean; error?: string; progress?: number; bytes?: number; text?: string; chunks?: { text: string; timestamp: [number, number | null] }[] }
class Whisper {
  private w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' }); private n = 0
  call(m: { type: 'load' | 'run'; model: string; audio?: Float32Array; language?: string }, signal: AbortSignal, onP?: (k: number, bytes: number) => void) {
    const id = ++this.n
    return new Promise<Reply>((res, rej) => {
      const stop = () => { this.close(); rej(new DOMException('Cancelado', 'AbortError')) }
      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      const h = (e: MessageEvent<Reply & { id: number }>) => {
        if (e.data.id !== id) return
        if (e.data.progress !== undefined) return onP?.(e.data.progress, e.data.bytes ?? 0)
        this.w.removeEventListener('message', h); signal.removeEventListener('abort', stop)
        if (e.data.error) rej(new Error(e.data.error)); else res(e.data)
      }
      this.w.addEventListener('message', h)
      this.w.onerror = ev => rej(new Error(ev.message || 'O reconhecedor de fala parou de responder.'))
      this.w.postMessage({ id, ...m }, m.audio ? [m.audio.buffer as ArrayBuffer] : [])
    })
  }
  close() { this.w.terminate(); if (shared === this) shared = null }
}
let shared: Whisper | null = null
export function releaseWhisper() { shared?.close() }

/**
 * Transcreve o som ouvido na linha do tempo. Trechos já prontos ficam em `resume`,
 * então "tentar novamente" continua de onde parou.
 */
export interface Resume { key: string; done: Map<number, Word[]> }
export async function transcribe(p: Project, clipId: string | null, model: string, language: string, on: (step: string, k: number) => void, signal: AbortSignal, resume: Resume): Promise<Word[]> {
  const c = clipId ? p.clips.find(x => x.id === clipId) : undefined
  // ignora volume, fades e mudo: o que importa é a fala
  const q: Project = c ? { ...p, tracks: p.tracks.map(t => ({ ...t, muted: false })), clips: [{ ...c, muted: false, volume: 1, volKeys: [], fadeIn: 0, fadeOut: 0, trans: undefined }] } : p
  const from = c ? c.start : 0, to = c ? c.start + c.dur : projectDur(p), dur = to - from
  if (!q.clips.some(isTimed)) throw new Error('Não há áudio para transcrever.')
  const key = JSON.stringify([clipId, model, language, q.clips.filter(isTimed)])
  if (resume.key !== key) { resume.key = key; resume.done.clear() }

  const mixer = new Mixer(), eng = new NoiseEngine(), pcm = new Float32Array(Math.ceil(dur * 16000) + 16), vad: number[] = []
  let peak = 0
  try {
    let pos = Math.round(from * SR), w = 0
    const mono: { read(n: number): Promise<Stereo> } = { async read(n) {
      const [l, r] = await mixer.render(q, pos, n); pos += n
      for (let i = 0; i < n; i++) { l[i] = (l[i] + r[i]) / 2; const a = Math.abs(l[i]); if (a > peak) peak = a }
      return [l, l]
    } }
    let held: Float32Array = new Float32Array(0)
    const tee = { async read(n: number) { const s = await mono.read(n); const j = new Float32Array(held.length + n); j.set(held); j.set(s[0], held.length); held = j; return s } }
    const rs = new Resampler(tee, 3)
    while (w < pcm.length) {
      signal.throwIfAborted()
      const n = Math.min(16000, pcm.length - w); pcm.set((await rs.read(n))[0], w); w += n
      const m = Math.floor(held.length / 480) * 480
      if (m) { const r = await eng.run([held.slice(0, m)]); vad.push(...r.vad); held = held.slice(m) }
      on('Ouvindo o áudio', w / pcm.length)
    }
  } finally { mixer.reset(); eng.close() }
  if (peak < 0.003) throw new Error('O trecho está em silêncio. Confira o volume ou escolha outro clipe.')
  // nivela gravações baixas
  const g = Math.min(8, 0.9 / peak); if (g > 1.05) for (let i = 0; i < pcm.length; i++) pcm[i] *= g
  const speech = vad.filter(v => v > 0.5).length / Math.max(1, vad.length)
  const spans = speech > 0.02 ? speechWindows(vad, dur) : fullWindows(dur)
  if (!spans.length) return []

  shared ??= new Whisper(); const wh = shared
  on('Preparando o modelo', 0)
  try { await wh.call({ type: 'load', model }, signal, (k, b) => on(b > 0 ? `Carregando o modelo (${Math.round(b / 1e6)} MB)` : 'Carregando o modelo', k)) }
  catch (e) { wh.close(); if ((e as Error).name === 'AbortError') throw e; throw new Error(model.includes('small') ? 'Não foi possível baixar o modelo. Verifique a internet e tente novamente.' : `Não foi possível carregar o modelo de fala: ${(e as Error).message}`) }
  for (let i = 0; i < spans.length; i++) {
    on(`Transcrevendo trecho ${i + 1} de ${spans.length}`, i / spans.length)
    if (resume.done.has(i)) continue
    const s = spans[i], audio = pcm.slice(Math.floor(s.a * 16000), Math.ceil(s.b * 16000))
    const r = await wh.call({ type: 'run', model, audio, language }, signal)
    resume.done.set(i, cleanWords(r.chunks ?? [], s, !NO_SPACE.has(language)))
  }
  on('Montando as legendas', 1)
  return spans.flatMap((_, i) => resume.done.get(i) ?? []).map(w => ({ ...w, t0: w.t0 + from, t1: w.t1 + from }))
}
