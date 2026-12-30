import { useEffect, useState, type ReactNode } from 'react'
import {
  ClipboardPaste, Pipette,
  AudioLines, Blend, Captions, ChevronLeft, CirclePlay, Copy, Crop, Diamond, Droplet, Film, FlipHorizontal2, FlipVertical2, Gauge, Layers, Link2, Link2Off, Mic, MicVocal, Clapperboard, AudioWaveform, Move, ScanEye, Spline, SwatchBook, Music, Palette, Replace, Rewind,
  SlidersVertical, Snowflake, Sparkles, SplitSquareHorizontal, ScanFace, Search, Star, Sticker, AudioLines as Waves, Drum, SunMedium, Trash2, Type, Unlink, Volume2, X, Combine, PaintBucket, ScanLine, WandSparkles, AlignCenterHorizontal, AlignCenterVertical, FileText, TimerReset, LayoutTemplate, RotateCcw,
} from 'lucide-react'
import * as T from '../core/timeline'
import type { Adjust, Clip } from '../core/types'
import { adj0, chroma0, style0, tf0 } from '../core/factory'
import { PRESETS, applyPreset } from '../core/presets'
import { ANIMS_INOUT, ANIMS_LOOP, BLENDS, EFFECTS, FILTERS } from '../engine/looks'
import { ACCEPT } from '../media/assets'
import { clock, commit, player, st, useStore } from './store'
import * as A from './actions'
import { fxDef } from '../engine/fx'
import { FLASH, FxGrid } from './Gallery'
import { TransPicker } from './TransPicker'
import { Group, Scenes, Silence, Voice } from './Smart'
import { CurvesEd, LutEd, MaskEd, MyLooks } from './ColorTools'
import { Chips, Color, num, Row, Seg, Slider, Toggle } from './widgets'
import { FontPicker } from './FontPicker'
import { EaseEd, KSlider, PasteLook } from './Pro'
import { Beat, MatteEd, RampEd } from './Rhythm'
import { ArtEd } from './Create'
import { setPrefs, usePrefs } from './prefs'

type Tool = { id: string; name: string; icon: ReactNode; run?: () => void; on?: boolean; ai?: boolean }
const edit = A.edit
const sec = (v: number) => `${num(v)} s`

/** Relê o relógio com parcimônia para os painéis que dependem do instante atual. */
export function useClock(fps = 8) {
  const [t, set] = useState(clock.t)
  useEffect(() => { let last = 0, id = 0; const f = (x: number) => { const n = performance.now(); clearTimeout(id); if (n - last > 1000 / fps) { last = n; set(x) } else id = window.setTimeout(() => set(clock.t), 1000 / fps) }; clock.subs.add(f); return () => { clock.subs.delete(f); clearTimeout(id) } }, [])
  return t
}

