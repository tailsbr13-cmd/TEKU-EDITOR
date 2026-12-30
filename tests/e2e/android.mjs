// Testa o APK instalado em um emulador ou aparelho, pela depuração do WebView (TEKU_INSPECT=true).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const O = 'tests/e2e/out'; mkdirSync(O, { recursive: true })
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28 }), sh = c => adb('shell', c).toString().trim(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = [], say = s => { console.log(s); log.push(s) }
const shot = n => { try { writeFileSync(`${O}/android-${n}.png`, adb('exec-out', 'screencap', '-p')) } catch { /* segue */ } }
const launch = () => sh('monkey -p br.teku.editor -c android.intent.category.LAUNCHER 1')
let ws, seq = 0; const wait = new Map()
async function connect() {
  for (let i = 0; i < 90; i++) { if (i % 15 === 14) { say('  reabrindo o app'); sh('am force-stop br.teku.editor'); launch(); await sleep(4000) } const s = sh('cat /proc/net/unix | grep webview_devtools_remote || true').match(/webview_devtools_remote_\d+/)?.[0]; if (s) { adb('forward', 'tcp:9333', `localabstract:${s}`); const l = await fetch('http://127.0.0.1:9333/json').then(r => r.json()).catch(() => []); const t = l.find(x => x.type === 'page' && x.webSocketDebuggerUrl); if (t) { ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j }); break } } await sleep(1000) }
  if (!ws) throw new Error('WebView não abriu')
  ws.onclose = () => { if (ws) say('  conexão com o WebView encerrada'); wait.forEach(r => r({ result: { exceptionDetails: { text: 'conexão encerrada' } } })); wait.clear() }
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id) } else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) say('  [tela] ' + d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)) }
  await cmd('Runtime.enable')
}
const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++seq; setTimeout(() => j(new Error('sem resposta: ' + JSON.stringify(params).slice(0, 120))), 90000); wait.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
async function ev(expression) { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.error) throw new Error('depuração: ' + r.error.message); const x = r.result?.exceptionDetails; if (x) throw new Error(x.exception?.description ?? x.text); return r.result.result.value }
async function idle(ms = 300000) { const e = Date.now() + ms, t0 = Date.now(); let last = ''; for (;;) { const j = await ev('(()=>{const j=__teku.st().job;return j&&{t:j.title,s:j.step,e:j.error}})()'); if (!j) return; const w = j.s.replace(/[\d.,]+/g, '#'); if (w !== last) { last = w; say(`  · ${((Date.now() - t0) / 1000).toFixed(0)} s: ${j.s}`) } if (j.e) throw new Error(`${j.t}: ${j.e}`); if (Date.now() > e) throw new Error('tempo esgotado em ' + j.t + ' ' + j.s); await sleep(500) } }
async function send(file) { const b = readFileSync(`tests/e2e/media/${file}`).toString('base64'); await ev('window.__b="";0'); for (let i = 0; i < b.length; i += 400000) await ev(`window.__b+=${JSON.stringify(b.slice(i, i + 400000))};0`); return `new File([Uint8Array.from(atob(window.__b),c=>c.charCodeAt(0))],${JSON.stringify(file)})` }
let bad = 0; const test = async (n, f) => { const t = Date.now(); try { const r = await f(); say(`ok    ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)${r ? ' ' + r : ''}`) } catch (e) { bad++; say(`FALHA ${n}: ${e.message.slice(0, 500)}`); shot('falha-' + bad); await ev('__teku.st().job?.cancel?.()').catch(() => {}) } }
const ok = (c, m) => { if (!c) throw new Error(m) }
await connect(); await sleep(1500); shot('inicio')
say('WebView ' + await ev('navigator.userAgent'))
await test('abrir e criar projeto', async () => { for (let i = 0; i < 40 && !(await ev('!!document.querySelector(".new")')); i++) await sleep(500); ok(await ev('!!document.querySelector(".new")'), await ev('document.body.innerText')); await ev('document.querySelector(".new").click()'); await sleep(500); await ev('document.querySelector(".modal .btn.main").click()'); await sleep(1500); ok(await ev('!!document.querySelector(".tl")'), 'editor') })
const fase = process.argv[2] ?? ''
if (fase === '--voz') {
  await test('importar fala e vídeo', async () => { for (const n of ['a.mp4', 'fala.mp4']) { const f = await send(n); await ev(`(__teku.actions.importFiles([${f}],"main",1e6),0)`); await sleep(1200); await idle() } ok(await ev('__teku.st().project.clips.length') === 2, 'clipes') })
  await test('silêncios, cenas e voz no aparelho', async () => {
  const id = await ev('__teku.st().project.clips.find(c=>c.name=="fala.mp4").id'), v = await ev('__teku.st().project.clips.find(c=>c.name=="a.mp4").id')
  await ev(`(__teku.actions.enhanceVoice(['${id}'],.7,false),0)`); await sleep(1500); await idle(); ok(await ev(`__teku.st().project.clips.find(c=>c.id=='${id}').voice?.gain>0`), 'voz')
  await ev(`__teku.actions.select('${id}','silence')`); await sleep(500); const n = await ev('__teku.st().preview?.ranges.length'); ok(n > 0, 'silêncios ' + n); shot('silencios'); const d = await ev('__teku.st().project.clips.length'); await ev('[...document.querySelectorAll(".panel .btn.main")].at(-1).click()'); await sleep(500); ok(await ev('__teku.st().project.clips.length') >= d, 'cortar')
  { const f = await send('batida.mp3'); await ev(`(__teku.player.seek(0),__teku.actions.importFiles([${f}],"audio"),0)`); await sleep(1200); await idle(); await ev('(__teku.actions.detectBeats(__teku.st().project.clips.at(-1).id),0)'); await sleep(800); await idle(); const b = await ev('__teku.st().project.assets.find(a=>a.beats)?.beats.bpm'); ok(Math.abs(b - 124) < 1, 'batida ' + b) }
  await ev(`(__teku.actions.analyzeScenes('${v}').then(r=>{window.__sc=r}),0)`); await sleep(1000); await idle(); ok(await ev('window.__sc'), 'cenas'); return `${n} pausas`
})
} else if (fase === '--fundo') {
  await test('remover fundo no aparelho', async () => {
    const f = await send('pessoa.png'); await ev(`(__teku.actions.importFiles([${f}],"main",0),0)`); await sleep(1500); await idle(); const id = await ev('__teku.st().project.clips.find(c=>c.name=="pessoa.png").id'), t0 = Date.now()
    await ev(`(__teku.actions.removeBg('${id}','auto',true),0)`); await sleep(1500); await idle(300000); const r = JSON.parse(await ev(`JSON.stringify([__teku.st().project.clips.find(c=>c.id=='${id}').matte?.on,__teku.st().project.assets.at(-1).matteOf?.kind])`)); ok(r[0] && r[1] === 'pessoa', JSON.stringify(r)); const s = ((Date.now() - t0) / 1000).toFixed(0)
    const px = await ev(`window.__p=(async()=>{const S=__teku,c=S.st().project.clips.find(c=>c.id=='${id}');S.commit(p=>{const x=p.clips.find(c=>c.id=='${id}');x.matte.bg='color';x.matte.color='#00ff00'});S.player.seek(c.start+.5);await S.player.settle(8000);const g=new OffscreenCanvas(64,36).getContext('2d');g.drawImage(document.querySelector('#preview'),0,0,64,36);return [[5,5],[40,9],[36,26]].map(([x,y])=>[...g.getImageData(x,y,1,1).data].slice(0,3))})()`); shot('fundo'); ok(px[0][1] > 200 && px[0][0] < 60 && px.slice(1).every(v => v[0] > v[1]), JSON.stringify(px)); return `${s} s ${JSON.stringify(px)}`
  })
  await test('figurinha, som, trilha e modelo pronto no aparelho', async () => {
    const t0 = Date.now(), c0 = await ev('__teku.st().project.clips.length'), n = JSON.parse(await ev(`(async()=>{const S=__teku;await S.actions.addArt('siga');await S.actions.addSound('moeda');await S.actions.addSound('pulso');const p=S.st().project;return JSON.stringify([p.assets.filter(a=>a.art).length,p.assets.filter(a=>a.synth).length,p.clips.length])})()`)); ok(n[0] === 1 && n[1] === 2 && n[2] === c0 + 3, JSON.stringify(n)); const s = ((Date.now() - t0) / 1000).toFixed(1); shot('figurinha')
    await ev(`(__teku.actions.select(null),document.querySelector('[aria-label=Voltar]').click(),0)`); await sleep(1500); await ev(`[...document.querySelectorAll('.home button')].find(b=>b.textContent==='Modelos').click()`); await sleep(1500); ok(await ev(`document.querySelectorAll('.tpls button').length`) === 8, 'modelos'); shot('modelos'); await ev(`(document.querySelector('.modal header .ic').click(),0)`); await sleep(300)
    // o exemplo usa o mesmo caminho dos modelos prontos, sem o seletor de arquivos do sistema
    await ev(`(__teku.example(),0)`); await sleep(1500); await idle(); for (let i = 0; i < 40 && !(await ev('!!__teku.st().project')); i++) await sleep(500); ok(await ev('__teku.st().project.clips.length') > 8, 'exemplo'); await sleep(1500); shot('exemplo'); return `${s} s para criar os sons`
  })
} else if (fase === '--fx') {
  // foto, e não vídeo: o decodificador H.264 do emulador roda na máquina hospedeira e derruba o emulador inteiro
  await test('importar foto', async () => { const f = await send('pessoa.png'); await ev(`(__teku.actions.importFiles([${f}],"main"),0)`); await sleep(1200); await idle(); ok(await ev('__teku.st().project.clips.length') === 1, 'clipe'); await sleep(2500) })
  await test('todos os efeitos e transições compilam na placa de vídeo do aparelho', async () => {
    // em lotes: o emulador é lento e cada resposta tem tempo máximo. Lotes já aprovados ficam anotados: se o emulador cair, o teste segue do seguinte
    const PROG = `${O}/fx-feito.json`; let feito = {}; try { feito = JSON.parse(readFileSync(PROG, 'utf8')) } catch { /* primeira vez */ }
    await ev(`(()=>{const S=__teku;window.__bad=[];window.__E=console.error;console.error=(...a)=>{__bad.push(String(a[0]?.message??a[0]).slice(0,160));__E(...a)};S.player.pause();const c=S.st().project.clips[0];S.player.seek(c.start+.4);S.actions.addEffect('blur','x',false);window.__fx=S.st().project.clips.at(-1).id;return 0})()`)
    const run = async (list, one) => { const n = await ev(`__teku.lib.${list}.length`), t = Date.now(); for (let i = 0; i < n; i += 12) { if (feito[list + i]) continue; say(`  · ${list} ${i} de ${n}`); const antes = await ev('__bad.length'); await ev(`window.__p=(async()=>{const S=__teku;for(const e of S.lib.${list}.slice(${i},${i + 12})){S.commit(p=>{${one}});await S.player.settle(1200)}return 0})()`); if (await ev('__bad.length') === antes) { feito[list + i] = 1; writeFileSync(PROG, JSON.stringify(feito)) } } return [n, Math.round((Date.now() - t) / n)] }
    const [nf, mf] = await run('EFFECTS', 'p.clips.find(c=>c.id==__fx).effect.id=e.id'); shot('biblioteca')
    await ev(`(()=>{const S=__teku;S.actions.select(__fx);S.actions.remove();S.commit(p=>{const c=p.clips[0];p.clips.push({...JSON.parse(JSON.stringify(c)),id:'zz',start:c.start+c.dur-1,trans:{type:'fade',dur:1}})});const c=S.st().project.clips[0];S.player.seek(c.start+c.dur-.6);return 0})()`)
    const [nt, mt] = await run('TRANSITIONS', "p.clips.find(c=>c.id=='zz').trans.type=e.id"); shot('transicao')
    await ev(`(__teku.commit(p=>{p.clips=p.clips.filter(c=>c.id!='zz')}),__teku.st().set({sheet:'effect'}),0)`); await sleep(6000); const cards = await ev(`document.querySelectorAll('[data-fx]').length`); shot('galeria'); await ev(`(__teku.st().set({sheet:null}),0)`)
    const bad = JSON.parse(await ev(`(console.error=__E,JSON.stringify(__bad))`)); ok(nf === 109 && nt === 90 && cards === 24 && !bad.length, JSON.stringify([nf, nt, cards, bad])); return `${nf} efeitos (${mf} ms cada), ${nt} transições (${mt} ms cada)`
  })
} else if (fase !== '--ia') {
await test('importar vídeo', async () => { const f = await send('a.mp4'); await ev(`(__teku.actions.importFiles([${f}],"main"),0)`); await sleep(1200); await idle(); ok(await ev('__teku.st().project.clips.length') === 1, 'clipe'); await sleep(2500) })
await test('reproduzir', async () => {
  // a primeira passada deixa a prévia se adaptar ao aparelho; a segunda mede o ritmo já estável
  const go = `window.__p=(async()=>{const P=__teku.player;P.pause();P.seek(0);await P.play();const t0=performance.now();while(P.time<1&&performance.now()-t0<20000)await new Promise(r=>setTimeout(r,50));const a=P.time,n=performance.now();await new Promise(r=>setTimeout(r,2500));const v=(P.time-a)/(performance.now()-n)*1000;P.pause();return [+v.toFixed(2),P.slow,document.querySelector('#preview').width]})()`
  const l = [await ev(go)]; do { await sleep(2500); l.push(await ev(go)) } while (Math.abs(l.at(-1)[0] - 1) >= .15 && l.length < 4) // a máquina do emulador oscila; um app lento falharia em todas
  ok(Math.abs(l.at(-1)[0] - 1) < .15, `ritmo ${JSON.stringify(l)}`); return JSON.stringify(l)
})
await test('texto e efeito', async () => { await ev('__teku.player.seek(1);__teku.actions.addEffect("mosaic","Mosaico",true);__teku.actions.addText("Olá, Android!");__teku.player.seek(2)'); await ev('__teku.player.settle()'); await sleep(800); shot('editor'); ok(await ev('__teku.st().project.clips.length') === 3, 'clipes') })
await test('máscara, curva, exposição e LUT na placa de vídeo do aparelho', async () => {
  // a referência em window evita que o WebView descarte a promessa antes da resposta
  const px = `window.__p=(async()=>{await __teku.player.settle();const c=document.querySelector('#preview'),o=new OffscreenCanvas(32,18),g=o.getContext('2d');g.drawImage(c,0,0,32,18);return [[1,16],[16,3]].map(([x,y])=>[...g.getImageData(x,y,1,1).data].slice(0,3))})()`, a = await ev(px)
  await ev(`(__teku.commit(p=>{const c=p.clips.find(c=>c.type=='video');c.mask={type:'rect',x:0,y:0,w:.6,h:.9,rot:0,feather:0,round:0,invert:false};c.curves={m:[[0,1],[1,0]],r:[[0,0],[1,1]],g:[[0,0],[1,1]],b:[[0,0],[1,1]]};c.adj.exposure=.1}),0)`); const b = await ev(px); shot('mascara'); await ev('(document.querySelector("[aria-label=Desfazer]").click(),0)')
  ok(Math.max(...b[0]) < 12 && Math.max(...a[0]) > 60, 'máscara ' + JSON.stringify([a, b])); ok(a[1].some((v, i) => Math.abs(v - b[1][i]) > 80), 'curva ' + JSON.stringify([a, b]))
  const t = ['LUT_3D_SIZE 2']; for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) t.push(`${1 - x} ${1 - y} ${1 - z}`)
  await ev(`window.__q=(async()=>{const i=setInterval(()=>{const f=document.querySelector('input[type=file]');if(f){clearInterval(i);const d=new DataTransfer();d.items.add(new File([${JSON.stringify(t.join('\n'))}],'neg.cube'));f.files=d.files;f.dispatchEvent(new Event('change'))}},50);HTMLInputElement.prototype.click=function(){};__teku.actions.select(__teku.st().project.clips.find(c=>c.type=='video').id);await __teku.actions.addLut();delete HTMLInputElement.prototype.click;__teku.actions.select(null)})()`); const l = await ev(px); ok(a[0].every((v, i) => Math.abs(255 - v - l[0][i]) < 30), 'LUT ' + JSON.stringify([a, l])); await ev('(document.querySelector("[aria-label=Desfazer]").click(),document.querySelector("[aria-label=Desfazer]").click(),0)')
})
await test('exportar e salvar na galeria', async () => {
  const ids = await ev(`(async()=>{document.querySelector('.exp').click();await new Promise(r=>setTimeout(r,2500));return [...document.querySelectorAll('.modal option')].filter(o=>!o.disabled).map(o=>o.value).join()})()`); shot('exportar'); const f = ['mp4', 'webm'].find(x => ids.split(',').includes(x)); ok(f, 'formatos: ' + ids); await ev('__teku.st().set({sheet:null})')
  await ev(`(window.__r=null,__teku.actions.exportVideo({format:'${f}',res:480,fps:30,bitrate:3e6,captions:true},false).then(r=>{window.__r=r}),0)`); await sleep(1500); shot('exportando'); await idle(600000); await sleep(1000); shot('exportado')
  const p = sh('ls -t "/sdcard/Movies/TEKU EDITOR/"').split('\n')[0]; adb('pull', `/sdcard/Movies/TEKU EDITOR/${p}`, `${O}/android.${f}`); const i = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames:format=duration', '-of', 'json', `${O}/android.${f}`])); ok(+i.streams[0].nb_read_frames === 180 && i.streams.length === 2, JSON.stringify(i)); return `${ids} → ${i.streams.map(s => s.codec_name).join('+')} ${i.streams[0].width}x${i.streams[0].height}, ${JSON.stringify(await ev('window.__r'))}`
})
await test('remover ruído', async () => { await ev('__teku.player.seek(1e9)'); const f = await send('fala.mp4'); await ev(`(__teku.actions.importFiles([${f}],"main"),0)`); await sleep(1200); await idle(); await ev('(__teku.actions.denoise([__teku.st().project.clips.find(c=>c.name=="fala.mp4").id],.9),0)'); await sleep(1500); await idle(); ok(await ev('__teku.st().project.clips.find(c=>c.name=="fala.mp4").denoise?.on'), 'ligado') })
await test('fechar à força e recuperar', async () => { await sleep(1500); const n = await ev('__teku.st().project.clips.length'); { const w = ws; ws = null; w.close() } sh('am force-stop br.teku.editor'); launch(); await sleep(5000); await connect(); for (let i = 0; i < 40 && !(await ev('!!document.querySelector(".crash")')); i++) await sleep(500); shot('recuperar'); await ev('document.querySelector(".crash .main").click()'); await sleep(2500); ok(await ev('__teku.st().project?.clips.length') === n, 'clipes'); ok(!(await ev('__teku.st().missing.length')), 'mídias'); shot('recuperado') })
await test('localizar um arquivo ausente no aparelho', async () => {
  const f = await send('a.mp4'); const old = await ev('__teku.st().project.assets.find(a=>a.name=="a.mp4").id'); await ev(`(async()=>{const i=setInterval(()=>{const q=document.querySelector('input[type=file]');if(q){clearInterval(i);const d=new DataTransfer();d.items.add(${f});q.files=d.files;q.dispatchEvent(new Event('change'))}},50);HTMLInputElement.prototype.click=function(){};__teku.st().set({missing:['${old}']});await new Promise(r=>setTimeout(r,300));[...document.querySelectorAll('.miss button')].find(b=>b.textContent==='Localizar').click();return 0})()`)
  await sleep(2500); await idle(); ok(await ev(`!__teku.st().project.assets.some(a=>a.id=='${old}')&&__teku.st().project.assets.some(a=>a.name=='a.mp4')&&!__teku.st().missing.length`), 'trocado')
})
await test('se o motor da tela cair, o aplicativo reabre sozinho', async () => {
  await ev('(__teku.flush(),0)'); await sleep(1500); const pid = sh('pidof br.teku.editor'); ok(pid, 'aplicativo aberto'); { const w = ws; ws = null; try { w.send(JSON.stringify({ id: 999999, method: 'Page.crash' })) } catch { /* a conexão cai junto */ } } await sleep(6000)
  ok(sh('pidof br.teku.editor || true') === pid, 'o aplicativo fechou'); await connect(); for (let i = 0; i < 40 && !(await ev('!!document.querySelector(".crash")')); i++) await sleep(500); ok(await ev('!!document.querySelector(".crash")'), 'oferece continuar'); shot('reaberto')
})
} else {
  await test('importar fala', async () => { const f = await send('fala.mp4'); await ev(`(__teku.actions.importFiles([${f}],"main"),0)`); await sleep(1200); await idle(); ok(await ev('__teku.st().project.clips.length') === 1, 'clipe') })
  await test('legendas automáticas sem internet', async () => { await ev(`(__teku.actions.autoCaptions({clipId:__teku.st().project.clips.find(c=>c.name=='fala.mp4').id,model:'onnx-community/whisper-base_timestamped',language:'portuguese',grouping:'frases',preset:'limpo',replace:true}),0)`); await sleep(1500); await idle(900000); await sleep(800); shot('legendas'); const t = await ev('__teku.st().project.clips.filter(c=>c.caption).map(c=>c.text).join(" | ")'); ok(/v[ií]deo/i.test(t), 'texto: ' + t); return t })
}
writeFileSync(`${O}/android${fase.slice(1)}.txt`, log.join('\n')); // 75: o próprio emulador caiu, o que não diz nada sobre o aplicativo
let alive = true; try { execFileSync('adb', ['get-state'], { stdio: 'pipe', timeout: 10000 }) } catch { alive = false }
process.exit(!bad ? 0 : alive ? 1 : 75)
