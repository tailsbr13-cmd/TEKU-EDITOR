import { useEffect, useRef, useState } from 'react'
import { Captions, Check, CircleStop, FolderOpen, LayoutTemplate, Mic, Share2, Trash2, Upload, X } from 'lucide-react'
import * as T from '../core/timeline'
import { newClip } from '../core/factory'
import { LANGS, MODELS } from '../ai/captions'
import type { Grouping } from '../ai/segment'
import { PRESETS } from '../core/presets'
import { canExport, exportSize, FORMATS, QUALITIES, RESOLUTIONS, suggestBitrate, type ExportSettings } from '../engine/exporter'
import { importFile } from '../media/assets'
import { clock, commit, dropToast, player, runJob, st, useStore, toast } from './store'
import * as A from './actions'
import { About, Keys, Prefs } from './About'
import { Side } from './Side'
import { FxSheet } from './Gallery'
import { ArtSheet, SaveTemplate, SoundSheet } from './Create'
import { setPrefs, usePrefs } from './prefs'
import { num, Chips, Color, Modal, Row, Seg, Slider, time, Toggle } from './widgets'

const close = () => st().set({ sheet: null })
export function Sheets() {
  const s = useStore(x => x.sheet)
  return s === 'effect' ? <FxSheet close={close} />
    : s === 'art' ? <ArtSheet close={close} /> : s === 'sounds' ? <SoundSheet close={close} /> : s === 'template' ? <SaveTemplate p={st().project!} close={close} /> : s === 'record' ? <Record /> : s === 'captions' ? <CaptionDialog /> : s === 'settings' ? <Settings /> : s === 'export' ? <Export /> : s === 'keys' ? <Keys close={close} /> : s === 'prefs' ? <Prefs close={close} /> : s === 'about' ? <About close={close} /> : s === 'side' ? <Modal title="Projeto" onClose={close} wide><Side close={close} /></Modal> : null
}

