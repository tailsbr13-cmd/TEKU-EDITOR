// Copia para o aplicativo só os arquivos de fonte usados e reúne as licenças que precisam acompanhá-los.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
const list = JSON.parse(readFileSync('src/ui/fontlist.json', 'utf8')), to = 'public/fonts'; rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true })
let bytes = 0; const texts = new Map()
const add = (name, dir) => {
  const t = readFileSync(`${dir}/LICENSE`, 'utf8').replace(/\r/g, '').trim(), lic = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).license
  if (!['OFL-1.1', 'Apache-2.0'].includes(lic)) throw new Error(`${name}: licença ${lic} não permite distribuir junto com o aplicativo`)
  const head = lic === 'OFL-1.1' ? t.split('\n').filter(l => /^\s*copyright/i.test(l))[0] || t.split('\n')[0] : t.split('\n').filter(l => /^\s*copyright \d/i.test(l))[0] ?? ''
  const g = texts.get(lic) ?? { names: [], body: '' }; g.names.push(`${name}${head ? ' — ' + head.trim() : ''}`); if (t.length > g.body.length) g.body = t; texts.set(lic, g)
}
add('Archivo', 'node_modules/@fontsource-variable/archivo')
for (const { f, s, v, w } of list) {
  if (!s) continue; const dir = `node_modules/@fontsource${v ? '-variable' : ''}/${s}`; add(f, dir)
  const files = readdirSync(`${dir}/files`)
  if (v) { const src = [`${s}-latin-wght-normal.woff2`, `${s}-latin-standard-normal.woff2`, `${s}-latin-wdth-normal.woff2`].find(x => files.includes(x)); if (!src) throw new Error('sem arquivo: ' + f); copyFileSync(`${dir}/files/${src}`, `${to}/${s}.woff2`); bytes += readFileSync(`${to}/${s}.woff2`).length }
  else for (const x of w) { copyFileSync(`${dir}/files/${s}-latin-${x}-normal.woff2`, `${to}/${s}-${x}.woff2`); bytes += readFileSync(`${to}/${s}-${x}.woff2`).length }
}
let out = 'LICENÇAS DE TERCEIROS DO TEKU EDITOR\n\nRecorte de fundo (Apache License 2.0, texto abaixo)\nMODNet — Zhanghan Ke e colaboradores, https://github.com/ZHKKKe/MODNet\nU²-Net — Xuebin Qin e colaboradores, https://github.com/xuebinqin/U-2-Net (convertido pelo projeto rembg; atributo ceil_mode alterado)\n'
for (const [k, g] of [...texts].sort().reverse()) out += `\n\n==================== FONTES ${k} ====================\n${g.names.join('\n')}\n\n${g.body}\n`
const apache = existsSync('node_modules/@newbiecheng/no996-models-vision/licenses/MODNet-LICENSE.txt') ? readFileSync('node_modules/@newbiecheng/no996-models-vision/licenses/MODNet-LICENSE.txt', 'utf8') : ''
if (!apache) throw new Error('falta a licença do MODNet'); out += `\n\n==================== MODNet e U²-Net: Apache-2.0 ====================\n${apache}`
writeFileSync('public/licencas.txt', out); console.log(`${list.length} famílias de fontes, ${(bytes / 1e6).toFixed(1)} MB`)
