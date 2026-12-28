/** Recorte de fundo no próprio aparelho: MODNet para pessoas, U²-Net (versão leve) para objetos. */
import * as ort from 'onnxruntime-web/webgpu'
ort.env.wasm.wasmPaths = new URL('/ort/', self.location.origin).href; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'
export type Kind = 'pessoa' | 'objeto'
const FILE: Record<Kind, string> = { pessoa: 'modnet.onnx', objeto: 'u2netp.onnx' }, bytes = new Map<Kind, Uint8Array>(), ses = new Map<Kind, ort.InferenceSession>()
const model = async (k: Kind) => { let b = bytes.get(k); if (!b) { const r = await fetch(`/models/matte/${FILE[k]}`); if (!r.ok) throw new Error('O modelo de recorte não foi encontrado. Reinstale o aplicativo.'); b = new Uint8Array(await r.arrayBuffer()); bytes.set(k, b) } return b }
async function run(s: ort.InferenceSession, k: Kind, px: Uint8ClampedArray, w: number, h: number) {
  const n = w * h, x = new Float32Array(n * 3), [m, d] = k === 'pessoa' ? [[127.5, 127.5, 127.5], [127.5, 127.5, 127.5]] : [[123.7, 116.3, 103.5], [58.4, 57.1, 57.4]]
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (px[i * 4 + c] - m[c]) / d[c]
  const input = new ort.Tensor('float32', x, [1, 3, h, w]), r = await s.run({ [s.inputNames[0]]: input }, [s.outputNames[0]]), t = r[s.outputNames[0]], y = await t.getData() as Float32Array, o = new Uint8Array(n)
  let lo = 0, hi = 1; if (k === 'objeto') { lo = 1; hi = 0; for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v } if (hi < 0.35) hi = 1 }
  for (let i = 0; i < n; i++) o[i] = Math.max(0, Math.min(255, Math.round((y[i] - lo) / (hi - lo) * 255)))
  t.dispose(); input.dispose(); return o
}
/** A placa de vídeo só é usada se der o mesmo resultado que o processador e for mais rápida neste aparelho. */
async function choose(k: Kind, px: Uint8ClampedArray, w: number, h: number) {
  const cpu = await ort.InferenceSession.create(await model(k), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), t0 = performance.now(), ref = await run(cpu, k, px, w, h), tc = performance.now() - t0
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string>; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu, ad = await gpu?.requestAdapter()
    if (ad && !ad.info?.isFallbackAdapter && ad.features.has('shader-f16')) {
      const g = await ort.InferenceSession.create(await model(k), { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }); await run(g, k, px, w, h)
      const t1 = performance.now(), out = await run(g, k, px, w, h), tg = performance.now() - t1; let d = 0; for (let i = 0; i < out.length; i++) d += Math.abs(out[i] - ref[i])
      if (d / out.length < 4 && tg < tc * 0.7) { await cpu.release(); ses.set(k, g); return { gpu: true, ms: tg } }
      await g.release()
    }
  } catch (e) { console.warn('placa de vídeo não usada', e) }
  ses.set(k, cpu); return { gpu: false, ms: tc }
}
self.onmessage = async (e: MessageEvent<{ id: number; type: 'choose' | 'run'; kind: Kind; w: number; h: number; px: ArrayBuffer }>) => {
  const { id, type, kind, w, h } = e.data, px = new Uint8ClampedArray(e.data.px)
  try {
    if (type === 'choose') { self.postMessage({ id, ...(await choose(kind, px, w, h)) }); return }
    let s = ses.get(kind); if (!s) ses.set(kind, (s = await ort.InferenceSession.create(await model(kind), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })))
    const m = await run(s, kind, px, w, h); self.postMessage({ id, m }, { transfer: [m.buffer] as Transferable[] })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