function CaptionDialog() {
  const p = useStore(s => s.project)!, sel = T.getClip(p, useStore(s => s.sel)), can = sel && T.hasAudio(p, sel) ? sel : null
  const [src, setSrc] = useState<'clip' | 'all'>(can ? 'clip' : 'all'), [lang, setLang] = useState<string>('portuguese'), [model, setModel] = useState<string>(MODELS[0].id), [g, setG] = useState<Grouping>(p.h > p.w ? 'curtas' : 'frases'), [preset, setPreset] = useState(p.h > p.w ? 'batida' : 'limpo'), [rep, setRep] = useState(true)
  const any = p.clips.some(c => T.hasAudio(p, c)), caps = p.clips.some(c => c.caption)
  return <Modal title="Legendas automáticas" onClose={close} wide>
    {!any && <p className="warn">Adicione um vídeo ou áudio com fala para gerar legendas.</p>}
    <Row label="Ouvir"><Seg value={src} options={can ? [['clip', 'Clipe selecionado'], ['all', 'Projeto inteiro']] : [['all', 'Projeto inteiro']]} onChange={setSrc} /></Row>
    <Row label="Idioma falado"><select value={lang} onChange={e => setLang(e.target.value)} aria-label="Idioma falado">{LANGS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Row>
    <Row label="Tamanho"><Seg value={g} options={[['frases', 'Frases'], ['curtas', 'Até 4 palavras'], ['palavra', 'Uma a uma']]} onChange={setG} /></Row>
    <Row label="Reconhecimento"><Seg value={model} options={MODELS.map(m => [m.id, m.name] as const)} onChange={setModel} /></Row><p className="hint">{MODELS.find(m => m.id === model)!.note}</p>{model !== MODELS[0].id && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4 && <p className="warn">Este aparelho tem pouca memória. O modo Preciso pode não terminar; o Rápido é o recomendado aqui.</p>}
    <h3>Aparência</h3><Chips items={PRESETS.map(x => [x.id, x.name] as const)} value={preset} onPick={setPreset} />
    {caps && <Toggle label="Substituir legendas que já existem neste trecho" on={rep} onChange={setRep} />}
    <footer><button className="btn" onClick={() => void A.pickFiles('.srt,.vtt', false).then(([f]) => { if (f) { close(); void A.importSrt(f) } })}>Importar SRT</button><button className="btn" onClick={() => { close(); A.addCaption() }}>Escrever à mão</button>
      <button className="btn main" disabled={!any} onClick={() => { close(); void A.autoCaptions({ clipId: src === 'clip' && can ? can.id : null, model, language: lang, grouping: g, preset, replace: rep }) }}><Captions />Gerar legendas</button></footer>
  </Modal>
}

function Record() {
  const [state, setState] = useState<'idle' | 'on' | 'saving'>('idle'), [lvl, setLvl] = useState(0), [sec, setSec] = useState(0), [hear, setHear] = useState(false), [err, setErr] = useState('')
  const drop = useRef(false), rec = useRef<{ r: MediaRecorder; s: MediaStream; ctx: AudioContext; raf: number } | null>(null)
  const kill = () => { const x = rec.current; if (!x) return; cancelAnimationFrame(x.raf); x.s.getTracks().forEach(t => t.stop()); void x.ctx.close(); rec.current = null; player.pause(); player.setMonitor(1) }
  useEffect(() => kill, [])
  const start = async () => {
    setErr(''); player.pause()
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
      const type = ['audio/webm;codecs=opus', 'audio/mp4', ''].find(t => !t || MediaRecorder.isTypeSupported(t))!
      const r = new MediaRecorder(s, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 192000 }), chunks: Blob[] = [], at = clock.t, ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024
      ctx.createMediaStreamSource(s).connect(an); const buf = new Float32Array(1024); let t0 = 0
      const tick = () => { an.getFloatTimeDomainData(buf); setLvl(Math.min(1, Math.max(...buf.map(Math.abs)) * 1.4)); if (t0) setSec((performance.now() - t0) / 1000); if (rec.current) rec.current.raf = requestAnimationFrame(tick) }
      rec.current = { r, s, ctx, raf: 0 }; tick()
      r.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      let began = 0, sync: number | null = null; r.onstart = () => { began = performance.now() }
      const track = s.getAudioTracks()[0], inLag = (track?.getSettings() as { latency?: number })?.latency ?? 0
      r.onstop = async () => {
        // a voz foi dita sobre o que se via e ouvia: desconta o que foi gravado antes do play e o atraso do microfone
        const skip = Math.min(3, Math.max(0, sync === null || !began ? 0 : (sync - began) / 1000 + inLag + (heard ? player.outLag : 0)))
        kill(); if (drop.current) { drop.current = false; close(); toast('Gravação descartada.'); return }
        setState('saving'); const n = st().project!.assets.filter(a => a.name.startsWith('Narração')).length + 1, ext = r.mimeType.includes('mp4') ? 'm4a' : 'webm'
        close()
        const a = await runJob('Salvando narração', on => importFile(new File(chunks, `Narração ${n}.${ext}`, { type: `audio/${ext === 'm4a' ? 'mp4' : ext}` }), k => on('Salvando', k))); if (!a) return
        let id = ''; commit(p => { p.assets.push(a); id = T.addLayer(p, newClip('audio', { assetId: a.id, name: a.name, in: skip < a.dur - 0.1 ? skip : 0, dur: a.dur - (skip < a.dur - 0.1 ? skip : 0) }), at) }); A.select(id); player.seek(at)
      }
      const heard = hear; r.start(500); await player.play(); player.setMonitor(hear ? 1 : 0); t0 = performance.now(); setState('on')
      for (let i = 0; i < 60 && sync === null && player.playing; i++) { sync = player.soundAt(); if (sync === null) await new Promise(q => setTimeout(q, 25)) }
    } catch (e) { kill(); setErr((e as Error).name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere a permissão de microfone para o TEKU EDITOR nas configurações do sistema.' : (e as Error).name === 'NotFoundError' ? 'Nenhum microfone foi encontrado.' : `Não foi possível gravar: ${(e as Error).message}`) }
  }
  return <Modal title="Gravar narração" onClose={() => { if (state === 'on') rec.current?.r.stop(); else close() }}>
    <div className="rec"><div className="rec-m"><i style={{ width: `${lvl * 100}%` }} /></div><strong>{time(sec, 1)}</strong>
      <button className={`rec-b ${state}`} disabled={state === 'saving'} aria-label={state === 'on' ? 'Parar gravação' : 'Começar a gravar'} onClick={() => state === 'on' ? rec.current?.r.stop() : void start()}>{state === 'on' ? <CircleStop /> : <Mic />}</button>
      <p className="hint">{state === 'on' ? 'Gravando. Toque para parar.' : `A gravação entra em ${time(clock.t, 1)}, junto com a reprodução do vídeo.`}</p></div>
    {state === 'on' && <button className="btn" onClick={() => { drop.current = true; rec.current?.r.stop() }}><Trash2 />Descartar e fechar</button>}
    {err && <p className="warn">{err}</p>}<Toggle label="Ouvir o projeto enquanto grava (use fones)" on={hear} onChange={setHear} />
  </Modal>
}

const RATIOS = [[1920, 1080, '16:9'], [1080, 1920, '9:16'], [1080, 1080, '1:1'], [1080, 1350, '4:5'], [1440, 1080, '4:3'], [2560, 1080, '21:9']] as const
export const RatioPick = ({ w, h, on }: { w: number; h: number; on: (w: number, h: number) => void }) => <div className="ratios">{RATIOS.map(([a, b, n]) => <button type="button" key={n} className={w * b === h * a ? 'on' : ''} aria-pressed={w * b === h * a} onClick={() => on(a, b)}><i style={{ width: a >= b ? 34 : 34 * a / b, height: a >= b ? 34 * b / a : 34 }} />{n}</button>)}</div>
function Settings() {
  const p = useStore(s => s.project)!
  return <Modal title="Configurações do projeto" onClose={close} wide>
    <h3>Formato da tela</h3><RatioPick w={p.w} h={p.h} on={(w, h) => commit(d => { d.w = w; d.h = h })} />
    <Row label="Quadros por segundo"><Seg value={p.fps} options={[24, 25, 30, 50, 60].map(f => [f, String(f)] as const)} onChange={f => commit(d => { d.fps = f })} /></Row>
    <Row label="Fundo do vídeo"><Seg value={p.bg.mode} options={[['color', 'Cor'], ['blur', 'Vídeo desfocado']]} onChange={m => commit(d => { d.bg.mode = m })} /></Row>
    {p.bg.mode === 'color' && <Color label="Cor do fundo" value={p.bg.color} onChange={c => commit(d => { d.bg.color = c }, 'bg')} />}
    <Slider label="Duração das fotos (s)" value={p.imageDur} def={4} min={0.5} max={15} step={0.5} fmt={v => num(v, 1)} onChange={v => commit(d => { d.imageDur = v }, 'im')} />
    <Toggle label="Camadas e sons acompanham o vídeo quando ele muda de lugar" on={p.anchor} onChange={v => commit(d => { d.anchor = v })} />
    <button className="btn" onClick={() => st().set({ sheet: 'template' })}><LayoutTemplate />Salvar como modelo</button>
    <footer><button className="btn" onClick={() => st().set({ sheet: 'about' })}>Sobre</button><button className="btn" onClick={() => st().set({ sheet: 'prefs' })}>Preferências do aplicativo</button></footer>
  </Modal>
}

/** Predefinições por destino. `r` é a proporção esperada (largura / altura). */
export const TARGETS = [
  { id: 'yt', name: 'YouTube', r: 16 / 9, w: 1920, h: 1080, res: 1080, q: 'high' }, { id: 'yt4', name: 'YouTube 4K', r: 16 / 9, w: 1920, h: 1080, res: 2160, q: 'high' },
  { id: 'vert', name: 'TikTok, Reels e Shorts', r: 9 / 16, w: 1080, h: 1920, res: 1080, q: 'high' }, { id: 'feed', name: 'Instagram feed', r: 4 / 5, w: 1080, h: 1350, res: 1080, q: 'high' },
  { id: 'sq', name: 'Quadrado', r: 1, w: 1080, h: 1080, res: 1080, q: 'high' }, { id: 'zap', name: 'WhatsApp', r: 0, w: 0, h: 0, res: 720, q: 'low' },
] as const
function Export() {
  const p = useStore(s => s.project)!, [f, setF] = useState('mp4'), [res, setRes] = useState(1080), [fps, setFps] = useState(p.fps), [q, setQ] = useState('high'), [mb, setMb] = useState<number | null>(null), [abr, setAbr] = useState(192), [tgt, setTgt] = useState(''), mine = usePrefs(x => x.exports)
  const one = useStore(x => x.sel), many = useStore(x => x.multi), pickd = (many.length ? many : one ? [one] : []).map(id => T.getClip(p, id)!).filter(Boolean), here = clock.t, [part, setPart] = useState<'all' | 'sel' | 'from' | 'to'>('all')
  const all = T.projectDur(p), range: [number, number] | undefined = part === 'sel' && pickd.length ? [Math.min(...pickd.map(c => c.start)), Math.max(...pickd.map(T.end))] : part === 'from' ? [here, all] : part === 'to' ? [0, here] : undefined
  const caps = p.clips.some(c => c.caption), [burn, setBurn] = useState(true), [srt, setSrt] = useState(false), [ok, setOk] = useState<boolean | null>(null), [bad, setBad] = useState<string[]>([])
  const fmt = FORMATS.find(x => x.id === f)!, dur = range ? range[1] - range[0] : all, bitrate = mb ? mb * 1e6 : suggestBitrate(p, res, fps, q, f), [w, h] = exportSize(p, res), s: ExportSettings = { format: f, res, fps, bitrate, captions: burn, abr, ...(range ? { range } : {}) }
  const T0 = TARGETS.find(x => x.id === tgt), off = T0 && T0.r > 0 && Math.abs(p.w / p.h - T0.r) > 0.02
  const pick = (id: string) => { const t = TARGETS.find(x => x.id === id); setTgt(id); if (t) { setF(v => bad.includes('mp4') ? v : 'mp4'); setRes(t.res); setQ(t.q); setMb(null); setAbr(t.q === 'low' ? 128 : 192); return } const m = mine.find(x => 'm:' + x.name === id)?.s; if (m) { setF(bad.includes(m.format) ? f : m.format); setRes(m.res); setFps(m.fps); setMb(m.bitrate / 1e6); setAbr(m.abr ?? 192) } }
  useEffect(() => { let live = true; setOk(null); void canExport(p, s).then(v => live && setOk(v)); return () => { live = false } }, [f, res, fps, bitrate])
  useEffect(() => { let live = true; void Promise.all(FORMATS.filter(x => x.video).map(async x => (await canExport(p, { ...s, format: x.id, res: 720, fps: 30, bitrate: 4e6 })) ? '' : x.id)).then(b => { if (!live) return; const x = b.filter(Boolean); setBad(x); setF(v => x.includes(v) ? FORMATS.find(q => q.video && !x.includes(q.id))?.id ?? 'wav' : v) }); return () => { live = false } }, [])
  const size = dur * ((fmt.video ? bitrate : f === 'wav' ? 1344000 : 0) + (f === 'wav' ? 192000 : abr * 1000)) / 8 / 1e6
  return <Modal title="Exportar" onClose={close} wide>
    <Chips items={[...TARGETS.map(t => [t.id, t.name] as const), ...mine.map(m => ['m:' + m.name, m.name] as const)]} value={tgt} onPick={pick} />
    {off && <p className="warn">O projeto está em {p.w} × {p.h}. <button type="button" className="link" onClick={() => commit(d => { d.w = T0.w; d.h = T0.h })}>Mudar para {T0.w} × {T0.h}</button></p>}
    <Row label="Formato"><select value={f} onChange={e => setF(e.target.value)} aria-label="Formato">{FORMATS.map(x => <option key={x.id} value={x.id} disabled={bad.includes(x.id)}>{x.name}{bad.includes(x.id) ? ' (não disponível neste aparelho)' : ''}</option>)}</select></Row>
    {fmt.video && <><Row label="Resolução"><Seg value={res} options={RESOLUTIONS.map(([n, r]) => [r as number, n] as const)} onChange={setRes} /></Row>
      <Row label="Quadros por segundo"><Seg value={fps} options={[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map(x => [x, String(x)] as const)} onChange={setFps} /></Row>
      <Row label="Qualidade"><Seg value={mb ? '' : q} options={QUALITIES.map(x => [x[0], x[1]] as const)} onChange={v => { setQ(v); setMb(null) }} /></Row>
      <Slider label="Taxa de bits (Mbps)" value={bitrate / 1e6} def={suggestBitrate(p, res, fps, q, f) / 1e6} min={0.5} max={120} step={0.5} fmt={v => num(v, 1)} onChange={setMb} /></>}
    {f !== 'wav' && <Row label="Qualidade do som (kbps)"><Seg value={abr} options={[96, 128, 160, 192].map(x => [x, String(x)] as const)} onChange={setAbr} /></Row>}
    {all > 0 && <Row label="Trecho"><Seg value={part} options={[['all', 'Tudo'], ...(pickd.length ? [['sel', pickd.length > 1 ? 'Clipes selecionados' : 'Clipe selecionado'] as const] : []), ...(here > 0.05 && here < all - 0.05 ? [['to', `Até ${time(here)}`] as const, ['from', `Desde ${time(here)}`] as const] : [])]} onChange={setPart} /></Row>}
    {caps && <>{fmt.video && <Toggle label="Legendas dentro do vídeo" on={burn} onChange={setBurn} />}<Toggle label="Salvar também um arquivo SRT" on={srt} onChange={setSrt} /></>}
    <p className="sum">{fmt.video && <><b>{w} × {h}</b> · </>}{time(dur)} · cerca de {size < 1 ? '1' : Math.round(size)} MB</p>
    {ok === false && <p className="warn">Este aparelho não codifica {fmt.name} em {w} × {h} a {fps} quadros. Escolha uma resolução menor ou outro formato.</p>}
    {dur <= 0 && <p className="warn">Adicione mídia à linha do tempo antes de exportar.</p>}
    <footer><button className="btn" onClick={() => { const n = `Minha ${mine.length + 1}: ${fmt.name.split(" ")[0]} ${fmt.video ? `${res}p` : ""}`.trim(); setPrefs({ exports: [...mine, { name: n, s }] }); setTgt("m:" + n) }}>Guardar esta configuração</button>{tgt.startsWith("m:") && <button className="btn" onClick={() => { setPrefs({ exports: mine.filter(m => "m:" + m.name !== tgt) }); setTgt("") }}>Apagar predefinição</button>}<button className="btn main grad" disabled={!ok || dur <= 0} onClick={() => { close(); void A.exportVideo(s, srt) }}><Upload />Exportar</button></footer>
  </Modal>
}

export function JobCard() {
  const j = useStore(s => s.job); if (!j) return null
  return <div className={`job ${j.error ? 'err' : ''}`} role="status" aria-live="polite"><div className="job-t"><strong>{j.title}</strong><span>{j.error ?? j.step}</span></div>
    {!j.error && <div className="bar" role="progressbar" aria-valuenow={Math.round(j.k * 100)}><i style={{ width: `${Math.min(100, j.k * 100)}%` }} /></div>}
    <div className="job-b">{j.error && <button className="btn main" onClick={j.retry}>Tentar de novo</button>}<button className="btn" onClick={j.cancel}>{j.error ? 'Fechar' : 'Cancelar'}</button></div></div>
}
export function Toasts() {
  const ts = useStore(s => s.toasts)
  return <div className="toasts" aria-live="polite">{ts.map(t => <div key={t.id} className={`toast ${t.kind}`}>{t.kind === 'ok' ? <Check /> : <X />}<span>{t.text}</span>{t.action?.open && <button className="btn" onClick={t.action.open}><FolderOpen />{t.action.label}</button>}{t.action?.share && <button className="btn" onClick={t.action.share}><Share2 />Compartilhar</button>}<button className="ic" aria-label="Dispensar" onClick={() => dropToast(t.id)}><X /></button></div>)}</div>
}
