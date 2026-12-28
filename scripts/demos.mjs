// Gera as prévias dos modelos prontos com o próprio aplicativo: node scripts/demos.mjs [ids]. Rode de novo ao mudar src/ui/ready.ts.
import { chromium } from 'playwright-core'
import { spawn, execFileSync } from 'node:child_process'
import { writeFileSync, rmSync } from 'node:fs'
const only = process.argv.slice(2), srv = spawn('npx', ['vite', '--port', '4288', '--strictPort'], { detached: true, stdio: 'ignore' }); await new Promise(r => setTimeout(r, 4000))
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage({ viewport: { width: 1366, height: 768 } }); p.on('pageerror', e => console.log('erro', e.message)); await p.goto('http://localhost:4288'); await p.waitForFunction(() => window.__teku, null, { timeout: 60000 })
  const ids = await p.evaluate(async () => (await import('/src/ui/ready.ts')).READY.map(r => r.id))
  for (const id of ids.filter(i => !only.length || only.includes(i))) {
    const r = await p.evaluate(async id => {
      const [R, C, M, E, S, A, F] = await Promise.all(['/src/ui/ready.ts', '/src/ui/Create.tsx', '/src/media/assets.ts', '/src/engine/exporter.ts', '/src/ui/store.ts', '/src/ui/actions.ts', '/src/ui/fonts.ts'].map(x => import(x)))
      const d = R.READY.find(x => x.id === id), media = []; for (let i = 0; i < d.slots; i++) media.push(await M.importFile(new File([await C.scenery(i + id.length, d.w * .6, d.h * .6)], `p${i}.jpg`, { type: 'image/jpeg' })))
      const q = await R.useReady(d.build(), media, {}, { sound: x => A.synthAsset(x), art: A.artAsset }, () => {}); await S.openProject(q); await F.loadFonts(q)
      const parts = []; let len = 0; const st = await E.exportProject(q, { format: 'webm', res: 300, fps: 24, bitrate: 380000, captions: true }, new WritableStream({ write: c => { parts.push([c.position, c.data.slice()]); len = Math.max(len, c.position + c.data.byteLength) } }), () => {}, new AbortController().signal)
      const o = new Uint8Array(len); for (const [at, x] of parts) o.set(x, at); let s = ''; for (let i = 0; i < len; i += 30000) s += String.fromCharCode(...o.subarray(i, i + 30000)); return { b64: btoa(s), frames: st.frames, w: st.w, h: st.h }
    }, id)
    writeFileSync(`/tmp/demo-${id}.webm`, Buffer.from(r.b64, 'base64')); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `/tmp/demo-${id}.webm`, '-an', '-c:v', 'copy', `public/modelos/${id}.webm`]); console.log(id, r.frames, r.w + 'x' + r.h)
  }
} finally { await b.close(); process.kill(-srv.pid) }
