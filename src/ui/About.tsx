import { useEffect, useState } from 'react'
import { Keyboard } from 'lucide-react'
import { desktop, isTouch } from '../media/platform'
import { st } from './store'
import { COMMANDS, comboOf, keyOf } from './shortcuts'
import { DEFAULTS, setPrefs, usePrefs } from './prefs'
import { Mark, Modal, Row, Seg, Slider, Toggle } from './widgets'
declare const __VERSAO__: string

export const About = ({ close }: { close: () => void }) => <Modal title="Sobre" onClose={close}><div className="about"><Mark size={132} /><h1>TEKU <span>EDITOR</span></h1><p>Versão {__VERSAO__} para {desktop ? 'Windows' : isTouch ? 'Android' : 'navegador'}</p></div>
  <p className="hint">Seus vídeos ficam neste aparelho. Remoção de ruído e legendas e recorte de fundo também rodam aqui; só o modelo “Preciso” das legendas é baixado da internet, uma vez.</p>
  <p className="hint"><b>Privacidade:</b> o TEKU EDITOR não coleta nem envia dados pessoais, e não tem cadastro, anúncios nem rastreamento. O microfone só é usado enquanto você grava uma narração. O modelo “Preciso” vem do serviço Hugging Face, que recebe apenas os dados técnicos do download, como o endereço IP.</p>
  <p className="hint">Feito com Mediabunny, RNNoise, Whisper, ONNX Runtime, Transformers.js, React, Electron, Capacitor e ícones Lucide. O recorte de fundo usa MODNet e U²-Net (Apache-2.0). O FFmpeg (GPL-3.0) converte formatos antigos no Windows.</p><Licenses /></Modal>

function Licenses() {
  const [t, set] = useState('')
  return t ? <pre className="lic" tabIndex={0}>{t}</pre> : <button className="btn" onClick={() => void fetch('/licencas.txt').then(r => r.text()).then(set)}>Licenças das fontes e dos modelos</button>
}
export function Prefs({ close }: { close: () => void }) {
  const d = usePrefs()
  return <Modal title="Preferências do aplicativo" onClose={close} wide>
    <Row label="Tema"><Seg value={d.theme} options={[['escuro', 'Escuro'], ['claro', 'Claro']]} onChange={theme => setPrefs({ theme })} /></Row>
    <Slider label="Tamanho da interface (%)" value={d.scale} def={1} min={0.8} max={1.4} step={0.05} onChange={scale => setPrefs({ scale })} />
    <Row label="Qualidade da prévia"><Seg value={d.quality} options={[['auto', 'Automática'], ['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']]} onChange={quality => setPrefs({ quality })} /></Row><p className="hint">No Automática, o TEKU reduz a prévia sozinho quando o aparelho não acompanha. A exportação não muda.</p>
    <Row label="Painel de ferramentas"><Seg value={d.side} options={[['esquerda', 'À esquerda'], ['direita', 'À direita']]} onChange={side => setPrefs({ side })} /></Row>
    <Toggle label="Mostrar dicas de uso" on={d.tips} onChange={v => setPrefs({ tips: v, ...(v ? { seen: [] } : {}) })} />
    <footer><button className="btn" onClick={() => setPrefs({ panelW: DEFAULTS.panelW, libW: DEFAULTS.libW, tlH: DEFAULTS.tlH, lib: true, side: 'direita', scale: 1 })}>Restaurar organização</button>{!isTouch && st().project && <button className="btn" onClick={() => st().set({ sheet: 'keys' })}><Keyboard />Atalhos do teclado</button>}</footer></Modal>
}

export function Keys({ close }: { close: () => void }) {
  usePrefs(s => s.keys); const [edit, setEdit] = useState<string | null>(null), [msg, setMsg] = useState('')
  useEffect(() => {
    if (!edit) return
    const k = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Escape') { setEdit(null); return }
      const c = comboOf(e); if (!c) return
      const clash = COMMANDS.find(x => x.id !== edit && keyOf(x) === c); if (clash) { setMsg(`${c} já é usado em “${clash.name}”. Escolha outra combinação.`); return }
      setPrefs({ keys: { ...usePrefs.getState().keys, [edit]: c } }); setMsg(''); setEdit(null)
    }
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true)
  }, [edit])
  return <Modal title="Atalhos do teclado" onClose={close} wide><p className="hint">Clique em um atalho e pressione a nova combinação. Esc cancela.</p>{msg && <p className="warn" role="alert">{msg}</p>}
    <div className="keys">{COMMANDS.map(c => <div key={c.id}><span>{c.name}</span><button className={`btn ${edit === c.id ? 'on' : ''}`} data-key={c.id} onClick={() => { setMsg(''); setEdit(c.id) }}>{edit === c.id ? 'Pressione…' : keyOf(c)}</button></div>)}</div>
    <p className="hint">Roda do mouse: percorre o tempo. Com Ctrl: zoom. Com Shift: rola as trilhas.</p><footer><button className="btn" onClick={() => { setPrefs({ keys: {} }); setMsg('') }}>Restaurar padrão</button></footer></Modal>
}
