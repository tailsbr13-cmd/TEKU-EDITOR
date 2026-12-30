/** Coleção de fontes: cada cartão mostra o texto do próprio clipe, com o estilo atual, antes de aplicar. */
import { memo, useMemo, useState } from 'react'
import { PaintBucket, Search } from 'lucide-react'
import type { Clip, TextStyle } from '../core/types'
import { style0 } from '../core/factory'
import { weightOf } from '../engine/text'
import { st, useStore } from './store'
import * as A from './actions'
import { FONT_GROUPS, FONTS, fontDef, fontLabel, nearWeight, WEIGHTS } from './fonts'
import { setPrefs, usePrefs } from './prefs'
import { num, Row, Seg, Slider } from './widgets'

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const sty = (f: (s: TextStyle) => void, k = '') => A.edit(x => { x.style ??= style0(); f(x.style) }, k)
const Card = memo(({ f, text, on, s }: { f: string; text: string; on: boolean; s: TextStyle }) => {
  const w = nearWeight(f, weightOf(s))
  return <button data-font={f} className={on ? 'on' : ''} aria-pressed={on} aria-label={fontLabel(f)} onClick={() => {
    sty(x => { x.font = f; if (fontDef(f)) { x.weight = fontDef(f)!.w.length > 1 ? nearWeight(f, weightOf(x)) : x.bold ? 700 : 400 } else delete x.weight })
    setPrefs({ fonts: [f, ...usePrefs.getState().fonts.filter(x => x !== f)].slice(0, 12) })
  }}><b style={{ fontFamily: `"${f}"`, fontWeight: w, fontStyle: s.italic ? 'italic' : undefined, textTransform: s.upper ? 'uppercase' : undefined, letterSpacing: `${s.spacing / s.size}em`, color: s.color, WebkitTextStroke: s.stroke.on ? `${Math.min(5, s.stroke.width * 44 / s.size)}px ${s.stroke.color}` : undefined, paintOrder: 'stroke fill', textShadow: s.shadow.on ? `0 1px 4px ${s.shadow.color}` : undefined }}>{text}</b><span>{fontLabel(f)}</span></button>
})
export function FontPicker({ c }: { c: Clip }) {
  const p = useStore(s => s.project)!, s = c.style!, mine = p.fonts.map(f => f.family), recent = usePrefs(x => x.fonts)
  const [g, setG] = useState(() => mine.includes(s.font) ? 'minhas' : fontDef(s.font)?.c ?? 'legenda'), [q, setQ] = useState('')
  const text = useMemo(() => { const w = (c.text ?? '').trim().split(/\s+/); let o = ''; for (const x of w) { if (o && (o + ' ' + x).length > 14) break; o = o ? `${o} ${x}` : x } return o.slice(0, 16) || 'Seu texto' }, [c.text])
  const list = q ? [...mine, ...FONTS.map(f => f.f)].filter(f => plain(fontLabel(f)).includes(plain(q))) : g === 'recentes' ? recent.filter(f => fontDef(f) || mine.includes(f)) : g === 'minhas' ? mine : FONTS.filter(f => f.c === g).map(f => f.f)
  const def = fontDef(s.font), many = (def?.w.length ?? 0) > 1, cur = weightOf(s)
  const tabs: [string, string][] = [...FONT_GROUPS.map(([a, b]) => [a, b] as [string, string]), ...(recent.length ? [['recentes', 'Recentes'] as [string, string]] : []), ...(mine.length ? [['minhas', 'Minhas'] as [string, string]] : [])]
  return <><label className="find"><Search /><input type="search" placeholder={`Procurar entre ${FONTS.length} fontes`} aria-label="Procurar fonte" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.stopPropagation()} /></label>
    {!q && <Seg label="Categoria" value={g} options={tabs} onChange={setG} />}
    <div className="fontg">{list.map(f => <Card key={f} f={f} text={text} on={s.font === f} s={s} />)}{!list.length && <p className="hint">Nenhuma fonte com esse nome. Você pode usar um arquivo seu.</p>}</div>
    <button className="btn" onClick={() => void A.addFont()}>Usar minha fonte (TTF, OTF)</button>
    {many && <><h3>Peso</h3><div className="weights" role="radiogroup" aria-label="Peso">{def!.w.map(w => <button key={w} role="radio" aria-checked={cur === w} aria-label={WEIGHTS[w]} title={WEIGHTS[w]} className={cur === w ? 'on' : ''} style={{ fontFamily: `"${s.font}"`, fontWeight: w }} onClick={() => sty(x => { x.weight = w; x.bold = w >= 600 })}>Aa<span>{w}</span></button>)}</div></>}
    <Slider label="Tamanho" value={s.size} def={90} min={16} max={320} step={1} fmt={v => `${Math.round(v)}`} onChange={v => sty(x => { x.size = v }, 'fs')} />
    <div className="btns">{!many && <button className={`btn ${cur >= 600 ? 'on' : ''}`} onClick={() => sty(x => { x.bold = weightOf(x) < 600; delete x.weight })}><b>Negrito</b></button>}<button className={`btn ${s.italic ? 'on' : ''}`} onClick={() => sty(x => { x.italic = !x.italic })}><i>Itálico</i></button><button className={`btn ${s.upper ? 'on' : ''}`} onClick={() => sty(x => { x.upper = !x.upper })}>MAIÚSCULAS</button></div>
    <Slider label="Entre letras" value={s.spacing} min={-5} max={40} step={0.5} fmt={v => num(v, 1)} onChange={v => sty(x => { x.spacing = v }, 'ls')} /><Slider label="Entre linhas" value={s.lineHeight} def={1.15} min={0.7} max={2.5} step={0.05} onChange={v => sty(x => { x.lineHeight = v }, 'lh')} />
    <Row label="Alinhar"><Seg value={s.align} options={[['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita']]} onChange={v => sty(x => { x.align = v })} /></Row><Slider label="Largura máxima" value={s.maxWidth} def={0.86} min={0.1} max={1} onChange={v => sty(x => { x.maxWidth = v }, 'mw')} />
    <button className="btn" onClick={() => st().set({ tool: 'look' })}><PaintBucket />Cor, contorno, sombra e fundo</button></>
}
