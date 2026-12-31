const { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, protocol, session, shell } = require('electron')
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path'), { spawn } = require('node:child_process'), { Readable } = require('node:stream')

app.setName('TEKU EDITOR')
// pasta fixa: atualizações e reinstalações mantêm os projetos
app.setPath('userData', process.env.TEKU_DATA || path.join(app.getPath('appData'), 'TEKU EDITOR'))
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCEncoderSupport')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'teku', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true } }])
if (!process.env.TEKU_DATA && !app.requestSingleInstanceLock()) app.quit()

const media = path.join(app.getPath('userData'), 'media'), dist = path.join(__dirname, '..', 'dist')
const models = app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(__dirname, '..', 'public', 'models')
const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg', packed = path.join(process.resourcesPath, exe)
const ffmpeg = fs.existsSync(packed) ? packed : exe
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', wasm: 'application/wasm', json: 'application/json', woff2: 'font/woff2', woff: 'font/woff', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' }
const PLAYABLE = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpe?g|ts|mts|m2ts|3gp|ogv|mp3|wav|m4a|aac|og[ga]|opus|flac|wma|aiff?|png|jpe?g|webp|gif|bmp|avif|svg)$/i
const BASE = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' }
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self' blob: data: https://huggingface.co https://*.huggingface.co https://*.hf.co"
const inside = (root, p) => { const r = path.resolve(root, '.' + path.sep + p); return r === root || r.startsWith(root + path.sep) ? r : null }

async function serve(req) {
  const u = new URL(req.url), p = decodeURIComponent(u.pathname)
  let file
  if (u.pathname.startsWith('/__media/app/')) file = path.join(media, path.basename(p))
  else if (u.pathname.startsWith('/__media/path/')) { file = p.slice('/__media/path/'.length); if (!path.isAbsolute(file) || !PLAYABLE.test(file)) return new Response('', { status: 403 }) }
  else if (p.startsWith('/models/')) file = inside(models, p.slice(8))
  else file = inside(dist, p === '/' ? 'index.html' : p.slice(1))
  const st = file && await fsp.stat(file).catch(() => null)
  if (!st || !st.isFile()) return new Response('', { status: 404, headers: BASE })
  const ext = path.extname(file).slice(1).toLowerCase(), h = { ...BASE, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }
  if (ext === 'html') h['Content-Security-Policy'] = CSP
  let a = 0, b = st.size - 1, status = 200
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '')
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]) } else a = Math.max(0, st.size - +m[2])
    if (a > b) return new Response('', { status: 416, headers: { ...h, 'Content-Range': `bytes */${st.size}` } })
    status = 206; h['Content-Range'] = `bytes ${a}-${b}/${st.size}`
  }
  h['Content-Length'] = String(Math.max(0, b - a + 1))
  if (req.method === 'HEAD' || !st.size) return new Response(null, { status, headers: h })
  const s = fs.createReadStream(file, { start: a, end: b, highWaterMark: 1 << 18 }); s.on('error', () => {})
  return new Response(Readable.toWeb(s), { status, headers: h })
}

