/** Reconhecimento de fala Whisper executado no próprio aparelho (ONNX Runtime). */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
env.allowLocalModels = true
env.localModelPath = new URL('/models/', self.location.origin).href
env.allowRemoteModels = true
env.useBrowserCache = typeof caches !== 'undefined'
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = new URL('/ort/', self.location.origin).href
wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(6, Math.floor(navigator.hardwareConcurrency / 2))) : 1
wasm.proxy = false
let pipe: AutomaticSpeechRecognitionPipeline | null = null, loaded = ''
self.onmessage = async (e: MessageEvent<{ id: number; type: 'load' | 'run'; model: string; audio?: Float32Array; language?: string }>) => {
  const { id, type, model } = e.data
  try {
    if (loaded !== model) {
      // só o modelo Rápido vem no aplicativo; procurar o outro ali devolve uma página comum em vez de "não existe"
      env.allowLocalModels = !model.includes('small')
      await pipe?.dispose(); pipe = null
      const files = new Map<string, { l: number; t: number }>()
      const load = () => pipeline('automatic-speech-recognition', model, {
        // o modelo baixado sob demanda fica preso à versão conferida: uma troca na origem não chega ao aplicativo
        ...(model.includes('small') ? { revision: '65caa70f294b46e1c33ff820aae6b16d048ab818' } : {}),
        device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
        progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status !== 'progress' || !p.file || !p.total) return
          files.set(p.file, { l: p.loaded ?? 0, t: p.total }); let l = 0, t = 0; files.forEach(f => { l += f.l; t += f.t })
          self.postMessage({ id, progress: l / t, bytes: t })
        },
      }) as Promise<AutomaticSpeechRecognitionPipeline>
      // cache do navegador corrompido (queda de energia, disco cheio) não pode impedir o modelo que já vem no aplicativo
      try { pipe = await load() } catch (e) { if (!env.useBrowserCache) throw e; env.useBrowserCache = false; pipe = await load() }
      loaded = model
    }
    if (type === 'load') { self.postMessage({ id, ok: true }); return }
    const r = await pipe!(e.data.audio!, { language: e.data.language, task: 'transcribe', return_timestamps: 'word', num_beams: 1, max_new_tokens: 430 } as never)
    const o = (Array.isArray(r) ? r[0] : r) as { text: string; chunks?: unknown }
    self.postMessage({ id, ok: true, text: o.text, chunks: o.chunks ?? [] })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
