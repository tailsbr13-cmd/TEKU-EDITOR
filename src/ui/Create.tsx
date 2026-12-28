/** Figurinhas, sons próprios, modelos e dicas de uso. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileArchive, ImagePlus, LayoutTemplate, Lightbulb, Pause, Play, Plus, Trash2, Upload } from 'lucide-react'
import type { Art, Asset, Clip, Project } from '../core/types'
import * as T from '../core/timeline'
import { fillTemplate, swappable, templateTexts, toTemplate } from '../core/template'
import { ART, ART_GROUPS, artDef, artOf, drawArt } from '../engine/art'
import { SOUNDS, TRACKS } from '../engine/synth'
import { ACCEPT, collectGarbage, importFile } from '../media/assets'
import { removeTemplate, saveProject, saveTemplate, templates, type SavedTemplate } from '../media/db'
import { endGesture, openProject, player, runJob, st, toast, useStore } from './store'
import * as A from './actions'
import { READY, useReady, type Ready } from './ready'
import { setPrefs, usePrefs } from './prefs'
import { Color, Modal, Seg, time, Toggle } from './widgets'
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const pics = new Map<string, string>()
function Pic({ id }: { id: string }) {
  const [u, set] = useState(pics.get(id))
  useEffect(() => { let on = true; if (!u) void drawArt(artOf(artDef(id)!), 160).then(c => c.convertToBlob()).then(b => { const x = URL.createObjectURL(b); pics.set(id, x); if (on) set(x) }).catch(() => {}); return () => { on = false } }, [id])
  return u ? <img src={u} alt="" draggable={false} /> : <i />
}
export function ArtSheet({ close }: { close: () => void }) {
  const [g, setG] = useState('Tudo'), [q, setQ] = useState(''), list = ART.filter(d => q ? plain(`${d.name} ${d.tags ?? ''} ${d.group}`).includes(plain(q)) : g === 'Tudo' || d.group === g)
  return <Modal title="Figurinhas" onClose={close} wide>
    <label className="find"><input type="search" value={q} placeholder="Procurar figurinha" aria-label="Procurar figurinha" onChange={e => setQ(e.target.value)} onKeyDown={e => e.stopPropagation()} /></label>
    {!q && <Seg label="Categoria" value={g} options={['Tudo', ...ART_GROUPS].map(x => [x, x] as const)} onChange={setG} />}
    <div className="arts">{list.map(d => <button key={d.id} data-art={d.id} aria-label={d.name} title={d.name} onClick={() => { close(); void A.addArt(d.id) }}><Pic id={d.id} /></button>)}{!list.length && <p className="hint">Nada com esse nome.</p>}</div>
    <footer><button className="btn" onClick={() => { close(); void A.addMedia('layer', 'image/*') }}><ImagePlus />Usar minha imagem</button></footer>
  </Modal>
}
/** Cor, texto e contorno da figurinha selecionada. */
export function ArtEd({ c }: { c: Clip }) {
  const a = T.getAsset(useStore(s => s.project)!, c.assetId), [x, setX] = useState<Art | undefined>(a?.art), d = x && artDef(x.id)
  // desfazer e refazer trocam a figurinha por fora deste painel
  useEffect(() => { setX(a?.art) }, [a?.id])
  if (!x || !d) return null
  const set = (p: Partial<Art>) => { const n = { ...x, ...p }; setX(n); void A.restyleArt(c.id, n) }, two = d.svg('#010203', '#040506').includes('#040506') || !!d.label
  return <>{d.label && <label className="field">Texto<input value={x.text ?? ''} maxLength={24} aria-label="Texto da figurinha" onChange={e => set({ text: e.target.value })} onKeyDown={e => e.stopPropagation()} onBlur={endGesture} /></label>}
    <Color label="Cor principal" value={x.a} onChange={v => set({ a: v })} />{two && <Color label={d.label ? 'Cor do texto' : 'Segunda cor'} value={x.b} onChange={v => set({ b: v })} />}
    <Toggle label="Contorno branco" on={x.edge} onChange={v => set({ edge: v })} />
    <div className="btns"><button className="btn" onClick={() => set({ a: d.a, b: d.b, edge: false })}>Restaurar cores</button><button className="btn" onClick={() => st().set({ tool: 'anim' })}>Animação</button></div></>
}

