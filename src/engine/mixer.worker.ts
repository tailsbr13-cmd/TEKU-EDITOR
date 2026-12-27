/** A mistura da prévia roda fora da tela principal: o som não falha quando a interface está ocupada. */
import type { Project } from '../core/types'
import { Mixer } from './audio'
const m = new Mixer(); let p: Project | null = null, q: Promise<unknown> = Promise.resolve()
m.onError = (c, e) => self.postMessage({ warn: `${c.name}: ${(e as Error)?.message ?? e}` })
self.onmessage = (e: MessageEvent<{ id: number; project?: Project; from: number; n: number; reset?: boolean }>) => {
  const d = e.data
  q = q.then(async () => {
    if (d.reset) { m.reset(); return }
    if (d.project) p = d.project
    const [l, r] = await m.render(p!, d.from, d.n)
    self.postMessage({ id: d.id, l, r }, { transfer: [l.buffer, r.buffer] as Transferable[] })
  }).catch(err => self.postMessage({ id: d.id, warn: String(err), l: new Float32Array(d.n), r: new Float32Array(d.n) }))
}
