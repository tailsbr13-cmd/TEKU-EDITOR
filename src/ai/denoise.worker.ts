/** Rede neural RNNoise (local): separa voz de ruído e informa a probabilidade de fala a cada 10 ms. */
import { Rnnoise } from '@shiguredo/rnnoise-wasm'
type State = ReturnType<Rnnoise['createDenoiseState']>
let ready: Promise<Rnnoise> | null = null, states: State[] = []
self.onmessage = async (e: MessageEvent<{ id: number; ch: Float32Array[]; reset: boolean }>) => {
  const { id, ch, reset } = e.data
  try {
    const rn = await (ready ??= Rnnoise.load())
    if (reset) { states.forEach(s => s.destroy()); states = [] }
    const F = rn.frameSize, n = ch[0].length / F, vad = new Float32Array(n), f = new Float32Array(F)
    ch.forEach((x, c) => {
      const st = (states[c] ??= rn.createDenoiseState())
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < F; j++) f[j] = x[i * F + j] * 32768
        const p = st.processFrame(f)
        vad[i] = Math.max(vad[i], p)
        for (let j = 0; j < F; j++) x[i * F + j] = f[j] / 32768
      }
    })
    self.postMessage({ id, ch, vad }, { transfer: [...ch.map(x => x.buffer), vad.buffer] as Transferable[] })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
