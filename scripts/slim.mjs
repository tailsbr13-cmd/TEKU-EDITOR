// O empacotador duplica o motor ONNX; o aplicativo usa a cópia de /ort.
import { readdirSync, rmSync } from 'node:fs'
for (const f of readdirSync('dist/assets')) if (/^ort-wasm.*\.wasm$/.test(f)) rmSync(`dist/assets/${f}`)
