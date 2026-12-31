/**
 * Proteção contra codificadores e decodificadores que param de responder. Em alguns celulares o "esvaziar" final da peça
 * de vídeo do aparelho nunca termina, e a exportação ficaria parada em 100% para sempre.
 */
export class Stall extends Error { constructor(public where: string) { super(`O codificador deste aparelho parou de responder (${where}). Tente de novo ou escolha outra resolução.`) } }
/**
 * Espera a tarefa, mas desiste se ela passar de `seconds` sem terminar ou se a pessoa cancelar.
 * Conta batidas em vez de horas: com o aplicativo congelado pelo sistema, o tempo parado não conta como travamento.
 */
export function within<T>(job: Promise<T>, seconds: number, where: string, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((res, rej) => {
    let n = 0
    const stop = () => { clearInterval(id); signal?.removeEventListener('abort', cancel) }
    const cancel = () => { stop(); rej(signal!.reason) }
    const id = setInterval(() => { if (++n >= seconds) { stop(); rej(new Stall(where)) } }, 1000)
    job.then(v => { stop(); res(v) }, e => { stop(); rej(e) })
    if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel)
  })
}
/** O que já saiu de um codificador, para saber se o fim dele pode ser dispensado. */
export interface Tap { count: number; end: number; complete(): boolean }
type Flusher = { prototype: { flush(): Promise<void> } }
/**
 * Enquanto a exportação durar, `flush()` termina quando a peça confirma ou quando tudo o que se esperava já saiu e nada mais
 * chega. Sem confirmação e sem o material completo, acusa o travamento.
 */
export function guardFlush(kind: Flusher | undefined, tap: () => Tap | undefined, seconds = 12) {
  if (!kind) return () => {}
  const real = kind.prototype.flush
  kind.prototype.flush = function (this: { flush(): Promise<void> }) {
    const done = real.call(this); done.catch(() => {})
    return new Promise<void>((res, rej) => {
      let quiet = 0, seen = -1
      const id = setInterval(() => {
        const t = tap(), n = t?.count ?? 0
        if (n !== seen) { seen = n; quiet = 0; return }
        quiet++
        if (t?.complete() && quiet >= 4) { clearInterval(id); res() } else if (quiet >= seconds * 2) { clearInterval(id); rej(new Stall('ao finalizar')) }
      }, 500)
      done.then(() => { clearInterval(id); res() }, e => { clearInterval(id); rej(e) })
    })
  }
  return () => { kind.prototype.flush = real }
}