let ctx: AudioContext | null = null, node: AudioBufferSourceNode | null = null
const quiet = () => { try { node?.stop() } catch { /* já parou */ } node = null }
export function SoundSheet({ close }: { close: () => void }) {
  const [on, setOn] = useState(''), [busy, setBusy] = useState(''), live = useRef(''), groups = useMemo(() => [...new Set(SOUNDS.map(s => s.group))], []), [g, setG] = useState('Trilhas')
  useEffect(() => () => { live.current = ''; quiet() }, [])
  const hear = async (id: string) => {
    quiet(); if (on === id) { live.current = ''; setOn(''); return }
    player.pause(); live.current = id; setOn(''); setBusy(id); ctx ??= new AudioContext(); void ctx.resume()
    const S = await import('../engine/synth'), b = TRACKS.some(t => t.id === id) ? await S.renderTrack(id, () => new Promise(r => setTimeout(r))) : S.renderSound(id); setBusy(''); if (live.current !== id) return
    const a = ctx.createBuffer(2, b[0].length, S.RATE); a.copyToChannel(b[0] as Float32Array<ArrayBuffer>, 0); a.copyToChannel(b[1] as Float32Array<ArrayBuffer>, 1); const n = node = ctx.createBufferSource(); n.buffer = a; n.connect(ctx.destination); n.onended = () => { if (node === n) { node = null; setOn('') } }; n.start(); setOn(id)
  }
  const row = (id: string, name: string, note?: string) => <li key={id} data-sound={id}><button className="ic" aria-label={on === id ? `Parar ${name}` : `Ouvir ${name}`} disabled={busy === id} onClick={() => void hear(id)}>{on === id ? <Pause /> : <Play />}</button><span><b>{name}</b>{note && <small>{note}</small>}</span><button className="btn" aria-label={`Adicionar ${name}`} onClick={() => { close(); void A.addSound(id) }}><Plus />Adicionar</button></li>
  return <Modal title="Sons e trilhas" onClose={close} wide><p className="hint">Criados pelo TEKU, livres para usar em qualquer vídeo, inclusive com anúncios.</p>
    <Seg label="Categoria" value={g} options={['Trilhas', ...groups].map(x => [x, x] as const)} onChange={setG} />
    <ul className="sounds">{g === 'Trilhas' ? TRACKS.map(t => row(t.id, t.name, `${t.mood} · ${t.bpm} por minuto · ${time(t.bars * 240 / t.bpm)}`)) : SOUNDS.filter(s => s.group === g).map(s => row(s.id, s.name))}</ul></Modal>
}

