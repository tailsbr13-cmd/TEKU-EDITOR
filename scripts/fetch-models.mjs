// Baixa o modelo de fala Whisper (licença MIT/Apache) para embutir no aplicativo e funcionar sem internet.
import { createWriteStream, existsSync, mkdirSync, statSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
const id = 'onnx-community/whisper-base_timestamped', files = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
for (const f of files) {
  const to = `public/models/${id}/${f}`; if (existsSync(to)) continue
  mkdirSync(dirname(to), { recursive: true })
  for (let i = 1; ; i++) try {
    const r = await fetch(`https://huggingface.co/${id}/resolve/main/${f}`); if (!r.ok) throw new Error(`${r.status} ${f}`)
    await pipeline(Readable.fromWeb(r.body), createWriteStream(to + '.tmp')); renameSync(to + '.tmp', to); break
  } catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, i * 3000)) }
  console.log(f, (statSync(to).size / 1e6).toFixed(1), 'MB')
}
