// Copia o motor ONNX (IA local) para dentro do aplicativo.
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
const from = 'node_modules/onnxruntime-web/dist', to = 'public/ort'
mkdirSync(to, { recursive: true })
for (const f of readdirSync(from)) if (/^ort-wasm-simd-threaded(\.asyncify)?\.(mjs|wasm)$/.test(f)) cpSync(`${from}/${f}`, `${to}/${f}`)