/* ---------- modelos ---------- */
type Pick = { k: 'pronto'; r: Ready } | { k: 'meu'; m: SavedTemplate }
export function Templates({ close }: { close: () => void }) {
  const [tab, setTab] = useState<'prontos' | 'meus'>('prontos'), [mine, setMine] = useState<SavedTemplate[]>([]), [sel, setSel] = useState<Pick | null>(null), load = () => void templates().then(setMine)
  useEffect(load, [])
  if (sel) return <UseTemplate sel={sel} back={() => setSel(null)} close={close} gone={() => { setSel(null); load() }} />
  return <Modal title="Modelos" onClose={close} wide><Seg label="Modelos" value={tab} options={[['prontos', 'Prontos'], ['meus', `Meus${mine.length ? ` (${mine.length})` : ''}`]]} onChange={setTab} />
    {tab === 'prontos' ? <><p className="hint">Escolha um modelo, troque os vídeos e os textos, e o projeto abre pronto para ajustar.</p><div className="tpls">{READY.map(r => <button key={r.id} data-modelo={r.id} onClick={() => setSel({ k: 'pronto', r })}><Demo r={r} /><b>{r.name}</b><span>{r.slots} {r.slots > 1 ? 'mídias' : 'mídia'} · {ratio(r.w, r.h)}</span></button>)}</div></>
      : mine.length ? <div className="tpls">{mine.map(m => <button key={m.id} onClick={() => setSel({ k: 'meu', m })}><Shot m={m} /><b>{m.name}</b><span>{m.project.template!.slots} {m.project.template!.slots > 1 ? 'mídias' : 'mídia'} · {time(T.projectDur(m.project))}</span></button>)}</div>
        : <p className="hint">Para criar o seu, abra um projeto e use Configurações do projeto › Salvar como modelo. Cortes, textos, efeitos e música ficam guardados, e você só troca os vídeos.</p>}</Modal>
}
const ratio = (w: number, h: number) => w > h ? '16:9' : w === h ? '1:1' : h / w > 1.5 ? '9:16' : '4:5'
const still = matchMedia('(prefers-reduced-motion:reduce)').matches
const Demo = ({ r }: { r: Ready }) => <i className="tpl-v"><video src={`/modelos/${r.id}.webm`} muted loop playsInline autoPlay={!still} preload="metadata" /></i>
function Shot({ m }: { m: SavedTemplate }) { const u = useMemo(() => m.thumb && URL.createObjectURL(m.thumb), [m.thumb]); useEffect(() => () => { if (u) URL.revokeObjectURL(u) }, [u]); return <i className="tpl-v">{u ? <img src={u} alt="" /> : <LayoutTemplate />}</i> }
function UseTemplate({ sel, back, close, gone }: { sel: Pick; back: () => void; close: () => void; gone: () => void }) {
  const built = useMemo(() => sel.k === 'pronto' ? sel.r.build() : null, [sel]), p = built?.p ?? (sel as { m: SavedTemplate }).m.project, list = useMemo(() => templateTexts(p), [p]), [tx, setTx] = useState<Record<string, string>>({}), [ask, setAsk] = useState(false), n = p.template!.slots
  const go = async () => {
    const files = await A.pickFiles(ACCEPT.video); if (!files.length) return
    const q = await runJob('Montando o modelo', async (on, signal) => {
      const media: Asset[] = [], few = files.slice(0, n)
      for (const [i, f] of few.entries()) { signal.throwIfAborted(); try { const a = await importFile(f, (k, s) => on(`${s}: ${f.name}`, (i + k) / few.length * 0.7), signal); if (a.kind !== 'audio') media.push(a) } catch (e) { if (signal.aborted) throw e; toast((e as Error).message, 'erro') } }
      if (!media.length) throw new Error('Nenhum dos arquivos escolhidos é um vídeo ou foto que este aparelho abra.')
      return built ? useReady(built, media, tx, { sound: id => A.synthAsset(id), art: A.artAsset }, k => on('Criando sons e figurinhas', 0.7 + k * 0.3)) : fillTemplate(p, media, tx)
    }); if (!q) return
    await saveProject(q); await openProject(q); if (files.length > n) toast(`O modelo usa ${n} ${n > 1 ? 'mídias' : 'mídia'}. As outras não entraram.`); else if (files.length < n) toast('Algumas mídias se repetem. Use Substituir para trocar.')
  }
  return <Modal title={p.name} onClose={close} wide>{sel.k === 'pronto' ? <div className="tpl-big"><Demo r={sel.r} /></div> : <div className="tpl-big"><Shot m={sel.m} /></div>}
    <p className="hint">{sel.k === 'pronto' ? `${sel.r.note}. ` : ''}Usa {n > 1 ? `até ${n} vídeos ou fotos` : 'um vídeo ou foto'} e dura {time(T.projectDur(p))}. Com menos mídias, elas se repetem em trechos diferentes.</p>
    {list.length > 0 && <><h3>Textos</h3>{list.map(c => <label className="field" key={c.id}><input aria-label={`Texto ${c.text}`} value={tx[c.id] ?? c.text} onChange={e => setTx({ ...tx, [c.id]: e.target.value })} /></label>)}</>}
    {ask && sel.k === 'meu' && <p className="warn" role="alert">Excluir este modelo? Projetos já criados com ele continuam. <button className="link" onClick={() => void removeTemplate(sel.m.id).then(() => collectGarbage()).then(gone)}>Excluir modelo</button></p>}
    <footer><button className="btn" onClick={back}>Voltar</button>{sel.k === 'meu' && <><button className="btn" aria-label="Excluir modelo" onClick={() => setAsk(true)}><Trash2 /></button><button className="btn" onClick={() => void A.packProject(sel.m.project)}><FileArchive />Exportar</button></>}<button className="btn main" onClick={() => void go()}><Upload />Escolher vídeos e fotos</button></footer></Modal>
}
export function SaveTemplate({ p, thumb, close }: { p: Project; thumb?: Blob; close: () => void }) {
  const media = p.clips.filter(c => swappable(c) && !T.getAsset(p, c.assetId)?.art).sort((a, b) => a.start - b.start), [name, setName] = useState(p.name), [fix, setFix] = useState(() => new Set(media.filter(c => !T.isMain(p, c) && c.type === 'image').map(c => c.id))), snd = p.clips.some(c => c.type === 'audio'), [music, setMusic] = useState(true), n = media.length - fix.size
  const save = async () => { let pic = thumb; if (!pic) { const c = document.querySelector<HTMLCanvasElement>('#preview'); if (c?.width) { const o = new OffscreenCanvas(Math.round(240 * c.width / c.height), 240); o.getContext('2d')!.drawImage(c, 0, 0, o.width, 240); pic = await o.convertToBlob({ type: 'image/webp', quality: 0.8 }) } } await saveTemplate(toTemplate(p, name.trim() || p.name, new Set(media.filter(c => !fix.has(c.id)).map(c => c.id)), music), pic); close(); toast('Modelo salvo. Ele aparece em Modelos › Meus, na tela inicial.') }
  return <Modal title="Salvar como modelo" onClose={close} wide><label className="field">Nome<input value={name} aria-label="Nome do modelo" onChange={e => setName(e.target.value)} onKeyDown={e => e.stopPropagation()} /></label>
    {media.length ? <><p className="hint">Marque o que será trocado a cada uso. O que ficar desmarcado, como um logotipo, continua sempre igual.</p><div className="slots">{media.map((c, i) => <Toggle key={c.id} label={`${i + 1}. ${c.name} · ${time(c.start)}`} on={!fix.has(c.id)} onChange={v => { const s = new Set(fix); if (v) s.delete(c.id); else s.add(c.id); setFix(s) }} />)}</div></> : <p className="warn">Adicione pelo menos um vídeo ou foto antes de salvar um modelo.</p>}
    {snd && <Toggle label="Guardar música e sons" on={music} onChange={setMusic} />}<p className="hint">Legendas de fala não entram, porque mudam a cada vídeo.</p>
    <footer><button className="btn main" disabled={!n} onClick={() => void save()}><LayoutTemplate />Salvar modelo</button></footer></Modal>
}

