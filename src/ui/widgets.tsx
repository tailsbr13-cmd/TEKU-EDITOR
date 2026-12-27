import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { endGesture } from './store'

export function Mark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden><rect x="4" y="9" width="15" height="10" rx="2.5" fill="#4aa3c7" /><rect x="29" y="9" width="15" height="10" rx="2.5" fill="#e9b44c" /><path d="M17 5h14v13l-7 7-7-7z" fill="#ff6b4a" /><rect x="22" y="22" width="4" height="22" rx="2" fill="#ff6b4a" /></svg>
}
export function Slider(p: { label: string; value: number; min: number; max: number; step?: number; def?: number; fmt?: (v: number) => string; parse?: (n: number) => number; onChange: (v: number) => void }) {
  const { min, max, value } = p, step = p.step ?? (max - min) / 100, def = p.def ?? 0, pos = (v: number) => ((v - min) / (max - min)) * 100
  const [txt, setTxt] = useState<string | null>(null), f = p.fmt ?? (v => String(Math.round(v * 100)))
  const a = Math.min(pos(value), pos(def)), b = Math.max(pos(value), pos(def))
  return <label className="slider">
    <span className="slider-l">{p.label}</span>
    <input className="slider-v" aria-label={`${p.label}, valor`} value={txt ?? f(value)} inputMode="decimal" onFocus={e => { setTxt(f(value)); e.target.select() }} onChange={e => setTxt(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation() }}
      onBlur={() => { const n = parseFloat((txt ?? '').replace(',', '.')), one = parseFloat(f(1).replace(',', '.')) / 1 || 1; if (!isNaN(n) && txt !== f(value)) p.onChange(Math.min(max, Math.max(min, p.parse ? p.parse(n) : n / one))); setTxt(null) }} />
    <input type="range" aria-label={p.label} min={min} max={max} step={step} value={value} style={{ '--a': `${a}%`, '--b': `${b}%` } as React.CSSProperties} onChange={e => p.onChange(+e.target.value)} onPointerUp={endGesture} onDoubleClick={() => p.onChange(def)} />
  </label>
}
export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="row"><span>{label}</span><div className="row-c">{children}</div></div>
export const Toggle = ({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) =>
  <label className="toggle"><span>{label}</span><input type="checkbox" role="switch" checked={on} onChange={e => onChange(e.target.checked)} /><i /></label>
export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void; label?: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
}
const SW = ['#ffffff', '#111111', '#e2342d', '#ff8a1f', '#ffe11a', '#37c25a', '#21b6d7', '#3767e8', '#8a4be0', '#ff5fa2']
export const Color = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
  <div className="color"><span>{label}</span><div>{SW.map(c => <button key={c} aria-label={`Cor ${c}`} className={c === value ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} />)}<label className="color-x" style={{ background: value }} title="Outra cor"><input type="color" value={value} onChange={e => onChange(e.target.value)} aria-label={`${label}: outra cor`} /></label></div></div>
export const Chips = ({ items, value, onPick }: { items: readonly (readonly [string, string])[]; value: string; onPick: (id: string) => void }) =>
  <div className="chips">{items.map(([id, n]) => <button key={id} className={id === value ? 'on' : ''} aria-pressed={id === value} onClick={() => onPick(id)}>{n}</button>)}</div>
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const old = document.activeElement as HTMLElement | null; ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => { removeEventListener('keydown', k, true); old?.focus?.() } }, [])
  return <div className="veil" onPointerDown={e => e.target === e.currentTarget && onClose()}><div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal aria-label={title} tabIndex={-1} ref={ref}><header><h2>{title}</h2><button className="ic" onClick={onClose} aria-label="Fechar"><X /></button></header><div className="modal-b">{children}</div></div></div>
}
export const time = (t: number, fps = 0) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60), h = Math.floor(m / 60); const b = `${h ? h + ':' : ''}${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`; return fps ? `${b}.${String(Math.floor((t % 1) * 100 + 1e-6)).padStart(2, '0')}` : b }
