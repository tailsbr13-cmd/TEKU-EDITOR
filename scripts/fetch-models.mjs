// Baixa o modelo de fala Whisper (licença MIT/Apache) para embutir no aplicativo e funcionar sem internet.
// Cada arquivo é conferido pela impressão digital anotada em modelos.json: uma troca na origem interrompe a montagem.
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, renameSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
const id = 'onnx-community/whisper-base_timestamped', files = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
const lock = JSON.parse(readFileSync('scripts/modelos.json', 'utf8')), sum = f => createHash('sha256').update(readFileSync(f)).digest('hex')
const check = (f, to) => { const h = sum(to); if (!lock[f]) return console.log(`sem registro: "${f}": "${h}"`); if (lock[f] !== h) { rmSync(to); throw new Error(`${f}: conteúdo diferente do registrado (${h})`) } }
for (const f of files) {
  const to = `public/models/${id}/${f}`; if (existsSync(to)) { check(f, to); continue }
  mkdirSync(dirname(to), { recursive: true })
  for (let i = 1; ; i++) try {
    const r = await fetch(`https://huggingface.co/${id}/resolve/main/${f}`); if (!r.ok) throw new Error(`${r.status} ${f}`)
    await pipeline(Readable.fromWeb(r.body), createWriteStream(to + '.tmp')); renameSync(to + '.tmp', to); break
  } catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, i * 3000)) }
  check(f, to); console.log(f, (statSync(to).size / 1e6).toFixed(1), 'MB')
}
if (!lock.revisao_preciso) { const r = await fetch('https://huggingface.co/api/models/onnx-community/whisper-small_timestamped').then(r => r.json()).catch(() => null); console.log('sem registro: "revisao_preciso":', JSON.stringify(r?.sha)) }