export function Panel() {
  const p = useStore(s => s.project)!, sel = useStore(s => s.sel), tool = useStore(s => s.tool), c = T.getClip(p, sel)
  const multi = useStore(s => s.multi), favs = usePrefs(x => x.favs), [q, setQ] = useState<string | null>(null), [pin, setPin] = useState(false)
  useEffect(() => { setQ(null); setPin(false) }, [sel, tool])
  if (multi.length > 1) return <Group list={multi} />
  if (!c) return <Pads />
  const base = toolsFor(c), found = q ? base.filter(t => plain(`${t.name} ${WORDS[t.id] ?? ''}`).includes(plain(q.trim()))) : base
  // as favoritas sobem para o começo; as demais ficam na ordem de sempre
  const tools = q || !favs.length ? found : [...favs.flatMap(id => base.filter(t => t.id === id)), ...base.filter(t => !favs.includes(t.id))]
  const cur = base.find(t => t.id === tool), back = () => st().set({ tool: null })
  return <aside className="panel" aria-label="Ferramentas do clipe">
    <header>{tool ? <button className="ic" onClick={back} aria-label="Voltar"><ChevronLeft /></button> : <span className={`dot k-${p.tracks.find(t => t.id === c.trackId)!.kind}`} />}
      {q !== null && !tool ? <input className="tool-q" type="search" autoFocus value={q} placeholder="Procurar ferramenta" aria-label="Procurar ferramenta" onChange={e => setQ(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setQ(null); if (e.key === 'Enter' && found[0]) (found[0].run ?? (() => st().set({ tool: found[0].id })))() }} /> : <h2>{tool ? cur?.name ?? (tool === 'trans' ? 'Transição' : '') : c.type === 'text' ? c.text : c.name}</h2>}
      {!tool && <><button className={`ic ${q !== null ? 'on' : ''}`} aria-pressed={q !== null} onClick={() => { setPin(false); setQ(q === null ? '' : null) }} aria-label="Procurar ferramenta pelo nome" title="Procurar ferramenta"><Search /></button><button className={`ic ${pin ? 'on' : ''}`} aria-pressed={pin} onClick={() => { setQ(null); setPin(!pin) }} aria-label="Escolher ferramentas favoritas" title="Favoritas"><Star /></button></>}
      <button className="ic" onClick={() => A.select(null)} aria-label="Fechar"><X /></button></header>
    <div className="panel-b" key={`${c.id}-${tool}`}>{tool ? <Editor c={c} tool={tool} /> : <>{pin && <p className="hint">Toque nas ferramentas que você mais usa. Elas ficam no começo da lista em todos os projetos. Toque na estrela para terminar.</p>}<div className={`tools ${pin ? 'pin' : ''}`}>{tools.map(t =>
      <button key={t.id} data-tool={t.id} aria-pressed={pin ? favs.includes(t.id) : undefined} onClick={pin ? () => setPrefs({ favs: favs.includes(t.id) ? favs.filter(x => x !== t.id) : [...favs, t.id] }) : t.run ?? (() => st().set({ tool: t.id }))} className={t.on ? 'on' : ''}>{t.icon}<span>{t.name}</span>{favs.includes(t.id) ? <Star className="fav" /> : t.ai && !pin && <em>IA</em>}</button>)}</div>{q && !found.length && <p className="hint">Nenhuma ferramenta deste clipe tem esse nome.</p>}</>}</div>
  </aside>
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Outras palavras que as pessoas usam para procurar cada ferramenta. */
const WORDS: Record<string, string> = {
  split: 'cortar corte separar partir', frame: 'mover tamanho girar rotação espelhar zoom centralizar', crop: 'cortar bordas enquadrar', speed: 'câmera lenta acelerar rápido slow curva velocity', matte: 'tirar apagar fundo pessoa tela verde', volume: 'som alto baixo mudo silenciar fade', noise: 'limpar chiado barulho', voice: 'voz fala microfone', silence: 'pausas jumpcut', beat: 'batida música sincronizar', eq: 'grave agudo', cap: 'legenda texto fala transcrever', filter: 'cor preto e branco efeito', color: 'brilho contraste saturação exposição temperatura luz', curves: 'cor rgb', lut: 'cor cinema cube', mask: 'recorte forma círculo', blurs: 'desfocar borrar censura pixel mosaico', chroma: 'fundo verde azul tela', blend: 'transparência mesclar', anim: 'entrada saída movimento', keys: 'quadro-chave movimento animar', trans: 'passagem emenda', scenes: 'dividir detectar', freeze: 'parar pausar foto quadro', rev: 'reverso ao contrário trás', ext: 'áudio extrair som', where: 'pip sobrepor camada', rep: 'trocar mídia', dup: 'copiar', del: 'apagar remover lixeira', dur: 'tempo', art: 'cor texto figurinha contorno', preset: 'estilo pronto', font: 'letra peso', look: 'sombra borda fundo', join: 'unir colar', sync: 'alinhar',
}
/** Blocos de adicionar: cada cor é a mesma da trilha que o bloco cria. */
function Pads() {
  const sheet = (s: 'effect' | 'record' | 'captions' | 'art' | 'sounds') => () => st().set({ sheet: s })
  const pads: [string, string, ReactNode, () => void][] = [
    ['main', 'Mídia', <Film />, () => void A.addMedia('main', ACCEPT.video)], ['audio', 'Áudio', <Music />, () => void A.addMedia('audio', ACCEPT.audio)],
    ['text', 'Texto', <Type />, () => A.addText()], ['layer', 'Camada', <Layers />, () => void A.addMedia('layer', ACCEPT.video)],
    ['effect', 'Efeito', <Sparkles />, sheet('effect')], ['rec', 'Narração', <Mic />, sheet('record')],
  ]
  return <aside className="panel pads-panel" aria-label="Adicionar"><div className="pads">{pads.map(([k, n, i, f]) => <button key={n} className={`pad k-${k}`} onClick={f}>{i}<span>{n}</span></button>)}
    <button className="pad k-text" onClick={sheet('captions')}><Captions /><span>Legendas automáticas</span><em>IA</em></button><button className="pad k-layer" onClick={sheet('art')}><Sticker /><span>Figurinhas</span></button><button className="pad k-audio last" onClick={sheet('sounds')}><Waves /><span>Sons e trilhas</span></button></div></aside>
}

function toolsFor(c: Clip): Tool[] {
  const p = st().project!, main = T.isMain(p, c), snd = T.hasAudio(p, c), i = (E: typeof Film) => <E />, nx = T.nextOnTrack(p, c), join = T.canJoin(p, c, nx)
  const del: Tool = { id: 'del', name: 'Excluir', icon: i(Trash2), run: A.remove }, dup: Tool = { id: 'dup', name: 'Duplicar', icon: i(Copy), run: A.duplicate }
  const lookT: Tool[] = [{ id: 'copylook', name: 'Copiar ajustes', icon: i(Pipette), run: A.copyLook }, ...(A.lookParts().length ? [{ id: 'pastelook', name: 'Colar ajustes', icon: i(ClipboardPaste) }] : [])]
  const j: Tool[] = join ? [{ id: 'join', name: c.caption ? 'Unir à próxima' : 'Juntar', icon: i(Combine), run: () => A.join(c.id) }] : []
  const sp: Tool = { id: 'split', name: 'Dividir', icon: i(SplitSquareHorizontal), run: A.split }
  const audio: Tool[] = snd ? [{ id: 'volume', name: 'Volume', icon: i(Volume2) }, { id: 'noise', name: 'Tirar ruído', icon: i(AudioLines), on: c.denoise?.on, ai: true }, { id: 'voice', name: 'Melhorar voz', icon: i(MicVocal), on: c.voice?.on }, { id: 'silence', name: 'Cortar silêncios', icon: i(AudioWaveform), ai: true }, { id: 'beat', name: 'Ritmo', icon: i(Drum), on: !!T.getAsset(p, c.assetId)?.beats }, { id: 'eq', name: 'Equalizador', icon: i(SlidersVertical), on: c.eq.some(Boolean) }] : []
  const cap: Tool[] = snd ? [{ id: 'cap', name: 'Legendar', icon: i(Captions), ai: true, run: () => st().set({ sheet: 'captions' }) }] : []
  const lk: Tool[] = T.partner(p, c) ? [{ id: 'unlink', name: c.type === 'audio' ? 'Desligar do vídeo' : 'Desligar do som', icon: i(Link2Off), on: true, run: () => A.unlink(c.id) }] : []
  const rev: Tool = { id: 'rev', name: c.reversed ? 'Desinverter' : 'Inverter', icon: i(Rewind), on: !!c.reversed, run: () => void A.reverse() }
  const anim: Tool = { id: 'anim', name: 'Animação', icon: i(CirclePlay), on: [c.animIn, c.animOut, c.animLoop].some(a => a.id !== 'none') }, frame: Tool = { id: 'frame', name: 'Posição', icon: i(Move) }, keys: Tool = { id: 'keys', name: 'Keyframes', icon: i(Diamond), on: c.keys.length > 0 || !!c.auto }
  if (c.type === 'audio') return [sp, ...audio, { id: 'speed', name: 'Velocidade e tom', icon: i(Gauge), on: c.speed !== 1 || !!c.ramp || c.pitch !== 0 }, { id: 'sync', name: 'Sincronizar', icon: i(Link2) }, ...lk, ...cap, rev, { id: 'rep', name: 'Substituir', icon: i(Replace), run: () => void A.replaceMedia(ACCEPT.audio) }, ...j, ...lookT, dup, del]
  if (c.type === 'text') return [{ id: 'text', name: 'Editar texto', icon: i(FileText) }, { id: 'preset', name: 'Modelos', icon: i(LayoutTemplate) }, { id: 'font', name: 'Fonte', icon: i(Type) }, { id: 'look', name: 'Cor e contorno', icon: i(PaintBucket) }, anim, frame, keys, sp, ...j,
    ...(c.caption ? [{ id: 'all', name: 'Estilo em todas', icon: i(WandSparkles), run: A.styleToAll }, { id: 'srt', name: 'Salvar SRT', icon: i(Captions), run: () => void A.exportSrt() }] : []), ...lookT, dup, del]
  if (c.type === 'effect') return [{ id: 'effect', name: 'Ajustar', icon: i(Sparkles) }, frame, anim, keys, sp, ...j, ...lookT, dup, del]
  if (T.getAsset(p, c.assetId)?.art) return [{ id: 'art', name: 'Cor e texto', icon: i(Sticker) }, frame, anim, keys, { id: 'blend', name: 'Opacidade', icon: i(Blend) }, { id: 'dur', name: 'Duração', icon: i(TimerReset) }, { id: 'mask', name: 'Máscara', icon: i(ScanEye), on: !!c.mask && c.mask.type !== 'none' }, { id: 'blurs', name: 'Desfoque', icon: i(Droplet), on: c.adj.blur > 0 || c.adj.mosaic > 0 }, sp, ...j, ...lookT, dup, del]
  const vid = c.type === 'video'
  return [sp, frame, { id: 'crop', name: 'Recortar', icon: i(Crop), on: Object.values(c.crop).some(Boolean) }, ...(vid ? [{ id: 'speed', name: 'Velocidade', icon: i(Gauge), on: c.speed !== 1 || !!c.ramp }] : []), { id: 'matte', name: 'Remover fundo', icon: i(ScanFace), on: !!c.matte?.on, ai: true }, ...audio, ...cap,
    { id: 'filter', name: 'Filtros', icon: i(Palette), on: c.filter.id !== 'none' }, { id: 'color', name: 'Cor e luz', icon: i(SunMedium) }, { id: 'curves', name: 'Curvas', icon: i(Spline), on: !!c.curves }, { id: 'lut', name: 'LUT', icon: i(SwatchBook), on: !!c.lut }, { id: 'mask', name: 'Máscara', icon: i(ScanEye), on: !!c.mask && c.mask.type !== 'none' }, { id: 'blurs', name: 'Desfoque', icon: i(Droplet), on: c.adj.blur > 0 || c.adj.mosaic > 0 },
    { id: 'chroma', name: 'Chroma key', icon: i(ScanLine), on: c.chroma.on }, { id: 'blend', name: 'Opacidade', icon: i(Blend) }, anim, keys, ...(main && c !== T.mainClips(p)[0] ? [{ id: 'trans', name: 'Transição', icon: i(Blend), on: !!c.trans }] : []),
    ...(vid ? [{ id: 'scenes', name: 'Achar cenas', icon: i(Clapperboard) }, { id: 'freeze', name: 'Congelar', icon: i(Snowflake), run: () => void A.freeze() }, rev, ...(lk.length ? lk : snd ? [{ id: 'ext', name: 'Separar som', icon: i(Unlink), run: A.extractAudio }] : [])] : [{ id: 'dur', name: 'Duração', icon: i(TimerReset) }]),
    { id: 'where', name: main ? 'Virar camada' : 'Pôr na principal', icon: i(Layers), run: () => commit(d => { const x = T.getClip(d, c.id)!; if (main) { const t = x.start; const before = T.mainPositions(d); delete x.trans; x.trackId = ''; x.tf.scale *= 0.5; x.start = t; T.placeOnFreeTrack(d, x); T.relayout(d, before, [x.id]) } else { T.moveClip(d, x.id, x.start, d.tracks[0].id); T.pruneTracks(d) } }) },
    { id: 'rep', name: 'Substituir', icon: i(Replace), run: () => void A.replaceMedia(ACCEPT.video) }, ...j, ...lookT, dup, del]
}

function Editor({ c, tool }: { c: Clip; tool: string }) {
  switch (tool) {
    case 'frame': return <Frame c={c} />
    case 'keys': return <Keys c={c} />
    case 'crop': return <>{([['l', 'Esquerda', 'r'], ['r', 'Direita', 'l'], ['t', 'Topo', 'b'], ['b', 'Base', 't']] as const).map(([k, n, o]) => <KSlider c={c} path={'crop.' + k} key={k} label={n} value={c.crop[k]} min={0} max={0.9} onChange={v => edit(x => { x.crop[k] = Math.min(v, 0.95 - x.crop[o]) }, 'crop' + k)} />)}<button className="btn" onClick={() => edit(x => { ['l', 't', 'r', 'b'].forEach(k => T.dropAuto(x, 'crop.' + k)); x.crop = { l: 0, t: 0, r: 0, b: 0 } })}><RotateCcw />Desfazer recorte</button></>
    case 'speed': return <Speed c={c} />
    case 'volume': return <Volume c={c} />
    case 'silence': return <Silence c={c} />
    case 'scenes': return <Scenes c={c} />
    case 'voice': return <Voice c={c} />
    case 'noise': return <Noise c={c} />
    case 'eq': return <Eq c={c} />
    case 'sync': return <Sync c={c} />
    case 'filter': return <><div className="looks">{FILTERS.map(f => <button key={f.id} aria-pressed={c.filter.id === f.id} className={c.filter.id === f.id ? 'on' : ''} onClick={() => edit(x => { x.filter.id = f.id })}><i style={swatch(f)} /><span>{f.name}</span></button>)}</div>{c.filter.id !== 'none' && <KSlider c={c} path="filter.amount" label="Intensidade" value={c.filter.amount} min={0} max={1} def={1} onChange={v => edit(x => { x.filter.amount = v }, 'fa')} />}<MyLooks c={c} /></>
    case 'curves': return <CurvesEd c={c} />
    case 'lut': return <LutEd c={c} />
    case 'mask': return <MaskEd c={c} />
    case 'color': return <><AdjS c={c} items={[['exposure', 'Exposição'], ['brightness', 'Brilho'], ['contrast', 'Contraste'], ['saturation', 'Saturação'], ['temp', 'Temperatura'], ['tint', 'Matiz'], ['highlights', 'Luzes'], ['shadows', 'Sombras']]} /><AdjS c={c} pos items={[['vignette', 'Vinheta'], ['sharpen', 'Nitidez']]} /><button className="btn" onClick={() => edit(x => { Object.keys(x.auto ?? {}).filter(k => /^adj\.(?!blur|mosaic)/.test(k)).forEach(k => T.dropAuto(x, k)); x.adj = { ...adj0(), blur: x.adj.blur, mosaic: x.adj.mosaic } })}><RotateCcw />Restaurar cores</button></>
    case 'blurs': return <><AdjS c={c} pos items={[['blur', 'Desfoque'], ['mosaic', 'Mosaico']]} /><p className="hint">Vale para o clipe inteiro. Para esconder só uma parte da imagem, use Efeito › Mosaico.</p></>
    case 'chroma': return <><Toggle label="Remover cor de fundo" on={c.chroma.on} onChange={v => edit(x => { x.chroma.on = v })} />{c.chroma.on && <><Color label="Cor removida" value={c.chroma.color} onChange={v => edit(x => { x.chroma.color = v }, 'cc')} /><div className="btns"><button className="btn" onClick={() => edit(x => { x.chroma = { ...chroma0(), on: true } })}>Verde</button><button className="btn" onClick={() => edit(x => { x.chroma = { ...chroma0(), on: true, color: '#0047d0' } })}>Azul</button><button className="btn" onClick={() => void pickColor(c)}>Detectar do vídeo</button></div>
      <KSlider c={c} path="chroma.similarity" label="Alcance" value={c.chroma.similarity} def={0.35} min={0.02} max={1} onChange={v => edit(x => { x.chroma.similarity = v }, 'c1')} /><Slider label="Suavidade" value={c.chroma.smooth} def={0.12} min={0} max={1} onChange={v => edit(x => { x.chroma.smooth = v }, 'c2')} /><Slider label="Limpar reflexo" value={c.chroma.spill} def={0.5} min={0} max={1} onChange={v => edit(x => { x.chroma.spill = v }, 'c3')} /></>}</>
    case 'blend': return <Blending c={c} />
    case 'anim': return <Anims c={c} />
    case 'trans': return <TransPicker c={c} />
    case 'dur': return <Slider label="Duração" value={c.dur} def={4} min={0.2} max={30} step={0.1} fmt={v => num(v, 1)} onChange={v => commit(p => T.trimClip(p, c.id, 'r', T.getClip(p, c.id)!.start + v), 'dur' + c.id, true)} />
    case 'effect': return <Effect c={c} />
    case 'text': return <TextEdit c={c} />
    case 'preset': return <><div className="presets">{PRESETS.map(q => <button key={q.id} onClick={() => edit(x => applyPreset(x, q.id))} style={{ fontFamily: `"${q.style.font}"`, fontWeight: q.style.weight ?? (q.style.bold ? 700 : 400), color: q.style.color, textTransform: q.style.upper ? 'uppercase' : 'none', background: q.style.bg?.on ? q.style.bg.color : undefined, WebkitTextStroke: q.style.stroke?.on ? `3px ${q.style.stroke.color}` : undefined, paintOrder: 'stroke', textShadow: q.style.shadow?.on ? `0 0 8px ${q.style.shadow.color ?? '#000'}` : undefined }}>{q.name}</button>)}</div>{c.caption && <button className="btn main" onClick={A.styleToAll}><WandSparkles />Aplicar a todas as legendas</button>}</>
    case 'font': return <FontPicker c={c} />
    case 'beat': return <Beat c={c} />
    case 'art': return <ArtEd c={c} />
    case 'matte': return <MatteEd c={c} />
    case 'look': return <Look c={c} />
    case 'pastelook': return <PasteLook list={[c.id]} />
  }
  return null
}
const swatch = (f: (typeof FILTERS)[number]) => { const g = f.gain ?? [1, 1, 1], l = f.lift ?? [0, 0, 0], q = (a: number[]) => { let r = a.map((x, i) => x * g[i] + l[i] * 255); const m = (r[0] + r[1] + r[2]) / 3; r = r.map(x => ((m + (x - m) * (f.sat ?? 1)) - 128) * (f.con ?? 1) + 128 + (f.fade ?? 0) * 120); return `rgb(${r.map(x => Math.round(Math.max(0, Math.min(255, x)))).join()})` }; return { background: `linear-gradient(160deg, ${q([250, 196, 130])} 0 34%, ${q([92, 150, 196])} 34% 62%, ${q([46, 88, 58])} 62%)` } }
const AdjS = ({ c, items, pos }: { c: Clip; items: [keyof Adjust, string][]; pos?: boolean }) => <>{items.map(([k, n]) => <KSlider c={c} path={'adj.' + k} key={k} label={n} value={c.adj[k] ?? 0} min={pos ? 0 : -1} max={1} onChange={v => edit(x => { x.adj[k] = v }, 'adj' + k)} />)}</>

async function pickColor(c: Clip) {
  // usa a cor mais comum nas bordas do quadro, onde o fundo costuma aparecer
  const { grabFrame } = await import('../engine/derive'); const { loadImage } = await import('../media/assets'); const { deleteMedia } = await import('../media/platform')
  const a = T.getAsset(st().project!, c.assetId)!, f = a.kind === 'image' ? a : await grabFrame(a, T.sourceTime(c, Math.min(T.end(c) - 0.05, Math.max(c.start, clock.t)))), b = await loadImage(f)
  const o = new OffscreenCanvas(48, 48), g = o.getContext('2d')!; g.drawImage(b, 0, 0, 48, 48); b.close(); if (f !== a) void deleteMedia(f.path!)
  const d = g.getImageData(0, 0, 48, 48).data, bins = new Map<number, number[]>()
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) { if (x > 4 && x < 43 && y > 5) continue; const i = (y * 48 + x) * 4, k = (d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5), q = bins.get(k) ?? [0, 0, 0, 0]; q[0] += d[i]; q[1] += d[i + 1]; q[2] += d[i + 2]; q[3]++; bins.set(k, q) }
  const [r, gg, bb, n] = [...bins.values()].sort((x, y) => y[3] - x[3])[0], hex = '#' + [r, gg, bb].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('')
  edit(x => { x.chroma.color = hex })
}
function Frame({ c }: { c: Clip }) {
  const t = useClock(), v = T.transformAt(c, Math.max(0, Math.min(c.dur, t - c.start))), eff = c.type === 'effect'
  return <>
    <Slider label="Tamanho" value={v.scale} def={1} min={0.05} max={4} step={0.01} onChange={x => A.transform({ scale: x }, 'sc')} />
    <Slider label="Rotação" value={v.rotation} min={-180} max={180} step={1} fmt={x => `${Math.round(x)}`} onChange={x => A.transform({ rotation: x }, 'ro')} />
    <Slider label="Horizontal" value={v.x} min={-1} max={1} step={0.005} onChange={x => A.transform({ x }, 'px')} /><Slider label="Vertical" value={v.y} min={-1} max={1} step={0.005} onChange={y => A.transform({ y }, 'py')} />
    <div className="btns"><button className="btn" onClick={() => A.transform({ x: 0 })}><AlignCenterVertical />Centro H</button><button className="btn" onClick={() => A.transform({ y: 0 })}><AlignCenterHorizontal />Centro V</button><button className="btn" onClick={() => A.transform({ rotation: Math.round(v.rotation / 90) * 90 === 180 ? -90 : Math.round(v.rotation / 90) * 90 + 90 })}>Girar 90°</button>
      {!eff && <><button className={`btn ${c.flipH ? 'on' : ''}`} onClick={() => edit(x => { x.flipH = !x.flipH })}><FlipHorizontal2 />Espelhar</button><button className={`btn ${c.flipV ? 'on' : ''}`} onClick={() => edit(x => { x.flipV = !x.flipV })}><FlipVertical2 />Virar</button></>}
      <button className="btn" onClick={() => edit(x => { x.tf = { ...tf0(), opacity: x.tf.opacity }; x.keys = [] })}><RotateCcw />Restaurar</button></div>
    {(c.type === 'video' || c.type === 'image') && <Row label="Encaixe"><Seg value={c.fit} options={[['contain', 'Mostrar tudo'], ['cover', 'Preencher']]} onChange={f => edit(x => { x.fit = f })} /></Row>}
    {c.type === 'text' && <div className="nine" aria-label="Posição na tela">{[-0.36, 0, 0.36].flatMap(y => [-0.28, 0, 0.28].map(x => <button key={`${x}${y}`} aria-label={`Posição ${x},${y}`} onClick={() => A.transform({ x, y })} />))}</div>}
  </>
}
const AUTO: Record<string, string> = { 'crop.l': 'Recorte à esquerda', 'crop.r': 'Recorte à direita', 'crop.t': 'Recorte no topo', 'crop.b': 'Recorte na base', 'filter.amount': 'Filtro', 'effect.amount': 'Intensidade do efeito', 'effect.v': 'Ajuste do efeito', 'effect.w': 'Largura da área', 'effect.h': 'Altura da área', 'chroma.similarity': 'Chroma key', 'lut.amount': 'LUT', 'mask.x': 'Máscara, horizontal', 'mask.y': 'Máscara, vertical', 'mask.w': 'Máscara, largura', 'mask.h': 'Máscara, altura', 'mask.rot': 'Máscara, rotação', 'mask.feather': 'Máscara, borda', 'adj.exposure': 'Exposição', 'adj.brightness': 'Brilho', 'adj.contrast': 'Contraste', 'adj.saturation': 'Saturação', 'adj.temp': 'Temperatura', 'adj.tint': 'Matiz', 'adj.highlights': 'Luzes', 'adj.shadows': 'Sombras', 'adj.vignette': 'Vinheta', 'adj.sharpen': 'Nitidez', 'adj.blur': 'Desfoque', 'adj.mosaic': 'Mosaico' }
function Keys({ c }: { c: Clip }) {
  const t = useClock(), lt = t - c.start, k = T.keyNear(c, lt), autos = Object.entries(c.auto ?? {}).flatMap(([a, l]) => l.filter(z => Math.abs(z.t - lt) <= 0.04).map(z => [a, z] as const)), inside = lt >= 0 && lt <= c.dur
  const go = (d: 1 | -1) => { const ks = d > 0 ? c.keys.filter(x => x.t > lt + 0.02) : c.keys.filter(x => x.t < lt - 0.02).reverse(); if (ks[0]) player.seek(c.start + ks[0].t) }
  const move = (b: { scale: number; x?: number }) => edit(x => { const v = { ...x.tf }; x.keys = [{ ...v, t: 0, ease: 'inout' }, { ...v, scale: v.scale * b.scale, x: v.x + (b.x ?? 0), t: x.dur, ease: 'inout' }] })
  return <><p className="hint">Marque um ponto, avance e mude posição, tamanho, rotação ou opacidade. O movimento entre os pontos é automático.</p>
    <button className={`btn main ${k ? 'on' : ''}`} disabled={!inside} onClick={A.toggleKey}><Diamond />{k ? 'Remover keyframe' : 'Marcar keyframe aqui'}</button>
    <div className="btns"><button className="btn" onClick={() => go(-1)} disabled={!c.keys.length}>Anterior</button><button className="btn" onClick={() => go(1)} disabled={!c.keys.length}>Próximo</button><button className="btn" disabled={!c.keys.length} onClick={() => edit(x => { x.tf = T.transformAt(x, 0); x.keys = [] })}>Limpar</button></div>
    {(k || autos.length > 0) && <EaseEd value={k?.ease ?? autos[0][1].ease} onChange={(e, key) => edit(x => { const q = T.keyNear(x, lt); if (q) q.ease = e; for (const l of Object.values(x.auto ?? {})) { const z = l.find(z => Math.abs(z.t - lt) <= 0.04); if (z) z.ease = e } }, key)} />}
    {c.auto && <><h3>Ajustes animados</h3><div className="btns">{Object.keys(c.auto).map(a => <button key={a} className="btn" title="Tirar a animação deste ajuste" onClick={() => edit(x => T.dropAuto(x, a))}><X />{AUTO[a] ?? a}</button>)}</div></>}
    <p className="hint">Cor, filtro, efeito, recorte, desfoque e máscara também podem mudar com o tempo: toque no losango ao lado do controle.</p>
    <h3>Movimentos prontos</h3><div className="btns"><button className="btn" onClick={() => move({ scale: 1.25 })}>Aproximar</button><button className="btn" onClick={() => edit(x => { const v = { ...x.tf }; x.keys = [{ ...v, scale: v.scale * 1.25, t: 0, ease: 'inout' }, { ...v, t: x.dur, ease: 'inout' }] })}>Afastar</button><button className="btn" onClick={() => edit(x => { const v = { ...x.tf, scale: x.tf.scale * 1.2 }; x.keys = [{ ...v, x: v.x - 0.08, t: 0, ease: 'inout' }, { ...v, x: v.x + 0.08, t: x.dur, ease: 'inout' }] })}>Passear</button></div></>
}
function Speed({ c }: { c: Clip }) {
  const set = (v: number) => commit(p => T.setSpeed(p, c.id, v), 'speed' + c.id, true)
  const [tab, setTab] = useState(c.ramp ? 'curva' : 'fixa')
  if (tab === 'curva') return <><Seg value={tab} options={[['fixa', 'Constante'], ['curva', 'Curva']]} onChange={setTab} /><RampEd c={c} />{T.hasAudio(st().project!, c) && <Toggle label="Manter o tom da voz" on={c.keepPitch} onChange={v => edit(x => { x.keepPitch = v })} />}</>
  return <><Seg value={tab} options={[['fixa', 'Constante'], ['curva', 'Curva']]} onChange={setTab} /><Slider label={c.ramp ? 'Velocidade média' : 'Velocidade'} value={Math.log2(c.speed)} min={-3.32} max={4} step={0.01} fmt={v => (2 ** v).toFixed(2)} parse={n => Math.log2(Math.max(0.1, n))} onChange={v => set(Math.abs(v) < 0.04 ? 1 : Math.round(2 ** v * 100) / 100)} />
    <Chips items={['0.1', '0.25', '0.5', '0.75', '1', '1.5', '2', '4', '8', '16'].map(x => [x, x.replace('.', ',') + 'x'] as const)} value={String(c.speed)} onPick={x => set(+x)} />
    <p className="hint">Duração: {sec(c.dur)}. Abaixo de 1x é câmera lenta, acima é acelerado.</p>
    {T.hasAudio(st().project!, c) && <><Toggle label="Manter o tom da voz" on={c.keepPitch} onChange={v => edit(x => { x.keepPitch = v })} /><Slider label="Tom (semitons)" value={c.pitch} min={-12} max={12} step={1} fmt={v => `${Math.round(v)}`} onChange={v => edit(x => { x.pitch = v }, 'pitch')} /></>}</>
}
function Volume({ c }: { c: Clip }) {
  const t = useClock(), lt = t - c.start, k = c.volKeys.find(x => Math.abs(x.t - lt) < 0.05), half = c.dur / 2
  return <><Toggle label="Silenciar" on={c.muted} onChange={v => edit(x => { x.muted = v })} /><Slider label="Volume" value={c.volume} def={1} min={0} max={3} step={0.01} onChange={v => edit(x => { x.volume = v }, 'vol')} />
    <Slider label="Surgir (fade-in)" value={c.fadeIn} min={0} max={Math.min(10, half)} step={0.05} fmt={v => num(v, 1)} onChange={v => edit(x => { x.fadeIn = v; T.clampFades(x) }, 'fi')} /><Slider label="Sumir (fade-out)" value={c.fadeOut} min={0} max={Math.min(10, half)} step={0.05} fmt={v => num(v, 1)} onChange={v => edit(x => { x.fadeOut = v; T.clampFades(x) }, 'fo')} />
    <button className="btn" onClick={() => void A.levelVolume([c.id])}>Igualar ao padrão do YouTube</button>
    <h3>Volume ao longo do tempo</h3>
    <Slider label={k ? 'Volume neste ponto' : 'Volume aqui'} value={T.volumeKeyAt(c, lt)} def={1} min={0} max={2} step={0.01} onChange={v => edit(x => { const l = Math.max(0, Math.min(x.dur, clock.t - x.start)), q = x.volKeys.find(z => Math.abs(z.t - l) < 0.05); if (q) q.v = v; else { x.volKeys.push({ t: l, v }); x.volKeys.sort((a, b) => a.t - b.t) } }, 'vk')} />
    <div className="btns"><button className="btn" disabled={!k} onClick={() => edit(x => { x.volKeys = x.volKeys.filter(z => Math.abs(z.t - lt) >= 0.05) })}>Remover ponto</button><button className="btn" disabled={!c.volKeys.length} onClick={() => edit(x => { x.volKeys = [] })}>Limpar {c.volKeys.length} pontos</button></div></>
}
function Noise({ c }: { c: Clip }) {
  const d = c.denoise, [amt, setAmt] = useState(d?.amount ?? 0.85)
  const others = st().project!.clips.filter(x => x.trackId === c.trackId && T.hasAudio(st().project!, x))
  return <><p className="hint">Separa a voz de ventilador, computador, ar-condicionado e chiado. Funciona no próprio aparelho, e o arquivo original não muda.</p>
    {!d ? <><Slider label="Intensidade" value={amt} def={0.85} min={0.1} max={1} onChange={setAmt} /><button className="btn main" onClick={() => void A.denoise([c.id], amt)}><AudioLines />Remover ruído</button></>
      : <><Row label="Ouvir"><Seg value={d.on ? 'b' : 'a'} options={[['a', 'Original'], ['b', 'Tratado']]} onChange={v => edit(x => { x.denoise!.on = v === 'b' })} /></Row><Slider label="Intensidade" value={d.amount} def={0.85} min={0} max={1} onChange={v => edit(x => { x.denoise!.amount = v }, 'dn')} /><p className="hint">Se a voz ficar abafada, diminua a intensidade.</p><button className="btn" onClick={() => edit(x => { delete x.denoise })}><RotateCcw />Voltar ao original</button></>}
    {others.length > 1 && <button className="btn" onClick={() => void A.denoise(others.map(x => x.id), d?.amount ?? amt)}>Aplicar à trilha inteira ({others.length} clipes)</button>}</>
}
const EQP = [['0,0,0,0,0', 'Plano'], ['-6,0,2,4,2', 'Voz clara'], ['8,4,0,0,0', 'Graves'], ['0,0,0,4,7', 'Agudos'], ['5,2,-2,2,5', 'Música'], ['-12,-4,6,2,-12', 'Telefone'], ['4,3,0,-3,-5', 'Quente']] as const
const Eq = ({ c }: { c: Clip }) => <><Chips items={EQP} value={c.eq.join()} onPick={v => edit(x => { x.eq = v.split(',').map(Number) })} />{['Graves 60 Hz', 'Corpo 230 Hz', 'Médios 910 Hz', 'Presença 3,6 kHz', 'Brilho 12 kHz'].map((n, i) => <Slider key={n} label={n} value={c.eq[i]} min={-12} max={12} step={0.5} fmt={v => num(v, 1)} onChange={v => edit(x => { x.eq[i] = v }, 'eq' + i)} />)}</>
function Sync({ c }: { c: Clip }) {
  const nudge = (d: number) => commit(p => { const x = T.getClip(p, c.id)!; T.moveClip(p, c.id, Math.max(0, x.start + d), x.trackId) }), f = 1 / st().project!.fps
  return <><p className="hint">Gravou o som em outro aparelho? O TEKU compara as ondas com o som do vídeo e encaixa o áudio no lugar certo.</p><button className="btn main" onClick={() => void A.autoSync()}><Link2 />Sincronizar com o vídeo</button><h3>Ajuste fino</h3><div className="btns"><button className="btn" onClick={() => nudge(-f)}>−1 quadro</button><button className="btn" onClick={() => nudge(-0.01)}>−10 ms</button><button className="btn" onClick={() => nudge(0.01)}>+10 ms</button><button className="btn" onClick={() => nudge(f)}>+1 quadro</button></div></>
}
function Blending({ c }: { c: Clip }) { const t = useClock(), v = T.transformAt(c, Math.max(0, t - c.start)); return <><Slider label="Opacidade" value={v.opacity} def={1} min={0} max={1} onChange={x => A.transform({ opacity: x }, 'op')} /><h3>Mesclagem com o que está atrás</h3><Chips items={BLENDS} value={c.blend} onPick={b => edit(x => { x.blend = b })} /></> }
function Anims({ c }: { c: Clip }) {
  const [w, setW] = useState<'animIn' | 'animOut' | 'animLoop'>('animIn'), a = c[w], loop = w === 'animLoop'
  const play = () => { const t = w === 'animOut' ? T.end(c) - a.dur - 0.2 : c.start; player.pause(); player.seek(Math.max(0, t)); void player.play() }
  return <><Seg value={w} options={[['animIn', 'Entrada'], ['animLoop', 'Contínua'], ['animOut', 'Saída']]} onChange={setW} /><Chips items={loop ? ANIMS_LOOP : ANIMS_INOUT.filter(x => c.type === 'text' || x[0] !== 'type')} value={a.id} onPick={id => { edit(x => { x[w].id = id }); play() }} />{a.id !== 'none' && <Slider label={loop ? 'Ciclo' : 'Duração'} value={a.dur} def={loop ? 1 : 0.5} min={0.1} max={loop ? 6 : Math.min(5, c.dur)} step={0.05} fmt={v => num(v, 1)} onChange={v => edit(x => { x[w].dur = v }, 'ad')} />}</>
}
function Effect({ c }: { c: Clip }) {
  const e = c.effect!, d = fxDef(e.id), set = (f: (x: NonNullable<Clip['effect']>) => void, k = '') => edit(x => f(x.effect!), k), n = d?.knob
  const timeless = d ? d.still || d.hist === 'rastro' || ['aproxima', 'vertigem'].includes(d.id) : ['mosaic', 'blur', 'mirror', 'vignette', 'edges', 'poster', 'negative'].includes(e.id)
  return <><KSlider c={c} path="effect.amount" label="Intensidade" value={e.amount} def={0.6} min={0} max={1} onChange={v => set(x => { x.amount = v }, 'ea')} />{!timeless && <Slider label="Velocidade" value={e.speed} def={1} min={0.1} max={4} step={0.05} fmt={v => num(v, 2)} onChange={v => set(x => { x.speed = v }, 'es')} />}
    {n && <KSlider c={c} path="effect.v" label={n.name} value={e.v ?? n.def} def={n.def} min={n.min} max={n.max} step={n.step ?? 0.01} fmt={n.step ? v => String(Math.round(v)) : undefined} onChange={v => set(x => { x.v = v }, 'ek')} />}
    {d?.colors?.map((q, i) => q && <Color key={i} label={d.colors!.length > 1 ? `Cor ${i + 1}` : 'Cor'} value={(i ? e.c2 : e.c1) ?? q} onChange={v => set(x => { if (i) x.c2 = v; else x.c1 = v }, 'ec' + i)} />)}
    {d?.hist && <p className="hint">Este efeito aparece com o vídeo tocando e na exportação. Parado, mostra o quadro normal.</p>}
    {EFFECTS.find(x => x.id === e.id)?.flash && <p className="hint">{FLASH}</p>}
    <Row label="Área"><Seg value={e.region ? 1 : 0} options={[[0, 'Tela toda'], [1, 'Só uma parte']]} onChange={v => set(x => { x.region = !!v })} /></Row>
    {e.region && <><Row label="Forma"><Seg value={e.round ? 1 : 0} options={[[0, 'Retângulo'], [1, 'Oval']]} onChange={v => set(x => { x.round = !!v })} /></Row><KSlider c={c} path="effect.w" label="Largura" value={e.w} def={0.4} min={0.03} max={1.5} onChange={v => set(x => { x.w = v }, 'ew')} /><KSlider c={c} path="effect.h" label="Altura" value={e.h} def={0.4} min={0.03} max={1.5} onChange={v => set(x => { x.h = v }, 'eh')} /><Slider label="Borda suave" value={e.feather} def={0.05} min={0} max={1} onChange={v => set(x => { x.feather = v }, 'ef')} /></>}
    <h3>Trocar efeito</h3><FxGrid c={c} onPick={x => edit(y => { const q = y.effect!; q.id = x.id; delete q.c1; delete q.c2; delete q.v; if (y.auto) delete y.auto['effect.v']; y.name = x.name })} /></>
}
function TextEdit({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, caps = c.caption ? T.trackClips(p, c.trackId) : [], i = caps.findIndex(x => x.id === c.id)
  const go = (d: number) => { const n = caps[i + d]; if (n) { A.select(n.id, 'text'); player.seek(n.start + 0.02) } }
  return <><textarea aria-label="Texto" value={c.text} rows={3} autoFocus={!('ontouchstart' in window)} onFocus={e => { if (c.text === 'Seu texto') e.target.select() }} onKeyDown={e => e.stopPropagation()} onChange={e => { const v = e.target.value; edit(x => setText(x, v), 'txt') }} />
    {c.caption && <><div className="btns"><button className="btn" onClick={() => go(-1)} disabled={i < 1}>Anterior</button><span className="hint">{i + 1} de {caps.length}</span><button className="btn" onClick={() => go(1)} disabled={i >= caps.length - 1}>Próxima</button></div>
      <Slider label="Início (s)" value={c.start} min={Math.max(0, c.start - 2)} max={T.end(c) - 0.1} def={c.start} step={0.01} fmt={v => num(v, 2)} onChange={v => commit(q => T.trimClip(q, c.id, 'l', v), 'cs' + c.id, true)} /><Slider label="Fim (s)" value={T.end(c)} min={c.start + 0.1} max={T.end(c) + 2} def={T.end(c)} step={0.01} fmt={v => num(v, 2)} onChange={v => commit(q => T.trimClip(q, c.id, 'r', v), 'ce' + c.id, true)} /></>}</>
}
/** Ao corrigir uma legenda, mantém o tempo de cada palavra sempre que possível. */
export function setText(c: Clip, v: string) {
  c.text = v; if (!c.words) return
  const w = v.split(/\s+/).filter(Boolean), o = c.words; if (!w.length) return
  if (w.length === o.length) c.words = o.map((x, i) => ({ ...x, w: w[i] }))
  else { const a = o[0]?.t0 ?? 0, b = o.at(-1)?.t1 ?? c.dur, L = w.reduce((n, x) => n + x.length + 1, 0); let k = 0; c.words = w.map(x => { const t0 = a + (b - a) * k / L; k += x.length + 1; return { w: x, t0, t1: a + (b - a) * k / L } }) }
}
const sty = (f: (s: NonNullable<Clip['style']>) => void, k = '') => edit(x => { x.style ??= style0(); f(x.style) }, k)
function Look({ c }: { c: Clip }) {
  const s = c.style!
  return <><Color label="Cor do texto" value={s.color} onChange={v => sty(x => { x.color = v }, 'k1')} />
    <Toggle label="Contorno" on={s.stroke.on} onChange={v => sty(x => { x.stroke.on = v })} />{s.stroke.on && <><Color label="Cor do contorno" value={s.stroke.color} onChange={v => sty(x => { x.stroke.color = v }, 'k2')} /><Slider label="Espessura" value={s.stroke.width} def={8} min={1} max={30} step={0.5} fmt={v => num(v, 1)} onChange={v => sty(x => { x.stroke.width = v }, 'k3')} /></>}
    <Toggle label="Sombra" on={s.shadow.on} onChange={v => sty(x => { x.shadow.on = v })} />{s.shadow.on && <><Color label="Cor da sombra" value={s.shadow.color} onChange={v => sty(x => { x.shadow.color = v }, 'k4')} /><Slider label="Suavidade" value={s.shadow.blur} def={12} min={0} max={60} step={1} fmt={v => `${Math.round(v)}`} onChange={v => sty(x => { x.shadow.blur = v }, 'k5')} /><Slider label="Distância" value={s.shadow.y} def={4} min={-30} max={30} step={1} fmt={v => `${Math.round(v)}`} onChange={v => sty(x => { x.shadow.y = v; x.shadow.x = 0 }, 'k6')} /><Slider label="Força" value={s.shadow.opacity} def={0.6} min={0} max={1} onChange={v => sty(x => { x.shadow.opacity = v }, 'k7')} /></>}
    <Toggle label="Fundo" on={s.bg.on} onChange={v => sty(x => { x.bg.on = v })} />{s.bg.on && <><Color label="Cor do fundo" value={s.bg.color} onChange={v => sty(x => { x.bg.color = v }, 'k8')} /><Slider label="Opacidade" value={s.bg.opacity} def={0.65} min={0} max={1} onChange={v => sty(x => { x.bg.opacity = v }, 'k9')} /><Slider label="Cantos" value={s.bg.radius} def={14} min={0} max={80} step={1} fmt={v => `${Math.round(v)}`} onChange={v => sty(x => { x.bg.radius = v }, 'ka')} /><Slider label="Margem" value={s.bg.pad} def={18} min={0} max={80} step={1} fmt={v => `${Math.round(v)}`} onChange={v => sty(x => { x.bg.pad = v }, 'kb')} /></>}
    {c.words && <><h3>Palavra falada</h3><Chips items={[['none', 'Sem destaque'], ['color', 'Muda de cor'], ['box', 'Caixa'], ['reveal', 'Aparece ao falar']]} value={s.highlight.mode} onPick={v => sty(x => { x.highlight.mode = v as typeof x.highlight.mode })} />{(s.highlight.mode === 'color' || s.highlight.mode === 'box') && <Color label="Cor do destaque" value={s.highlight.color} onChange={v => sty(x => { x.highlight.color = v }, 'kc')} />}</>}
    {c.caption && <button className="btn main" onClick={A.styleToAll}><WandSparkles />Aplicar a todas as legendas</button>}</>
}