/* ---------- exemplo e dicas ---------- */
/** Paisagens desenhadas na hora, para mostrar um projeto pronto a quem ainda não tem vídeos. */
export async function scenery(i: number, w = 1280, h = 1280): Promise<Blob> {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!, S = [['#ff9a5a', '#ffd9a0', '#7a3b69'], ['#2a6df4', '#a5dcff', '#1d3a6e'], ['#1b1745', '#7a5cff', '#0d0b26'], ['#12a08a', '#c8f7d2', '#0b4a4a'], ['#ff5f8f', '#ffd1b0', '#5b2560'], ['#3f8cff', '#fff0c2', '#2f6b3f']][i % 6]
  const k = g.createLinearGradient(0, 0, 0, h); k.addColorStop(0, S[0]); k.addColorStop(0.62, S[1]); g.fillStyle = k; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffffdd'; g.beginPath(); g.arc(w * (0.28 + (i * 0.17) % 0.5), h * (0.3 + (i % 3) * 0.05), w * 0.075, 0, 7); g.fill()
  for (let l = 0; l < 4; l++) { g.fillStyle = S[2]; g.globalAlpha = 0.35 + l * 0.21; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) { const u = x / w * 6 + i * 3 + l * 5; g.lineTo(x, h * (0.56 + l * 0.1) - h * (0.075 - l * 0.012) * (Math.sin(u) + 0.6 * Math.sin(u * 2.3 + l) + 0.25 * Math.sin(u * 5.1))) } g.lineTo(w, h); g.fill() }
  g.globalAlpha = 1; return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
}
export async function openExample() {
  const r = READY.find(x => x.id === 'viagem')!
  const q = await runJob('Montando o projeto de exemplo', async on => { const m: Asset[] = []; for (let i = 0; i < r.slots; i++) { on('Desenhando paisagens', i / r.slots * 0.5); m.push(await importFile(new File([await scenery(i, 1600, 900)], `Paisagem ${i + 1}.jpg`, { type: 'image/jpeg' }))) } return useReady(r.build(), m, {}, { sound: id => A.synthAsset(id), art: A.artAsset }, k => on('Criando a trilha', 0.5 + k / 2)) })
  if (q) { q.name = 'Projeto de exemplo'; await saveProject(q); await openProject(q) }
}
const TIPS: [string, (s: ReturnType<typeof st>) => boolean, string][] = [
  ['ferramentas', s => !!s.sel && !s.tool && !s.multi.length, 'Estas são as ferramentas do clipe. A lupa encontra uma pelo nome, e a estrela fixa as suas preferidas no topo.'],
  ['linha', s => !s.sel && s.project!.clips.length > 0, 'Arraste a linha do tempo para andar pelo vídeo e toque em um clipe para editar. Dois dedos aproximam e afastam.'],
  ['emenda', s => !s.sel && T.mainClips(s.project!).length > 1 && s.project!.clips.length < 12, 'Toque no + entre dois clipes para escolher uma transição.'],
  ['desfazer', s => s.past.length > 5 && !s.tool, 'Errou? As setas do topo desfazem e refazem. O projeto é salvo sozinho a cada ajuste.'],
]
/** Uma dica por vez, no momento em que ela serve. Cada uma aparece uma única vez. */
export function Tips() {
  const s = useStore(), { seen, tips } = usePrefs(), [ok, setOk] = useState(false), t = tips && s.project && !s.job && !s.sheet && !s.playing ? TIPS.find(([id, f]) => !seen.includes(id) && f(s)) : undefined
  useEffect(() => { setOk(false); const x = setTimeout(() => setOk(true), 700); return () => clearTimeout(x) }, [t?.[0]])
  return t && ok ? <div className="tip" role="status"><Lightbulb /><p>{t[2]}</p><button className="btn" onClick={() => setPrefs({ seen: [...seen, t[0]] })}>Entendi</button><button className="link" onClick={() => setPrefs({ tips: false })}>Não mostrar dicas</button></div> : null
}
