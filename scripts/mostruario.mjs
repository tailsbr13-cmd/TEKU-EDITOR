// Folha com todos os efeitos ou transições, desenhada pelo motor real, para conferir o visual.
// node scripts/mostruario.mjs fx|tr [ids,separados] [LxA]   → /tmp/mostruario-*.png
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
const [kind = 'fx', ids = '', size = '320x180'] = process.argv.slice(2), [w, h] = size.split('x').map(Number)
const srv = await createServer({ server: { port: 4321 }, logLevel: 'error' }); await srv.listen()
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), pg = await b.newPage()
pg.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 900))); pg.on('pageerror', e => console.log(e.message)); await pg.goto('http://localhost:4321')
const pic = f => 'data:image/jpeg;base64,' + readFileSync(f).toString('base64')
const out = await pg.evaluate(async ([kind, ids, w, h, pa, pb]) => {
  const { Sampler } = await import('/src/engine/sampler.ts'), { FX } = await import('/src/engine/fx.ts'), { TR } = await import('/src/engine/trans.ts')
  const im = async s => createImageBitmap(await (await fetch(s)).blob()), S = new Sampler(w, h); S.stills(await im(pa), await im(pb))
  const list = (kind === 'fx' ? FX : TR).filter(x => !ids || ids.split(',').includes(x.id)), F = kind === 'fx' ? [0.35, 1.3, 2.1] : [0.15, 0.35, 0.5, 0.65, 0.85], per = Math.floor(1920 / (w * F.length + 10)) || 1, R = Math.ceil(per ? 8 : 1), pages = []
  const rows = Math.max(1, Math.floor(1500 / (h + 22)))
  for (let i = 0; i < list.length; i += per * rows) {
    const c = new OffscreenCanvas(per * (w * F.length + 10), Math.min(rows, Math.ceil((list.length - i) / per)) * (h + 22)), g = c.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height); g.font = '15px sans-serif'; g.fillStyle = '#fff'
    list.slice(i, i + per * rows).forEach((x, n) => { const X = n % per * (w * F.length + 10), Y = Math.floor(n / per) * (h + 22); g.fillText(`${x.id} · ${x.name}`, X + 4, Y + 16)
      F.forEach((t, j) => { if (kind === 'fx') { if (x.hist) for (let q = 12; q > 0; q--) S.effect({ id: x.id }, t - q / 30, true); S.effect({ id: x.id, amount: .6 }, x.cyc && j === 0 ? .06 : t, !!x.hist) } else S.trans(x.id, t); g.drawImage(S.canvas, X + j * w, Y + 20) }) })
    pages.push(await new Promise(async r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(await c.convertToBlob({ type: 'image/jpeg', quality: .85 })) }))
  }
  return pages
}, [kind, ids, w, h, pic(process.env.A ?? 'tests/e2e/objeto.jpg'), pic(process.env.B ?? 'tests/e2e/fundo.jpg')])
out.forEach((p, i) => { writeFileSync(`/tmp/mostruario-${kind}-${i}.jpg`, Buffer.from(p.split(',')[1], 'base64')); console.log(`/tmp/mostruario-${kind}-${i}.jpg`) })
await b.close(); await srv.close(); process.exit(0)
