// Teste ponta a ponta: usa a interface real, exporta arquivos e confere o resultado com ffmpeg/ffprobe.
// node tests/e2e/run.mjs [web|electron|exe:<caminho>|cdp:<url>] [--ia]
import { chromium, _electron } from 'playwright-core'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
const target = process.argv[2] ?? 'web', ia = process.argv.includes('--ia'), M = resolve('tests/e2e/media'), O = resolve('tests/e2e/out')
rmSync(O, { recursive: true, force: true }); mkdirSync(O, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms)), ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 })
const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_frames,r_frame_rate,duration:format=duration,format_name', '-of', 'json', f]))
const pixel = (f, t, x, y) => { const b = ff('-i', f, '-vf', `select=gte(t\\,${t - 0.001}),crop=4:4:${x}:${y},scale=1:1:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'); return [...b.subarray(0, 3)] }
const pcm = (f, a = 0, d = 99) => { const b = ff('-ss', String(a), '-t', String(d), '-i', f, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))) }
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length)), freq = x => { let z = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) z++; return z * 48000 / x.length }
const near = (a, b, tol = 26) => a.every((v, i) => Math.abs(v - b[i]) <= tol)
let pg, app, srv, browser, exe; const log = [], errs = []
async function boot() {
  if (target === 'web') {
    srv = spawn('npx', ['vite', 'preview', '--port', '4199', '--strictPort'], { stdio: 'ignore', detached: true }); await sleep(2500)
    browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
    pg = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true })).newPage(); await pg.goto('http://localhost:4199')
  } else if (target.startsWith('exe:')) {
    // abre o aplicativo instalado como o usuário abriria e conecta pela porta de depuração
    const data = join(tmpdir(), 'teku-teste'); rmSync(data, { recursive: true, force: true })
    exe = spawn(target.slice(4), ['--remote-debugging-port=9444', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.SOFTGL ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])], { env: { ...process.env, TEKU_DATA: data, TEKU_EXPORT_DIR: O, TEKU_DEBUG: '1' }, stdio: ['ignore', 'inherit', 'inherit'] })
    for (let i = 0; !browser; i++) { await sleep(1000); browser = await chromium.connectOverCDP('http://127.0.0.1:9444').catch(e => { if (i > 60) throw e; return undefined }) }
    for (let i = 0; !pg && i < 60; i++) { pg = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('teku:')); await sleep(500) }
    if (!pg) throw new Error('janela não abriu')
  } else {
    const data = join(tmpdir(), 'teku-teste'); rmSync(data, { recursive: true, force: true })
    app = await _electron.launch({ ...(target.startsWith('exe:') ? { executablePath: target.slice(4), args: [] } : { args: ['.'] }), env: { ...process.env, TEKU_DATA: data, TEKU_EXPORT_DIR: O }, args: [...(target.startsWith('exe:') ? [] : ['.']), '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.SOFTGL ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])] })
    pg = await app.firstWindow()
  }
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 300)))
  await pg.waitForFunction(() => window.__teku, null, { timeout: 60000 })
}
const ev = (f, a) => pg.evaluate(f, a)
const idle = (ms = 180000) => pg.waitForFunction(() => { const j = __teku.st().job; if (j?.error) throw new Error(j.title + ': ' + j.error); return !j }, null, { timeout: ms, polling: 100 })
const shot = n => pg.screenshot({ path: join(O, n + '.png') })
async function files(click, names) { const [fc] = await Promise.all([pg.waitForEvent('filechooser'), click()]); await fc.setFiles(names.map(n => join(M, n))); await sleep(150); await idle() }
const pad = n => () => pg.locator('.pad', { hasText: n }).click(), tool = id => pg.locator(`[data-tool=${id}]`).click()
const project = () => ev(() => JSON.parse(JSON.stringify(__teku.st().project))), seek = t => ev(t => __teku.player.seek(t), t)
const sel = (id, tool = null) => ev(([i, t]) => __teku.actions.select(i, t), [id, tool])
const patch = (id, src) => ev(([i, s]) => __teku.commit(p => { new Function('c', 'p', s)(p.clips.find(c => c.id === i), p) }), [id, src])
async function fresh(name, ratio) {
  if (await ev(() => !!__teku.st().project)) { await sel(null); await pg.getByLabel('Voltar', { exact: true }).click() }
  await pg.getByRole('button', { name: 'Novo projeto' }).click(); await pg.getByLabel('Nome', { exact: true }).fill(name); if (ratio) await pg.locator('.ratios button', { hasText: ratio }).click()
  await pg.getByRole('button', { name: 'Criar projeto' }).click(); await pg.waitForSelector('.tl')
}
/** Exporta pelo diálogo real e devolve o caminho do arquivo. */
async function save(name, { format = 'mp4', res = '480p', fps, before } = {}) {
  await sel(null); await pg.getByLabel('Exportar', { exact: true }).click(); await pg.getByLabel('Formato', { exact: true }).selectOption(format)
  const d = pg.getByRole('dialog'); if (!['wav', 'mp3', 'm4a'].includes(format)) { await d.getByRole('radio', { name: res, exact: true }).click(); if (fps) await d.getByRole('radio', { name: String(fps), exact: true }).click() }
  if (before) await before(d)
  const b = d.getByRole('button', { name: 'Exportar' }); await pg.waitForFunction(() => { const x = [...document.querySelectorAll('.modal footer .main')].at(-1); return x && !x.disabled }, null, { timeout: 15000 })
  return take(() => b.click(), name)
}
async function take(click, name) {
  for (const x of readdirSync(O)) if (/^Teste |^Renomeado/.test(x)) rmSync(join(O, x))
  if (target === 'web') { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 300000 }), click()]); const f = join(O, name + '.' + dl.suggestedFilename().split('.').pop()); await dl.saveAs(f); await idle(); return f }
  const t = new Set(readdirSync(O)); await click()
  // o arquivo só ganha o nome final quando está completo
  for (let i = 0; i < 1500 && !readdirSync(O).some(x => !t.has(x) && !x.endsWith('.parcial')); i++) { await sleep(200); const e = await ev(() => __teku.st().job?.error); if (e) throw new Error(e) } await idle()
  const n = readdirSync(O).filter(x => !t.has(x) && !x.endsWith('.parcial'))[0], e = n.split('.').pop(), to = join(O, `${name}.${e}`); if (join(O, n) !== to) renameSync(join(O, n), to); return to
}
let pass = 0; const fails = []
const ok = (c, m) => { if (!c) throw new Error(m) }
const only = process.argv.find(x => x.startsWith('--so='))?.slice(5)
async function test(n, f) { if (only && !new RegExp(only).test(n)) return; const t = Date.now(); try { await f(); pass++; log.push(`ok    ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`) } catch (e) { fails.push(n); log.push(`FALHA ${n}: ${e.message.split('\n').slice(0, 4).join(' / ')}`); await shot('falha-' + fails.length).catch(() => {}); await ev(() => { __teku.st().job?.cancel?.(); __teku.st().set({ sheet: null }) }).catch(() => {}) } console.log(log.at(-1)) }

await boot(); let P, a, b
await test('importar vídeos, foto, camada e música', async () => {
  await fresh('Teste A'); await files(pad('Mídia'), ['a.mp4', 'b.mp4', 'foto.png']); P = await project()
  ok(P.clips.map(c => c.type).join() === 'video,video,image', 'tipos'); ok(Math.abs(P.clips[0].dur - 6) < .05 && P.assets[1].w === 720 && P.assets[1].h === 1280, 'metadados'); [a, b] = P.clips
  await sel(null); await seek(0); await files(pad('Áudio'), ['musica.mp3']); ok((await project()).tracks.at(-1).kind === 'audio', 'trilha')
})
await test('reproduzir com áudio e relógio correto', async () => { await seek(0); await pg.getByLabel('Reproduzir').click(); await sleep(1500); const t = await ev(async () => { const a = __teku.clock.t, n = performance.now(); await new Promise(r => setTimeout(r, 2000)); return [(__teku.clock.t - a) / (performance.now() - n) * 1000, __teku.player.level, a] }); await pg.getByLabel('Pausar').click(); ok(t[2] > .1 && Math.abs(t[0] - 1) < .08, `ritmo ${t}`); ok(t[1] > .05, `nível ${t[1]}`) })
await test('som não falha com a tela lenta (250 ms por quadro)', async () => {
  const r = await ev(async () => { const P = __teku.player, d = P.draw; P.draw = function () { const n = performance.now(); while (performance.now() - n < 250); return d.call(this) }; P.seek(0); await P.play(); await new Promise(r => setTimeout(r, 2500)); const a = P.time, n = performance.now(); await new Promise(r => setTimeout(r, 3000)); const v = (P.time - a) / (performance.now() - n) * 1000; P.pause(); delete P.draw; return [v, P.slow, Math.max(document.querySelector('#preview').width, document.querySelector('#preview').height)] }); ok(Math.abs(r[0] - 1) < .08, 'ritmo ' + r); ok(r[1] && r[2] <= 640, 'prévia reduzida ' + r); await ev(() => { __teku.player.slow = 0 })
})
await test('exportar MP4 e conferir quadros, cor e som', async () => {
  const f = await save('a'), i = probe(f), v = i.streams.find(s => s.codec_type === 'video'), s = i.streams.find(s => s.codec_type === 'audio')
  ok(v.codec_name === 'h264' && v.width === 854 && v.height === 480, `${v.codec_name} ${v.width}x${v.height}`); ok(+v.nb_read_frames === 420, `quadros ${v.nb_read_frames}`); ok(s && Math.abs(+s.duration - 14) < .1, 'duração do som')
  ok(near(pixel(f, 1, 60, 200), [255, 0, 0], 40), 'vermelho ' + pixel(f, 1, 60, 200)); ok(near(pixel(f, 12, 427, 240), [32, 96, 255], 20), 'foto ' + pixel(f, 12, 427, 240)); ok(rms(pcm(f, 0, 1)) > .05, 'som')
})
await test('dividir, desfazer, refazer, juntar, excluir', async () => {
  await sel(a.id); await seek(2); await pg.keyboard.press('s'); ok((await project()).clips.filter(c => c.type === 'video').length === 3, 'dividir'); await pg.keyboard.press('Control+z'); ok((await project()).clips.filter(c => c.type === 'video').length === 2, 'desfazer')
  await pg.keyboard.press('Control+y'); await sel(a.id); await tool('join'); ok((await project()).clips.filter(c => c.type === 'video').length === 2, 'juntar'); await sel(b.id); await pg.keyboard.press('Control+d'); await pg.keyboard.press('Delete'); ok((await project()).clips.filter(c => c.type === 'video').length === 2, 'duplicar/excluir')
})
await test('arrastar borda e reordenar com o mouse', async () => {
  await seek(5); await sel(a.id); const h = await pg.locator('.tl-clip.on [data-edge=r]').boundingBox(); await pg.mouse.move(h.x + 6, h.y + 20); await pg.mouse.down(); await pg.mouse.move(h.x - 54, h.y + 20, { steps: 6 }); await pg.mouse.up()
  let q = await project(); ok(Math.abs(q.clips[0].dur - 5) < .15, 'aparar ' + q.clips[0].dur); await pg.keyboard.press('Control+z'); ok(Math.abs((await project()).clips[0].dur - 6) < .01, 'um passo de desfazer')
  await sel(null); const c = await pg.locator(`[data-clip="${b.id}"]`).boundingBox(); await pg.mouse.move(c.x + 100, c.y + 30); await pg.mouse.down(); await pg.mouse.move(c.x - 250, c.y + 32, { steps: 10 }); await pg.mouse.up(); q = await project(); ok(q.clips[0].id === b.id, 'ordem'); await pg.keyboard.press('Control+z')
})
await test('velocidade, câmera lenta e tom', async () => {
  await fresh('Teste B'); await files(pad('Mídia'), ['a.mp4']); const c = (await project()).clips[0]; await sel(c.id); await tool('speed'); await pg.locator('.chips button', { hasText: /^2x$/ }).click(); ok(Math.abs((await project()).clips[0].dur - 3) < .05, 'duração')
  let f = await save('vel2', { fps: 30 }); ok(+probe(f).streams[0].nb_read_frames === 90, 'quadros'); ok(Math.abs(freq(pcm(f, .5, 2)) - 440) < 15, 'tom mantido ' + freq(pcm(f, .5, 2)))
  await patch(c.id, 'c.keepPitch=false'); f = await save('vel2t', { format: 'wav' }); ok(Math.abs(freq(pcm(f, .5, 2)) - 880) < 15, 'tom acompanha'); await sel(c.id, 'speed'); await pg.locator('.chips button', { hasText: /^0,5x$/ }).click(); ok(Math.abs((await project()).clips[0].dur - 12) < .1, 'lenta')
})
await test('inverter vídeo', async () => {
  await fresh('Teste C'); await files(pad('Mídia'), ['a.mp4']); await sel((await project()).clips[0].id)
  const n = await save('dir'); await sel((await project()).clips[0].id); await tool('rev'); await sleep(200); await idle(); const r = await save('inv')
  const fr = (f, t) => ff('-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'), df = (x, y) => x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length
  const same = df(fr(r, 1), fr(n, 4.95)), other = df(fr(r, 1), fr(n, 1)); ok(same < other * .6, `diferença ${same.toFixed(1)} x ${other.toFixed(1)}`); ok(Math.abs(+probe(r).format.duration - 6) < .1, 'duração')
  await sel((await project()).clips[0].id); await tool('rev'); ok(!(await project()).clips[0].reversed, 'desinverter')
})
await test('congelar quadro, separar som, capturar foto', async () => {
  await seek(2); await sel((await project()).clips[0].id); await tool('freeze'); await sleep(200); await idle(); let q = await project(); ok(q.clips.length === 3 && q.clips[1].type === 'image' && Math.abs(q.clips[1].dur - 2) < .01, 'congelar'); await sel(q.clips[0].id); await tool('ext'); q = await project(); ok(q.clips.some(c => c.type === 'audio') && q.clips[0].muted, 'som')
  const f = await take(() => pg.getByLabel('Salvar quadro como foto').click(), 'foto'); ok(statSync(f).size > 5000, 'png')
})
await test('chroma key e camada (Picture-in-Picture)', async () => {
  await fresh('Teste D'); await files(pad('Mídia'), ['foto.png']); await sel(null); await seek(0); await files(pad('Camada'), ['green.mp4']); const c = (await project()).clips.at(-1); ok(c.tf.scale === .5, 'pip'); let f = await save('pip'); ok(near(pixel(f, 1, 300, 160), [0, 208, 64], 30), 'verde ' + pixel(f, 1, 300, 160))
  await sel(c.id); await tool('chroma'); await pg.locator('.toggle', { hasText: 'Remover cor' }).click(); f = await save('chroma'); ok(near(pixel(f, 1, 300, 160), [32, 96, 255], 20), 'fundo ' + pixel(f, 1, 300, 160)); ok(near(pixel(f, 1, 427, 240), [255, 0, 0], 40), 'objeto ' + pixel(f, 1, 427, 240))
})
await test('keyframes, opacidade, rotação e recorte', async () => {
  const c = (await project()).clips.at(-1); await sel(c.id); await seek(0); await pg.keyboard.press('k'); await seek(2); await ev(() => __teku.actions.transform({ x: .3, opacity: .5 })); ok((await project()).clips.at(-1).keys.length === 2, 'pontos')
  const f = await save('kf'); ok(near(pixel(f, 2, 427 + 256, 240), [144, 48, 128], 40), 'meio opaco ' + pixel(f, 2, 683, 240)); ok(near(pixel(f, 2, 427, 240), [32, 96, 255], 20), 'saiu do lugar')
})
await test('todos os filtros, efeitos, transições, animações e mesclagens desenham', async () => {
  await fresh('Teste E'); await files(pad('Mídia'), ['a.mp4', 'b.mp4']); const [x, y] = (await project()).clips
  const names = await ev(async () => { const s = []; const grab = async () => { await __teku.player.settle(3000); const c = document.querySelector('#preview'), o = new OffscreenCanvas(48, 27); const g = o.getContext('2d'); g.drawImage(c, 0, 0, 48, 27); return g.getImageData(0, 0, 48, 27).data }; window.__grab = grab; return s })
  void names; await pg.waitForTimeout(500)
  const diff = (p, q) => { let s = 0; for (let i = 0; i < p.length; i++) s += Math.abs(p[i] - q[i]); return s / p.length }, grab = async () => Array.from(await ev(async () => Array.from(await window.__grab())))
  await seek(3); const base = await grab(), dead = []
  for (const id of ['vivo', 'cinema', 'tarde', 'gelo', 'sertao', 'mata', 'neon', 'filme', 'pastel', 'noite', 'sepia', 'pb', 'noir']) { await patch(x.id, `c.filter.id='${id}'`); if (diff(base, await grab()) < 1) dead.push(id) }
  await patch(x.id, "c.filter.id='none'")
  for (const k of ['brightness', 'contrast', 'saturation', 'temp', 'tint', 'highlights', 'shadows', 'vignette', 'blur', 'mosaic']) { await patch(x.id, `c.adj.${k}=${k === 'saturation' ? -.7 : .7}`); if (diff(base, await grab()) < .3) dead.push(k); await patch(x.id, `c.adj.${k}=0`) }
  await ev(() => __teku.actions.addEffect('mosaic', 'x', false)); let e = (await project()).clips.at(-1)
  await patch(e.id, 'c.start=2;c.dur=3;c.effect.amount=.8'); await seek(2.12)
  await patch(e.id, "c.effect.id='negative';c.effect.amount=0"); const b2 = await grab()
  for (const id of ['mosaic', 'blur', 'zoomblur', 'glitch', 'rgb', 'shake', 'pulse', 'vhs', 'grain', 'wave', 'mirror', 'flash', 'leak', 'vignette', 'edges', 'poster', 'negative']) { await patch(e.id, `c.effect.id='${id}';c.effect.amount=.9`); if (diff(b2, await grab()) < .4) dead.push('fx ' + id) }
  await ev(i => { __teku.actions.select(i); __teku.actions.remove() }, e.id)
  for (const id of ['fade', 'black', 'white', 'slideL', 'slideR', 'slideU', 'slideD', 'wipe', 'clock', 'circle', 'zoom', 'spin', 'blur', 'pixel', 'glitch', 'blinds', 'flash', 'whip', 'shake', 'diag', 'doors', 'diamond', 'heart', 'ripple', 'leak', 'burn']) { await patch(y.id, `c.trans={type:'${id}',dur:1};c.start=5`); await seek(5.4); const g = await grab(); if (g.every((v, i) => i % 4 === 3 || v < 8)) dead.push('tr ' + id); if (diff(base, g) < 1) dead.push('tr ' + id) }
  await patch(y.id, 'delete c.trans;c.start=6'); await ev(() => { __teku.player.seek(1); __teku.actions.addText('TEKU') }); const t = (await project()).clips.at(-1).id; await seek(2.7); const bt = await grab()
  for (const id of ['pulse', 'float', 'swing', 'shake', 'blink', 'spin']) { await patch(t, `c.animLoop={id:'${id}',dur:1.31}`); if (diff(bt, await grab()) < .02) dead.push('loop ' + id) } await patch(t, "c.animLoop.id='none'")
  await seek(1.12); const bi = await grab(); for (const id of ['fade', 'up', 'down', 'left', 'right', 'zoom', 'shrink', 'pop', 'spin', 'type']) { await patch(t, `c.animIn={id:'${id}',dur:1}`); if (diff(bi, await grab()) < .05) dead.push('in ' + id) } await patch(t, "c.animIn.id='none'")
  for (const id of ['multiply', 'screen', 'overlay', 'add', 'darken', 'lighten', 'difference', 'softlight']) { await patch(t, `c.blend='${id}';c.style.color='#808080';c.style.shadow.on=false`); const g = await grab(); if (diff(bi, g) < .05) dead.push('blend ' + id) }
  ok(!dead.length, 'sem efeito visível: ' + dead.join(', '))
})
await test('prévia e exportação mostram a mesma imagem', async () => {
  await fresh('Teste F'); await files(pad('Mídia'), ['a.mp4']); await ev(() => { __teku.player.seek(0); __teku.actions.addText('Igual') }); await seek(2); await ev(() => __teku.player.settle()); await sleep(200); const A = Buffer.from((await ev(() => document.querySelector('#preview').toDataURL('image/png'))).split(',')[1], 'base64'); writeFileSync(join(O, 'previa.png'), A)
  const f = await save('igual', { before: d => d.getByRole('radio', { name: 'Máxima' }).click() }), r = (...i) => ff(...i, '-vf', 'scale=320:180', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'), x = r('-i', join(O, 'previa.png')), y = r('-ss', '2', '-i', f); const d = x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length; ok(d < 6, 'diferença média ' + d.toFixed(2))
})
await test('formatos e resoluções', async () => {
  await fresh('Teste G', '9:16'); await files(pad('Mídia'), ['foto.png']); await sel(null); await seek(0); await files(pad('Áudio'), ['musica.mp3']); await patch((await project()).clips[0].id, 'c.dur=1'); await patch((await project()).clips.find(c => c.type === 'audio').id, 'c.dur=1')
  const none = [], done = []
  for (const [format, res, w, h] of [['mp4', '720p', 720, 1280], ['mp4', '1080p', 1080, 1920], ['mp4', '2K', 1440, 2560], ['mp4', '4K', 2160, 3840], ['webm', '480p', 480, 854], ['mov', '480p', 480, 854], ['av1', '480p', 480, 854], ['hevc', '480p', 480, 854], ['m4a'], ['mp3'], ['wav']]) {
    await pg.getByLabel('Exportar', { exact: true }).click(); await sleep(600); const off = await pg.locator(`option[value=${format}]`).evaluate(o => o.disabled); await pg.keyboard.press('Escape'); if (off) { none.push(format); continue }
    const f = await save(`fmt-${format}-${res ?? ''}`, { format, res }), i = probe(f), v = i.streams.find(s => s.codec_type === 'video'); if (w) ok(v.width === w && v.height === h && +v.nb_read_frames === 30, `${format} ${res}: ${JSON.stringify(v)}`); ok(i.streams.some(s => s.codec_type === 'audio'), format + ' sem som'); done.push(format + (res ? ' ' + res : ''))
  }
  log.push(`      formatos: ${done.join(', ')}${none.length ? `; sem codificador neste ambiente: ${none.join(', ')}` : ''}`)
})
await test('cancelar exportação', async () => { await fresh('Teste H'); await files(pad('Mídia'), ['a.mp4']); await pg.getByLabel('Exportar', { exact: true }).click(); await sleep(800); await pg.getByRole('dialog').getByRole('button', { name: 'Exportar' }).click(); await pg.waitForFunction(() => __teku.st().job?.k > .02, null, { timeout: 60000 }); await pg.locator('.job').getByRole('button', { name: 'Cancelar' }).click(); await idle(); ok(!readdirSync(O).some(f => f.endsWith('.parcial')), 'arquivo parcial') })
await test('SRT: importar, editar, estilo em todas, exportar', async () => {
  writeFileSync(join(M, 'l.srt'), '1\n00:00:00,500 --> 00:00:02,000\nPrimeira legenda\n\n2\n00:00:02,500 --> 00:00:04,000\nSegunda ação\n'); await sel(null); await pad('Legendas')(); await files(() => pg.getByRole('button', { name: 'Importar SRT' }).click(), ['l.srt']); let q = (await project()).clips.filter(c => c.caption); ok(q.length === 2, 'quantidade')
  await sel(q[0].id, 'text'); await pg.locator('textarea').fill('Texto corrigido'); await sel(q[0].id, 'preset'); await pg.locator('.presets button', { hasText: 'Impacto' }).click(); await sel(q[0].id); await tool('all'); q = (await project()).clips.filter(c => c.caption); ok(q[1].style.font === 'Anton' && q[0].text === 'Texto corrigido', 'estilo'); const f = await take(() => tool('srt'), 'legendas'); ok(readFileSync(f, 'utf8').includes('00:00:02,500 --> 00:00:04,000\r\nSegunda ação'), 'srt')
})
await test('remover ruído preservando a voz', async () => {
  await fresh('Teste I'); await files(pad('Mídia'), ['fala.mp4']); const c = (await project()).clips[0], raw = pcm(await save('ruido0', { format: 'wav' })); await sel(c.id); await tool('noise'); await pg.getByRole('button', { name: 'Remover ruído' }).click(); await sleep(200); await idle(); ok((await project()).clips[0].denoise?.on, 'ligado'); await patch(c.id, 'c.denoise.amount=1')
  const cl = pcm(await save('ruido1', { format: 'wav' })), voz = pcm(join(M, 'voz.wav')), S = 48000, seg = (x, a, b) => x.slice(a * S, b * S), db = x => 20 * Math.log10(rms(x) + 1e-9)
  let best = 0, lag = 0; const w = seg(voz, 1.2, 5), corr = o => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < w.length; i += 3) { const v = cl[1.2 * S + i + o] ?? 0; xy += v * w[i]; xx += v * v; yy += w[i] * w[i] } return xy / Math.sqrt(xx * yy) }
  for (let o = -1600; o <= 1600; o += 4) { const s = corr(o); if (s > best) { best = s; lag = o } }
  const red = db(seg(raw, .2, .85)) - db(seg(cl, .2, .85)), snr = db(seg(cl, 1.2, 5)) - db(seg(raw, 1.2, 5)); log.push(`      ruído no silêncio: -${red.toFixed(1)} dB; voz: ${snr.toFixed(1)} dB; semelhança com a voz limpa ${best.toFixed(3)}; desvio ${lag} amostras`)
  ok(red > 15, 'redução ' + red); ok(best > .85, 'voz ' + best); await sel(c.id, 'noise'); await pg.getByRole('radio', { name: 'Original' }).click(); ok(!(await project()).clips[0].denoise.on, 'comparar')
})
await test('sincronizar áudio externo', async () => { await sel(null); await seek(3); await files(pad('Áudio'), ['voz.wav']); await tool('sync'); await pg.getByRole('button', { name: 'Sincronizar com o vídeo' }).click(); await sleep(200); await idle(); const s = (await project()).clips.find(c => c.type === 'audio'); ok(Math.abs(s.start) < .04, 'início ' + s.start) })
await test('gravar narração', async () => { await fresh('Teste J'); await files(pad('Mídia'), ['foto.png']); await sel(null); await seek(0); await pad('Narração')(); await pg.getByLabel('Começar a gravar').click(); await sleep(2500); await pg.getByLabel('Parar gravação').click(); await sleep(500); await idle(); const n = (await project()).clips.find(c => c.type === 'audio'); ok(n && n.dur > 1.5, 'duração ' + n?.dur) })
await test('salvar, recuperar após fechamento e manter projetos', async () => {
  await sleep(900); const id = (await project()).id; await pg.reload(); await pg.waitForFunction(() => window.__teku); await pg.getByRole('button', { name: 'Continuar' }).click(); await pg.waitForSelector('.tl'); const q = await project(); ok(q.id === id && q.clips.length === 2, 'recuperado'); await sleep(800); const f = await save('rec'); ok(statSync(f).size > 1000, 'exporta depois de reabrir')
})
await test('duplicar, renomear, pacote .teku e excluir', async () => {
  await sel(null); await pg.getByLabel('Voltar', { exact: true }).click(); const menu = async (n, i) => { await pg.getByLabel(`Opções de ${n}`, { exact: true }).click(); await pg.locator('.menu button', { hasText: i }).click() }
  await menu('Teste J', 'Duplicar'); await menu('Teste J (cópia)', 'Renomear'); await pg.getByLabel('Nome', { exact: true }).fill('Renomeado'); await pg.getByRole('button', { name: 'Renomear' }).click(); await pg.getByText('Renomeado').waitFor()
  await sleep(300); await pg.getByLabel('Opções de Renomeado').click(); const f = await take(() => pg.locator('.menu button', { hasText: 'Exportar .teku' }).click(), 'pacote'); await pg.mouse.click(700, 5); await menu('Renomeado', 'Excluir'); await pg.getByRole('button', { name: 'Excluir projeto' }).click(); await sleep(500); ok(!(await pg.getByText('Renomeado', { exact: true }).count()), 'excluído')
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByRole('button', { name: 'Abrir arquivo .teku' }).click()]); await fc.setFiles(f); await pg.waitForSelector('.tl'); await sleep(500); const q = await project(); ok(q.name === 'Renomeado' && q.clips.length === 2, 'reimportado'); ok(!(await ev(() => __teku.st().missing.length)), 'mídias'); ok(statSync(await save('teku')).size > 1000, 'exporta')
})
/* ---------- versão 1.1 ---------- */
await test('máscaras: exportar e arrastar na prévia', async () => {
  await fresh('Teste M1'); await files(pad('Mídia'), ['foto.png']); await sel(null); await seek(0); await files(pad('Camada'), ['green.mp4']); let c = (await project()).clips.at(-1); await patch(c.id, 'c.tf.scale=1'); await sel(c.id); await tool('mask'); await pg.locator('.chips button', { hasText: 'Retângulo' }).click(); await patch(c.id, 'c.mask.feather=0')
  let f = await save('mascara'); ok(near(pixel(f, 1, 427, 240), [255, 0, 0], 40), 'dentro'); ok(near(pixel(f, 1, 40, 40), [0, 0, 0], 20), 'fora ' + pixel(f, 1, 40, 40)); ok(near(pixel(f, 1, 160, 240), [32, 96, 255], 25), 'fundo ' + pixel(f, 1, 160, 240))
  await patch(c.id, 'c.mask.invert=true'); f = await save('mascara-inv'); ok(near(pixel(f, 1, 40, 40), [0, 208, 64], 30), 'invertida fora'); ok(near(pixel(f, 1, 427, 240), [32, 96, 255], 25), 'invertida dentro')
  for (const t of ['ellipse', 'linear', 'band']) { await patch(c.id, `c.mask={type:'${t}',x:0,y:0,w:.5,h:.4,rot:0,feather:0,round:0,invert:false}`); const g = await save('mascara-' + t); ok(near(pixel(g, 1, 427, 470), [32, 96, 255], 25), t + ' ' + pixel(g, 1, 427, 470)); ok(!near(pixel(g, 1, 427, 200), [32, 96, 255], 25), t + ' centro') }
  await seek(1); await sel(c.id, 'mask'); await ev(() => __teku.st().set({ toasts: [] })); await sleep(400); const h = await pg.locator('.hud').boundingBox(); await pg.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await pg.mouse.down(); await pg.mouse.move(h.x + h.width / 2 + 60, h.y + h.height / 2, { steps: 5 }); await pg.mouse.up(); c = (await project()).clips.at(-1); ok(c.mask.x > .05 && c.tf.x === 0, 'arrastar ' + c.mask.x)
})
await test('exposição, curvas e LUT na exportação', async () => {
  await fresh('Teste M2'); await files(pad('Mídia'), ['foto.png']); const c = (await project()).clips[0]; await patch(c.id, 'c.dur=1'); const px = async n => pixel(await save(n), .5, 427, 240)
  await sel(c.id); await tool('color'); await pg.getByLabel('Exposição', { exact: true }).fill('0.5'); const e = await px('expo'); ok(e[1] > 125, 'exposição ' + e); await patch(c.id, 'c.adj.exposure=0')
  await sel(c.id); await tool('curves'); await pg.getByRole('radio', { name: 'Azul' }).click(); const b = await pg.locator('.curve').boundingBox(); await pg.mouse.move(b.x + b.width - 1, b.y + 1); await pg.mouse.down(); await pg.mouse.move(b.x + b.width - 1, b.y + b.height - 1, { steps: 5 }); await pg.mouse.up(); const k = await px('curva'); ok(k[2] < 40 && near([k[0], k[1]], [32, 96], 25), 'curva ' + k); await sel(c.id, 'curves'); await pg.getByRole('button', { name: 'Restaurar' }).click(); ok(!(await project()).clips[0].curves, 'restaurar')
  let t = 'LUT_3D_SIZE 2\n'; for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) t += `${1 - x} ${1 - y} ${1 - z}\n`; writeFileSync(join(M, 'negativo.cube'), t)
  await sel(c.id); await tool('lut'); await files(() => pg.getByRole('button', { name: 'Abrir arquivo .cube' }).click(), ['negativo.cube']); await pg.waitForFunction(() => __teku.st().project.clips[0].lut); const l = await px('lut'); ok(near(l, [223, 159, 0], 25), 'lut ' + l)
})
await test('LUT, máscara e marcadores sobrevivem ao pacote .teku', async () => {
  await ev(() => { __teku.player.seek(.5); __teku.actions.toggleMarker() }); await sleep(900); await sel(null); await pg.getByLabel('Voltar', { exact: true }).click(); await pg.getByLabel('Opções de Teste M2', { exact: true }).click(); const f = await take(() => pg.locator('.menu button', { hasText: 'Exportar .teku' }).click(), 'pacote11'); await pg.mouse.click(700, 5)
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByRole('button', { name: 'Abrir arquivo .teku' }).click()]); await fc.setFiles(f); await pg.waitForSelector('.tl'); await sleep(500); const q = await project(); ok(q.markers.length === 1 && q.luts[0].assetId === q.clips[0].lut.assetId, 'dados'); const x = pixel(await save('pacote-lut'), .5, 427, 240); ok(near(x, [223, 159, 0], 25), 'cor ' + x)
})
await test('biblioteca: importar sem inserir, adicionar e proteger mídia em uso', async () => {
  await fresh('Teste M3'); await files(() => pg.getByRole('button', { name: 'Importar para a biblioteca' }).click(), ['a.mp4', 'musica.mp3']); let q = await project(); ok(q.assets.length === 2 && !q.clips.length, 'só biblioteca')
  await pg.getByLabel('Adicionar a.mp4 na linha do tempo').click(); await sel(null); await seek(0); await pg.getByLabel('Adicionar musica.mp3 na linha do tempo').click(); q = await project(); ok(q.clips.length === 2 && q.clips[1].type === 'audio', 'adicionar'); ok(!(await pg.getByLabel('Tirar a.mp4 da biblioteca').count()), 'em uso')
  await pg.dragAndDrop('.lib li:first-child', '.tl', { targetPosition: { x: 900, y: 55 } }); ok((await project()).clips.length === 3, 'arrastar para a linha do tempo')
})
await test('marcadores, capítulos e histórico', async () => {
  await seek(2); await pg.keyboard.press('b'); await seek(4); await pg.keyboard.press('b'); await pg.getByRole('radio', { name: 'Marcadores' }).click(); await pg.getByLabel('Nome do marcador').first().fill('Tutorial'); ok((await ev(() => __teku.actions.chapters(__teku.st().project))) === '0:00 Início\n0:02 Tutorial\n0:04 Capítulo 2', 'capítulos'); await pg.locator('.tl').click({ position: { x: 700, y: 200 } }); await seek(0); await pg.keyboard.press('n'); ok(Math.abs(await ev(() => __teku.clock.t) - 2) < .01, 'próximo')
  await pg.getByRole('radio', { name: 'Histórico' }).click(); const n = (await project()).clips.length; await pg.getByRole('button', { name: 'Projeto aberto' }).click(); ok(!(await project()).clips.length, 'voltar tudo'); await pg.locator('.hist button').first().click(); ok((await project()).clips.length === n && (await project()).markers.length === 2, 'avançar tudo')
})
await test('atalho configurável, tema, escala e painéis lembrados', async () => {
  await pg.keyboard.press('?'); await pg.locator('[data-key=split]').click(); await pg.keyboard.press('m'); ok(await pg.getByText('já é usado').count(), 'conflito'); await pg.keyboard.press('x'); await pg.keyboard.press('Escape'); await sel(null); await seek(1); const n = (await project()).clips.length; await pg.keyboard.press('s'); ok((await project()).clips.length === n, 'tecla antiga'); await pg.keyboard.press('x'); ok((await project()).clips.length === n + 1, 'tecla nova')
  await sel(null); await ev(() => __teku.st().set({ sheet: 'prefs' })); await pg.getByRole('radio', { name: 'Claro' }).click(); await pg.getByLabel('Tamanho da interface (%)', { exact: true }).fill('1.2'); await pg.keyboard.press('Escape'); const w0 = (await pg.locator('.panel').boundingBox()).width, s = await pg.locator('.s-panel').boundingBox(); await pg.mouse.move(s.x + 5, s.y + 60); await pg.mouse.down(); await pg.mouse.move(s.x + 45, s.y + 60, { steps: 4 }); await pg.mouse.up(); const w1 = (await pg.locator('.panel').boundingBox()).width; ok(w1 < w0 - 25, `largura ${w0} ${w1}`); await shot('tema-claro')
  await sleep(700); await pg.reload(); await pg.waitForFunction(() => window.__teku); ok(await ev(() => document.documentElement.dataset.theme) === 'claro', 'tema'); await pg.getByRole('button', { name: 'Continuar' }).click(); await pg.waitForSelector('.tl'); ok(Math.abs((await pg.locator('.panel').boundingBox()).width - w1) < 2, 'painel')
  await ev(() => { localStorage.removeItem('teku-preferencias') }); await sleep(600); await pg.reload(); await pg.waitForFunction(() => window.__teku); await pg.getByRole('button', { name: 'Continuar' }).click(); await pg.waitForSelector('.tl')
})
await test('predefinições de exportação e qualidade do som', async () => {
  await fresh('Teste M4'); await files(pad('Mídia'), ['a.mp4']); await patch((await project()).clips[0].id, 'c.dur=1'); const f = await save('zap', { res: '720p', before: async d => { await d.getByRole('button', { name: 'WhatsApp' }).click() } }), i = probe(f); ok(i.streams.find(x => x.width)?.height === 720, 'resolução'); await pg.getByLabel('Exportar', { exact: true }).click(); await pg.getByRole('button', { name: 'TikTok, Reels e Shorts' }).click(); await pg.getByRole('button', { name: 'Mudar para 1080 × 1920' }).click(); ok((await project()).h === 1920, 'formato'); await pg.keyboard.press('Escape')
})
/* ---------- versão 1.2 ---------- */
const lufs = f => { const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return +/I:\s+(-?[\d.]+) LUFS(?![\s\S]*I:\s+-?[\d.]+ LUFS)/.exec(r)[1] }
await test('cortar silêncios: som, legendas e desfazer', async () => {
  await fresh('Teste S1'); await files(pad('Mídia'), ['pausas.mp4']); const c = (await project()).clips[0]; await sel(c.id); const raw = pcm(await save('pausas0', { format: 'wav' })); await sel(c.id); await tool('silence'); await pg.getByRole('button', { name: 'Procurar silêncios' }).click(); await sleep(200); await idle(); await pg.waitForFunction(() => __teku.st().preview); const pv = await ev(() => __teku.st().preview); ok(pv.ranges.length >= 2, 'trechos ' + JSON.stringify(pv)); await sleep(200); await shot('silencios')
  const long = pv.ranges.find(r => r[1] - r[0] > 2.5); ok(long, 'pausa longa ' + JSON.stringify(pv.ranges)); await ev(t => { __teku.player.seek(t); __teku.actions.addCaption() }, long[1] + 1); await sel(c.id, 'silence'); await sleep(200); await pg.getByRole('button', { name: 'Cortar silêncios' }).click()
  const q = await project(), main = q.clips.filter(x => x.type === 'video'), gone = pv.ranges.reduce((n, r) => n + r[1] - r[0], 0), d = main.reduce((n, x) => n + x.dur, 0); ok(Math.abs(d + gone - c.dur) < .05, `duração ${d} + ${gone} x ${c.dur}`); const cap = q.clips.find(x => x.caption), rem = pv.ranges.filter(r => r[1] <= long[1] + .01).reduce((n, r) => n + r[1] - r[0], 0); ok(Math.abs(cap.start - (long[1] + 1 - rem)) < .06, 'legenda ' + cap.start)
  const cutd = pcm(await save('pausas1', { format: 'wav' })), en = x => x.reduce((s, v) => s + v * v, 0), sil = pv.ranges.reduce((s, [a, b]) => s + en(raw.subarray(Math.round(a * 48000), Math.round(b * 48000))), 0); log.push(`      ${pv.ranges.length} pausas, -${gone.toFixed(1)} s; energia de fala perdida: ${(sil / en(raw) * 100).toFixed(2)}%`); ok(sil / en(raw) < .02, 'cortou fala'); ok(Math.abs(cutd.length / 48000 - d) < .05, 'arquivo'); await pg.keyboard.press('Control+z'); ok((await project()).clips.filter(x => x.type === 'video').length === 1, 'desfazer')
})
await test('melhorar voz e igualar volume', async () => {
  const c = (await project()).clips.find(x => x.type === 'video'), a = lufs(join(O, 'pausas0.wav')); await sel(c.id); await tool('voice'); await pg.getByRole('button', { name: 'Melhorar voz' }).click(); await sleep(300); await idle(); await sleep(200); await idle(); await pg.waitForFunction(() => __teku.st().project.clips.some(x => x.voice)); const f = await save('voz1', { format: 'wav' }), b = lufs(f); ok(b - a > 6 && b > -24 && b < -12, `volume ${a} → ${b}`)
  const x = pcm(f); ok(x.every(v => Math.abs(v) <= 1), 'estouro'); await sel(c.id, 'voice'); await pg.getByRole('radio', { name: 'Original' }).click(); ok(Math.abs(lufs(await save('voz0', { format: 'wav' })) - a) < .6, 'comparar com o original')
  await sel(c.id, 'voice'); await pg.getByRole('radio', { name: 'Tratada' }).click(); await sel(c.id, 'volume'); await pg.getByRole('button', { name: 'Igualar ao padrão' }).click(); await sleep(200); await idle(); const n = lufs(await save('voz2', { format: 'wav' })); log.push(`      volume percebido: ${a} → ${b} (voz) → ${n} LUFS (igualado)`); ok(Math.abs(n + 14) < 1.6, 'padrão ' + n)
})
await test('achar cenas, marcar e dividir', async () => {
  await fresh('Teste S2'); await files(pad('Mídia'), ['cenas.mp4']); const c = (await project()).clips[0]; await sel(c.id); await tool('scenes'); await pg.getByRole('button', { name: 'Procurar cenas' }).click(); await sleep(200); await idle(); await pg.waitForFunction(() => __teku.st().preview); const t = await ev(() => __teku.st().preview.cuts); ok(t.length === 2 && Math.abs(t[0] - 2) < .02 && Math.abs(t[1] - 3.5) < .02, 'cortes ' + t); await pg.getByRole('button', { name: 'Só marcar' }).click(); ok((await project()).markers.length === 2, 'marcadores'); await sel(c.id, 'scenes'); await pg.getByRole('button', { name: 'Dividir nas cenas' }).click(); ok((await project()).clips.map(x => +x.dur.toFixed(2)).join() === '2,1.5,2.5', 'partes')
})
await test('vários clipes: selecionar, mover, colar, duplicar e excluir', async () => {
  await ev(() => { __teku.player.seek(0); __teku.actions.addText('Um'); __teku.player.seek(1); __teku.actions.addEffect('blur', 'Desfoque', true); __teku.actions.select(null); __teku.player.seek(3) }); let q = await project(); const [t, e] = q.clips.slice(-2), loc = i => pg.locator(`[data-clip="${i}"]`), at = { position: { x: 30, y: 12 } }
  await loc(t.id).click(at); await loc(e.id).click({ ...at, modifiers: ['Control'] }); ok(await ev(() => __teku.st().multi.length) === 2 && await pg.getByText('2 clipes selecionados').count(), 'seleção')
  const b = await loc(t.id).boundingBox(); await pg.mouse.move(b.x + 40, b.y + 12); await pg.mouse.down(); await pg.mouse.move(b.x + 40 + 97, b.y + 12, { steps: 6 }); await pg.mouse.up(); q = await project(); const T1 = q.clips.find(x => x.id === t.id), E1 = q.clips.find(x => x.id === e.id); ok(T1.start > 1.2 && Math.abs(E1.start - T1.start - (e.start - t.start)) < 1e-6 && T1.trackId === t.trackId, `mover ${T1.start} ${E1.start}`); ok(await ev(() => __teku.st().multi.length) === 2, 'mantém seleção')
  await pg.keyboard.press('Control+c'); await seek(10); await pg.keyboard.press('Control+v'); ok((await project()).clips.length === q.clips.length + 2, 'colar'); await pg.keyboard.press('Control+d'); ok((await project()).clips.length === q.clips.length + 4, 'duplicar'); await pg.keyboard.press('Delete'); ok((await project()).clips.length === q.clips.length + 2, 'excluir')
  await sel(null); await pg.getByLabel('Selecionar vários clipes').click(); for (const x of q.clips.slice(1, 3)) await loc(x.id).click({ position: { x: 30, y: 30 } }); await pg.locator('.seg button', { hasText: '2x' }).click(); q = await project(); ok(q.clips.slice(0, 3).map(x => +x.dur.toFixed(2)).join() === '2,0.75,1.25', 'velocidade ' + q.clips.slice(0, 3).map(x => x.dur)); const g = await loc(q.clips[2].id).boundingBox(); await pg.mouse.move(g.x + 30, g.y + 30); await pg.mouse.down(); await pg.mouse.move(g.x - 300, g.y + 30, { steps: 8 }); await pg.mouse.up(); const o = (await project()).clips.slice(0, 3).map(x => x.id); ok(o.join() === [q.clips[1], q.clips[2], q.clips[0]].map(x => x.id).join(), 'bloco'); await pg.keyboard.press('Escape'); await pg.keyboard.press('Control+a'); ok(await ev(() => __teku.st().multi.length === __teku.st().project.clips.length), 'tudo'); await shot('grupo'); await pg.keyboard.press('Escape'); ok(!(await ev(() => __teku.st().picking || __teku.st().multi.length)), 'sair'); ok(statSync(await save('grupo')).size > 1000, 'exportar')
})
/** Compara a silhueta do vídeo exportado (fundo pintado de verde puro) com a máscara exata: interseção sobre união. */
const silhouette = (f, t) => { const b = ff('-i', f, '-vf', `select=gte(t\\,${t - .001}),scale=320:180`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'), o = []; for (let i = 0; i < b.length; i += 3) o.push(!(b[i + 1] > 150 && b[i] < 90 && b[i + 2] < 90)); return o }
const truth = t => { const b = ff('-i', join(M, 'pessoa-mascara.mp4'), '-vf', `select=gte(t\\,${t - .001}),scale=320:180`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'); return [...b].map(v => v > 128) }
const iou = (a, b) => { let i = 0, u = 0; a.forEach((v, k) => { if (v && b[k]) i++; if (v || b[k]) u++ }); return i / u }
await test('remover fundo: pessoa em movimento, sem tela verde', async () => {
  await fresh('Teste F1'); await files(pad('Mídia'), ['pessoa.mp4']); const c = (await project()).clips[0]; await sel(c.id); await tool('matte'); await pg.getByRole('radio', { name: 'Rápida' }).click(); const t0 = Date.now(); await pg.getByRole('button', { name: 'Remover fundo' }).click(); await sleep(400); await idle(600000); await pg.waitForFunction(() => __teku.st().project.clips[0].matte)
  let q = await project(); const m = q.assets.find(x => x.matteOf); ok(m.matteOf.kind === 'pessoa', 'detectou ' + m.matteOf.kind); ok(q.clips[0].matte.on, 'ligado'); const took = (Date.now() - t0) / 1000; await seek(1); await ev(() => __teku.player.settle()); await sleep(300); await shot('fundo-pessoa')
  await pg.getByRole('radio', { name: 'Cor', exact: true }).click(); await patch(c.id, "c.matte.color='#00ff00'"); const f = await save('fundo'), r = [.4, 1, 1.63, 2.5, 3.4].map(t => iou(silhouette(f, t), truth(t))); log.push(`      recorte de pessoa: acerto de ${r.map(x => (x * 100).toFixed(1) + '%').join(', ')} em ${took.toFixed(0)} s (${(m.size / 1024).toFixed(0)} KB)`); ok(Math.min(...r) > .9, 'precisão ' + r.map(x => x.toFixed(3)))
})
await test('recorte continua certo depois de dividir, acelerar, usar curva, salvar e reabrir', async () => {
  const id = (await project()).clips[0].id; await seek(1.5); await sel(id); await pg.keyboard.press('s'); let cs = (await project()).clips; ok(cs.length === 2 && cs[1].matte.assetId === cs[0].matte.assetId, 'dividir'); await ev(i => __teku.commit(p => { const c = p.clips.find(c => c.id === i); c.speed = 2; c.dur /= 2; }), cs[1].id); await sleep(800); await pg.reload(); await pg.waitForFunction(() => window.__teku); await pg.getByRole('button', { name: 'Continuar' }).click(); await pg.waitForSelector('.tl')
  const f = await save('fundo2'), r = [[.8, .8], [1.8, 2.1], [2.4, 3.3]].map(([o, s]) => iou(silhouette(f, o), truth(s))); ok(Math.min(...r) > .9, 'precisão ' + r.map(x => x.toFixed(3)))
  await sel(cs[0].id, 'matte'); await pg.getByRole('radio', { name: 'Original' }).click(); ok(silhouette(await save('fundo3'), .8).every(Boolean), 'comparar com o original')
})
await test('remover fundo: objeto em foto, fundo transparente, desfocado e preto e branco', async () => {
  await fresh('Teste F2'); await files(pad('Mídia'), ['foto.png']); await sel(null); await seek(0); await files(pad('Camada'), ['../objeto.jpg']); let c = (await project()).clips.at(-1); await sel(c.id); await ev(() => __teku.actions.transform({ scale: 1 })); await tool('matte'); await pg.getByRole('button', { name: 'Remover fundo' }).click(); await sleep(400); await idle(300000); await pg.waitForFunction(() => __teku.st().project.clips.at(-1).matte); const q = await project(); ok(q.assets.at(-1).matteOf.kind === 'objeto', 'detectou ' + q.assets.at(-1).matteOf.kind)
  const px = () => ev(async () => { __teku.player.seek(1); await __teku.player.settle(); const c = document.querySelector('#preview'), g = new OffscreenCanvas(64, 36).getContext('2d'); g.drawImage(c, 0, 0, 64, 36); return [[13, 33], [34, 11], [13, 5]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)) }); let v = await px(); ok(near(v[0], [32, 96, 255], 30) && near(v[2], [32, 96, 255], 30), 'fundo aparece ' + JSON.stringify(v)); ok(v[1][0] > v[1][2] + 20, 'xícara fica ' + JSON.stringify(v)); await shot('fundo-objeto')
  await pg.getByRole('radio', { name: 'Preto e branco' }).click(); v = await px(); ok(Math.max(...v[0]) - Math.min(...v[0]) < 12 && Math.max(...v[1]) - Math.min(...v[1]) > 25, 'preto e branco ' + JSON.stringify(v)); await pg.getByRole('radio', { name: 'Desfocado' }).click(); v = await px(); ok(v[0][0] > v[0][2] + 20 && !near(v[0], [32, 96, 255], 30), 'desfocado ' + JSON.stringify(v)); await shot('fundo-desfocado'); await pg.getByRole('button', { name: 'Desfazer recorte' }).click(); ok(!(await project()).clips.at(-1).matte, 'desfazer')
})
await test('cancelar o recorte não deixa sobras', async () => {
  await fresh('Teste F3'); await files(pad('Mídia'), ['pessoa.mp4']); const c = (await project()).clips[0]; await sel(c.id); await tool('matte'); await pg.getByRole('button', { name: 'Remover fundo' }).click(); await sleep(2500); await pg.locator('.job').getByRole('button', { name: 'Cancelar' }).click(); await pg.waitForFunction(() => !__teku.st().job); const q = await project(); ok(!q.clips[0].matte && q.assets.length === 1, 'sobras')
})
await test('ritmo: achar a batida e encaixar os cortes', async () => {
  await fresh('Teste R1'); await files(pad('Mídia'), ['a.mp4', 'foto.png', 'b.mp4']); await sel(null); await seek(0); await files(pad('Áudio'), ['batida.mp3']); const m = (await project()).clips.at(-1); await sel(m.id); await tool('beat'); await pg.getByRole('button', { name: 'Encontrar batidas' }).click(); await sleep(300); await idle(); await pg.waitForFunction(() => __teku.st().project.assets.some(a => a.beats)); let q = await project(); const b = q.assets.find(a => a.beats).beats, P = 60 / 124; ok(Math.abs(b.bpm - 124) < .6, 'andamento ' + b.bpm)
  const err = b.times.slice(1, -1).map(t => { const x = (t - .37) / P; return Math.abs(x - Math.round(x)) * P }), top = Math.max(...err); log.push(`      batida: ${b.bpm} por minuto, erro máximo de ${(top * 1000).toFixed(0)} ms`); ok(top < .03, 'erro ' + top); ok(Math.round((b.times[b.down] - .37) / P) % 4 === 0, 'batida forte'); await shot('ritmo')
  const on = t => b.times.some(x => Math.abs(x - t) < .002); await pg.getByRole('button', { name: 'Encaixar cortes' }).click(); q = await project(); let cs = q.clips.slice(0, 3); ok(cs.every(c => on(c.start + c.dur)) && Math.abs(cs[0].dur - 6) < .4, 'cortes ' + cs.map(c => c.start + c.dur)); ok(q.clips.at(-1).start === 0, 'música parada'); await pg.getByRole('radio', { name: '2', exact: true }).click(); await pg.getByRole('button', { name: 'Montar com 2 batidas' }).click(); cs = (await project()).clips.slice(0, 3); ok(Math.abs(cs[1].dur - 2 * P) < .02 && Math.abs(cs[2].dur - 2 * P) < .02, 'montagem ' + cs.map(c => c.dur))
  await pg.getByRole('button', { name: 'Flash' }).click(); await pg.getByRole('button', { name: 'Adicionar efeito' }).click(); await ev(() => __teku.player.pause()); q = await project(); const e = q.clips.find(c => c.type === 'effect'); ok(e.effect.beats.length >= 4, 'efeito'); const f = await save('ritmo', { fps: 30 }), lum = t => { const [r, g, z] = pixel(f, t, 600, 240); return r + g + z }, k = cs[1].start, near0 = lum(Math.ceil(k * 30) / 30 + .001), later = lum(k + .4); ok(near0 > later + 60, `clarão na batida ${near0} ${later}`)
})
await test('curva de velocidade: painel, exportação e som', async () => {
  await fresh('Teste R2'); await files(pad('Mídia'), ['a.mp4']); let c = (await project()).clips[0]; await sel(c.id); await tool('speed'); await pg.getByRole('radio', { name: 'Curva' }).click(); await pg.getByRole('button', { name: 'Bala' }).click(); await ev(() => __teku.player.pause()); c = (await project()).clips[0]; ok(c.ramp.length === 6 && c.dur > 7 && Math.abs(c.dur * c.speed - 6) < .001, 'duração ' + c.dur); await shot('curva')
  await pg.locator('.ramp').scrollIntoViewIfNeeded(); await sleep(150); const g = await pg.locator('.ramp').boundingBox(); await pg.mouse.move(g.x + g.width * .5, g.y + g.height * .5); await pg.mouse.down(); await pg.mouse.move(g.x + g.width * .5, g.y + g.height * .3, { steps: 4 }); await pg.mouse.up(); const d = (await project()).clips[0]; ok(d.ramp.length === 7 && d.dur < c.dur, 'arrastar ' + d.dur); await pg.keyboard.press('Control+z'); if ((await project()).clips[0].ramp.length !== 6) await pg.keyboard.press('Control+z'); c = (await project()).clips[0]; ok(c.ramp.length === 6, 'desfazer')
  const play = await ev(async () => { const P = __teku.player; P.seek(2.2); await P.play(); for (let i = 0; i < 100 && P.time < 2.5; i++) await new Promise(r => setTimeout(r, 50)); const a = P.time, n = performance.now(); await new Promise(r => setTimeout(r, 1500)); const v = (P.time - a) / (performance.now() - n) * 1000; P.pause(); return v }); ok(Math.abs(play - 1) < .15, 'reprodução ' + play)
  const f = await save('curva'), i = probe(f); ok(Math.abs(+i.format.duration - c.dur) < .1, 'exportado ' + i.format.duration); const x = pcm(f); ok(Math.abs(freq(x.slice(48000, 1.6 * 48000)) - 440) < 8 && Math.abs(freq(x.slice(3.3 * 48000, 4.2 * 48000)) - 440) < 14, 'tom mantido ' + freq(x.slice(3.3 * 48000, 4.2 * 48000)))
  // a imagem em cada instante é a do segundo previsto pela curva
  const want = [1, 3.6, c.dur - 1], src = await ev(([i, ts]) => { const c = __teku.st().project.clips.find(c => c.id === i); return ts.map(t => { let s = c.in, dt = 1e-4; for (let k = 0; k < t / dt; k++) { let v = c.ramp.at(-1)[1]; if (s <= c.ramp[0][0]) v = c.ramp[0][1]; else for (let j = 1; j < c.ramp.length; j++) if (s <= c.ramp[j][0]) { const [a, u] = c.ramp[j - 1], [b, w] = c.ramp[j]; v = u + (w - u) * (s - a) / (b - a); break } s += v * dt } return s }) }, [c.id, want])
  const frame = (f, t) => ff('-ss', String(Math.max(0, t)), '-i', f, '-vf', 'scale=214:120', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'), dif = (a, b) => { let s = 0; for (let k = 214; k < a.length; k++) s += Math.min(60, Math.abs(a[k] - a[k - 214] - b[k] + b[k - 214])); return s / a.length }; for (const [k, t] of want.entries()) { const e = frame(f, t), z = [-.6, -.3, 0, .3, .6].map(o => dif(e, frame(join(M, 'a.mp4'), src[k] + o))); ok(z[2] === Math.min(...z), `quadro em ${t}: ${z.map(v => v.toFixed(1))}`) }
})
if (target === 'web') await test('no celular, os painéis novos não empurram a tela', async () => {
  await pg.setViewportSize({ width: 412, height: 880 }); const id = (await project()).clips[0].id, bad = []
  for (const t of ['speed', 'matte', 'beat', 'volume', 'color']) { await sel(id, t); await sleep(200); const r = await ev(() => { document.documentElement.scrollTop = 200; const p = document.querySelector('.panel-b'), y = document.documentElement.scrollTop; document.documentElement.scrollTop = 0; return [y, p.scrollWidth - p.clientWidth, p.clientHeight] }); if (r[0] || r[1] > 1 || r[2] < 150) bad.push(t + ' ' + r) } await pg.setViewportSize({ width: 1366, height: 768 }); ok(!bad.length, bad.join(', '))
})
await test('velocidade na batida pela música do projeto', async () => {
  await sel(null); await seek(0); await files(pad('Áudio'), ['batida.mp3']); await ev(() => __teku.actions.detectBeats(__teku.st().project.clips.at(-1).id)); await idle(); let c = (await project()).clips[0]; const d = c.dur; await sel(c.id, 'speed'); await pg.getByRole('button', { name: 'Acelerar nas' }).click(); await ev(() => __teku.player.pause()); c = (await project()).clips[0]; ok(Math.abs(c.dur - d) < 1e-6 && c.ramp.length > 20, `curva ${c.dur} ${d} ${c.ramp.length}`); ok(statSync(await save('velocity')).size > 1000, 'exportar')
})
await test('fontes: categorias, busca, prévia, peso e exportação', async () => {
  await fresh('Teste L1'); await files(pad('Mídia'), ['foto.png']); await ev(() => __teku.actions.addText('Ação já! Você é 10')); const id = (await project()).clips.at(-1).id; await sel(id); await tool('font'); const tabs = await pg.locator('.panel .seg').first().getByRole('radio').allTextContents(); ok(tabs.join().includes('Legendas,Impacto,Modernas,Profissionais,Divertidas,Manuscritas,Jogos'), tabs.join())
  await pg.getByRole('radio', { name: 'Legendas' }).click(); ok((await pg.locator('[data-font=Montserrat] b').textContent()).startsWith('Ação já!'), 'prévia com o texto'); await sleep(500); await shot('fontes'); await pg.locator('[data-font=Montserrat]').click(); const cv = async w => { await pg.getByRole('radiogroup', { name: 'Peso' }).locator('button', { hasText: String(w) }).click(); await sleep(150); return ev(async () => { await new Promise(r => setTimeout(r, 200)); await __teku.player.settle(); const c = document.querySelector('#preview'), g = new OffscreenCanvas(160, 90).getContext('2d'); g.drawImage(c, 0, 0, 160, 90); const d = g.getImageData(0, 0, 160, 90).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += Math.max(0, d[i] - 40); return n }) }; const thin = await cv(100), fat = await cv(900); ok(fat > thin * 1.7, `peso muda o desenho ${thin} ${fat}`)
  await pg.getByLabel('Procurar fonte').fill('bebas'); ok(await pg.locator('.fontg button').count() === 1, 'busca'); await pg.locator('.fontg button').click(); ok((await project()).clips.at(-1).style.font === 'Bebas Neue', 'aplicar'); await pg.getByLabel('Procurar fonte').fill('')
  const bad = await ev(async () => { const out = [], g = new OffscreenCanvas(900, 120).getContext('2d'), draw = f => { g.clearRect(0, 0, 900, 120); g.font = f; g.fillText('Ação já! Você é 10', 10, 80); const d = g.getImageData(0, 0, 900, 120).data; let h = 0; for (let i = 3; i < d.length; i += 4) h = (h * 31 + d[i]) | 0; return h }, base = draw('48px sans-serif'), seen = new Map(); const l = [...document.fonts].map(f => [f.family.replace(/"/g, ''), f.weight.split(' ').at(-1)]); for (const [f, w] of l) { await document.fonts.load(`${w} 48px "${f}"`, 'Ação'); const h = draw(`${w} 48px "${f}", sans-serif`); if (h === base) out.push(f + ' não carregou'); seen.set(f, h) } if (new Set(seen.values()).size < 87) out.push('repetidas ' + new Set(seen.values()).size); return out }); ok(!bad.length, bad.join()); ok(statSync(await save('fontes')).size > 1000, 'exportar')
  ok(await ev(async () => { const t = await (await fetch('/licencas.txt')).text(); return ['Montserrat', 'Anton', 'MODNet', 'SIL OPEN FONT LICENSE', 'Apache License'].every(x => t.includes(x)) }), 'licenças')
})
await test('botão + entre clipes abre a galeria de transições', async () => {
  await fresh('Teste T1'); await files(pad('Mídia'), ['a.mp4', 'foto.png']); await sel(null); await seek(6); await ev(() => __teku.st().set({ pps: 60, toasts: [] })); await sleep(900)
  const b = await pg.locator('.tl-plus').boundingBox(); await pg.mouse.click(b.x + b.width / 2, b.y + b.height + 7); await pg.waitForSelector('.trans'); const n = await pg.locator('[data-trans]').count(); ok(n === 27, 'cartões ' + n)
  await sleep(700); const shots = async () => ev(() => [...document.querySelectorAll('.trans canvas')].slice(0, 6).map(c => { const d = c.getContext('2d').getImageData(0, 0, 160, 90).data; let s = 0; for (let i = 0; i < d.length; i += 40) s += d[i] * (i % 7 + 1); return s })); const A = await shots(); let moved = 0; for (let i = 0; i < 12 && !moved; i++) { await sleep(150); const B = await shots(); moved = A.filter((v, i) => v !== B[i]).length } ok(A.filter(v => v > 0).length >= 5 && moved > 0, 'animação ' + A); await shot('galeria')
  await pg.getByRole('radio', { name: 'Formas' }).click(); await pg.locator('[data-trans=doors]').click(); let c = (await project()).clips[1]; ok(c.trans.type === 'doors' && Math.abs(c.start - 5.2) < .01, 'aplicada ' + JSON.stringify(c.trans)); ok(await ev(() => __teku.player.playing), 'mostra na prévia'); await ev(() => __teku.player.pause())
  await pg.getByLabel('Duração (s)', { exact: true }).fill('1.5'); c = (await project()).clips[1]; ok(Math.abs(c.trans.dur - 1.5) < .01, 'duração'); const f = await save('portas'); ok(near(pixel(f, 5.25, 427, 240), [32, 96, 255], 25), 'centro aberto ' + pixel(f, 5.25, 427, 240)); ok(Math.abs(+probe(f).format.duration - 8.5) < .1, 'tempo total')
  await pg.locator('.tl-plus').click(); await pg.locator('[data-trans=none]').click(); ok(!(await project()).clips[1].trans, 'remover')
  await pg.setViewportSize({ width: 412, height: 880 }); await sleep(500); const s = await pg.locator('.stage').boundingBox(), g = await pg.locator('.trans').boundingBox(); ok(s.height > 150 && g.width < 412, 'celular ' + JSON.stringify([s, g])); await shot('galeria-celular'); await pg.setViewportSize({ width: 1366, height: 768 })
})
await test('aparar junto à emenda continua possível com o + na tela', async () => {
  const c = (await project()).clips[0]; await ev(() => __teku.st().set({ pps: 60, toasts: [] })); await seek(6); await sel(c.id); await sleep(300); for (const dy of [12, 31]) { const d0 = (await project()).clips[0].dur, h = await pg.locator('.tl-clip.on [data-edge=r]').boundingBox(); await pg.mouse.move(h.x + 5, h.y + dy); await pg.mouse.down(); await pg.mouse.move(h.x - 25, h.y + dy, { steps: 5 }); await pg.mouse.up(); ok((await project()).clips[0].dur < d0 - .3, `altura ${dy}`) } await pg.keyboard.press('Control+z'); await pg.keyboard.press('Control+z'); ok(Math.abs((await project()).clips[0].dur - 6) < .01, 'desfazer')
})
await test('transições começam no primeiro clipe e terminam no segundo', async () => {
  const bad = await ev(async () => {
    const S = __teku, id = S.st().project.clips[1].id, cv = document.querySelector('#preview'), g = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true }), grab = async t => { S.player.seek(t); await S.player.settle(3000); g.drawImage(cv, 0, 0, 32, 18); return g.getImageData(0, 0, 32, 18).data }, diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length }, out = []
    const B = Uint8ClampedArray.from(await grab(7.5))
    for (const t of ['fade', 'black', 'white', 'blur', 'flash', 'slideL', 'slideR', 'slideU', 'slideD', 'whip', 'zoom', 'spin', 'shake', 'wipe', 'diag', 'doors', 'clock', 'circle', 'diamond', 'heart', 'blinds', 'glitch', 'pixel', 'ripple', 'leak', 'burn']) {
      S.commit(p => { const c = p.clips.find(c => c.id === id); c.trans = { type: t, dur: 1 }; c.start = 5 }); const m = Uint8ClampedArray.from(await grab(5.5)), z = Uint8ClampedArray.from(await grab(5.995)), a = Uint8ClampedArray.from(await grab(5.001)); S.commit(p => { const c = p.clips.find(c => c.id === id); c.trans.type = 'fade' }); const a0 = await grab(5.001)
      if (diff(a, a0) > 6) out.push(t + ' início ' + diff(a, a0).toFixed(1)); if (diff(z, B) > 6) out.push(t + ' fim ' + diff(z, B).toFixed(1)); if (diff(m, a) < 1) out.push(t + ' parada')
    }
    return out
  }); ok(!bad.length, bad.join(', '))
})
if (target === 'web') await test('janelas cabem em celulares e telas pequenas', async () => {
  await ev(() => __teku.actions.addCaption()); await sel(null); const cut = []
  for (const [w, h] of [[640, 340], [800, 360], [915, 412], [360, 640], [390, 844], [1008, 640]]) for (const s of ['export', 'captions', 'settings', 'prefs', 'record', 'side', 'effect', 'about']) {
    await pg.setViewportSize({ width: w, height: h }); await ev(s => __teku.st().set({ sheet: s }), s); await sleep(120)
    const r = await ev(async () => { await Promise.all(document.getAnimations().map(a => a.finished.catch(() => 0))); const m = document.querySelector('.modal'), b = m.getBoundingClientRect(), f = m.querySelector('footer .main')?.getBoundingClientRect(), x = m.querySelector('header .ic').getBoundingClientRect(), y = m.querySelector('.modal-b'); return b.top >= 0 && b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1 && x.top >= 0 && (!f || f.bottom <= innerHeight) && y.scrollWidth <= y.clientWidth + 1 })
    if (!r) cut.push(`${s} ${w}x${h}`)
  }
  await ev(() => __teku.st().set({ sheet: null })); await pg.setViewportSize({ width: 1366, height: 768 }); ok(!cut.length, cut.join(', '))
})
await test('projeto da versão 1.0 abre e exporta', async () => {
  await ev(() => __teku.commit(p => { delete p.markers; delete p.luts; for (const c of p.clips) { delete c.mask; delete c.curves; delete c.lut; delete c.adj.exposure } })); await sleep(900); await pg.reload(); await pg.waitForFunction(() => window.__teku); await pg.getByRole('button', { name: 'Continuar' }).click(); await pg.waitForSelector('.tl'); ok(statSync(await save('v10')).size > 1000, 'exportar')
})
if (target !== 'web') await test('converter AVI antigo', async () => { ff('-i', join(M, 'a.mp4'), '-t', '2', '-c:v', 'mpeg4', '-c:a', 'mp2', join(M, 'velho.avi')); await fresh('Teste K'); await files(pad('Mídia'), ['velho.avi']); const c = (await project()).clips[0]; ok(c && Math.abs(c.dur - 2) < .15, 'convertido ' + c?.dur + ' ' + await ev(() => __teku.st().toasts.map(t => t.text).join())) })
if (ia) await test('legendas automáticas em português', async () => {
  await fresh('Teste IA'); await files(pad('Mídia'), ['fala.mp4']); await sel((await project()).clips[0].id); await tool('cap'); await shot('ia-dialogo'); await pg.getByRole('button', { name: 'Gerar legendas' }).click(); await sleep(300); await idle(600000); const q = (await project()).clips.filter(c => c.caption), t = q.map(c => c.text).join(' '); log.push(`      transcrição: ${q.map(c => `[${c.start.toFixed(2)}-${(c.start + c.dur).toFixed(2)}] ${c.text}`).join(' | ')}`)
  ok(q.length >= 2, 'legendas'); ok(q.every(c => c.words?.length), 'tempo por palavra'); ok(q[0].start > .6 && q[0].start < 1.8, 'início ' + q[0].start); ok(/v[ií]deo/i.test(t) && /celular/i.test(t), t); await seek(q[0].start + .3); await sleep(600); await shot('ia-legendas'); const f = await save('legendado'); ok(statSync(f).size > 1000, 'incorporada')
})
await shot('final')
log.push(`\n${pass} aprovados, ${fails.length} com falha${errs.length ? `\nErros no console: ${[...new Set(errs)].join('\n  ')}` : ''}`); console.log(log.slice(-1)[0]); writeFileSync(join(O, 'relatorio.txt'), log.join('\n'))
await Promise.race([app?.close() ?? browser?.close(), sleep(5000)]); exe?.kill(); if (srv) try { process.kill(-srv.pid) } catch { /* fim */ }
process.exit(fails.length ? 1 : 0)
