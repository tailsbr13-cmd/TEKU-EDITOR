// Modelos de recorte de fundo (Apache-2.0). O de pessoas vem do pacote npm travado no package-lock; o de objetos, da publicação do rembg, conferido por hash.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const to = 'public/models/matte', src = 'node_modules/@newbiecheng/no996-models-vision'; mkdirSync(to, { recursive: true })
copyFileSync(`${src}/models/portrait.onnx`, `${to}/modnet.onnx`)
if (createHash('sha256').update(readFileSync(`${to}/modnet.onnx`)).digest('hex') !== '25f165da9bfd30830a575f1f0490f1acd995975cb349bc02f3d79332e1fe5cf6') throw new Error('modnet: conteúdo inesperado')
if (!existsSync(`${to}/u2netp.onnx`)) for (let i = 1; ; i++) try {
  const r = await fetch('https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'); if (!r.ok) throw new Error('u2netp ' + r.status)
  const b = Buffer.from(await r.arrayBuffer()), sum = createHash('sha256').update(b).digest('hex'); if (sum !== '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8') throw new Error('u2netp: conteúdo inesperado ' + sum)
  // todos os tamanhos intermediários são pares em 320×320: desligar o arredondamento não muda o resultado e permite usar a placa de vídeo
  const tag = Buffer.from('\x0a\x09ceil_mode\x18\x01', 'latin1'); for (let k = b.indexOf(tag); k >= 0; k = b.indexOf(tag, k + 1)) b[k + tag.length - 1] = 0
  writeFileSync(`${to}/u2netp.onnx`, b); break
} catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, i * 3000)) }