/* ---------- gravação de arquivos: sempre em .parcial, renomeado só no fim ---------- */
const open = new Map(); let seq = 0
async function begin(target) { const tmp = target + '.parcial', fh = await fsp.open(tmp, 'w'), id = ++seq; open.set(id, { fh, tmp, target }); return id }
const safe = n => path.join(media, path.basename(String(n)))
ipcMain.handle('media-open', (_e, n) => begin(safe(n)))
ipcMain.handle('write', async (_e, id, data, pos) => { const f = open.get(id); if (!f) throw new Error('Arquivo fechado'); const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); let o = 0; while (o < b.length) o += (await f.fh.write(b, o, b.length - o, pos + o)).bytesWritten })
ipcMain.handle('reset', async (_e, id) => { const f = open.get(id); if (!f) throw new Error('Arquivo fechado'); await f.fh.truncate(0) })
ipcMain.handle('close', async (_e, id, keep) => { const f = open.get(id); if (!f) return; open.delete(id); await f.fh.close(); if (keep) await fsp.rename(f.tmp, f.target); else await fsp.rm(f.tmp, { force: true }) })
ipcMain.handle('media-delete', (_e, n) => fsp.rm(safe(n), { force: true }))
ipcMain.handle('media-list', () => fsp.readdir(media))
ipcMain.handle('stat', async (_e, p) => { const s = await fsp.stat(p).catch(() => null); return s && s.isFile() ? { size: s.size } : null })
// arquivo ao lado de um vídeo que a pessoa acabou de salvar: só vale para caminhos escolhidos por ela nesta sessão
const exported = new Set()
ipcMain.handle('export-beside', async (_e, p, ext) => exported.has(p) && ext === 'srt' ? begin(p.replace(/\.[^.\\/]+$/, '') + '.srt') : null)
ipcMain.handle('export-open', async (_e, name, ext) => {
  let file
  if (process.env.TEKU_EXPORT_DIR) file = path.join(process.env.TEKU_EXPORT_DIR, `${name}.${ext}`)
  else {
    const dir = app.getPath(['mp4', 'mov', 'webm'].includes(ext) ? 'videos' : ['mp3', 'm4a', 'wav'].includes(ext) ? 'music' : ext === 'png' ? 'pictures' : 'documents')
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(dir, `${name}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    if (r.canceled || !r.filePath) return null
    file = r.filePath.toLowerCase().endsWith('.' + ext) ? r.filePath : `${r.filePath}.${ext}`
  }
  exported.add(file)
  return { id: await begin(file), path: file }
})
ipcMain.handle('relink', async (_e, name) => { const r = process.env.TEKU_RELINK ? { filePaths: [process.env.TEKU_RELINK] } : await dialog.showOpenDialog(win, { title: `Localizar ${name}`, properties: ['openFile'] }); if (r.canceled) return null; return { path: r.filePaths[0], size: (await fsp.stat(r.filePaths[0])).size } })
ipcMain.handle('reveal', (_e, p) => shell.showItemInFolder(p))

let job = null
ipcMain.handle('transcode', (e, src, out) => new Promise(res => {
  const to = safe(out); let log = ''
  job = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-i', path.isAbsolute(src) ? src : safe(src), '-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-g', '60', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-progress', 'pipe:1', to], { windowsHide: true })
  job.stdout.on('data', d => { const m = /out_time_(?:us|ms)=(\d+)/.exec(String(d)); if (m && !e.sender.isDestroyed()) e.sender.send('transcode', +m[1] / 1e6) })
  job.stderr.on('data', d => { log = (log + d).slice(-2000) })
  const end = (ok, error) => { job = null; if (!ok) fs.rm(to, { force: true }, () => {}); res({ ok, error }) }
  job.on('error', x => end(false, x.message)); job.on('close', c => end(c === 0, log))
}))
ipcMain.handle('transcode-cancel', () => { job?.kill() })
let busy = false, blocker = 0
ipcMain.handle('busy', (_e, on) => { busy = !!on; if (on && !blocker) blocker = powerSaveBlocker.start('prevent-app-suspension'); else if (!on && blocker) { powerSaveBlocker.stop(blocker); blocker = 0 } if (!on) win?.setProgressBar(-1) })

let win = null
async function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 860, minWidth: 820, minHeight: 520, backgroundColor: '#080a16', show: false, autoHideMenuBar: true, title: 'TEKU EDITOR', icon: path.join(dist, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false } })
  win.removeMenu(); win.once('ready-to-show', () => { win.show(); if (!process.env.TEKU_DATA) win.maximize() })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('teku://app/')) e.preventDefault() })
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') win?.reload() })
  if (process.env.TEKU_DEBUG) win.webContents.on('console-message', d => console.log('[tela]', d.message))
  let leaving = false
  win.on('close', async e => {
    if (leaving) return
    e.preventDefault()
    if (busy && dialog.showMessageBoxSync(win, { type: 'warning', message: 'Uma tarefa ainda está em andamento.', detail: 'Se fechar agora, ela será cancelada. O projeto está salvo.', buttons: ['Continuar no editor', 'Fechar assim mesmo'], defaultId: 0, cancelId: 0 }) === 0) return
    leaving = true
    await Promise.race([win.webContents.executeJavaScript('window.__teku?.flush()').catch(() => {}), new Promise(r => setTimeout(r, 3000))])
    job?.kill(); win?.destroy()
  })
  win.on('closed', () => { win = null })
  await win.loadURL('teku://app/')
}
app.whenReady().then(async () => {
  await fsp.mkdir(media, { recursive: true })
  protocol.handle('teku', r => serve(r).catch(x => new Response(String(x), { status: 500 })))
  const ok = (_w, perm, cb) => cb(['media', 'clipboard-sanitized-write', 'persistent-storage', 'screen-wake-lock'].includes(perm))
  session.defaultSession.setPermissionRequestHandler(ok); session.defaultSession.setPermissionCheckHandler((_w, perm) => ['media', 'persistent-storage'].includes(perm))
  await createWindow()
})
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
app.on('window-all-closed', () => app.quit())
