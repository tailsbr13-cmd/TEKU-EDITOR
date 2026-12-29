import { EFFECTS, TRANSITIONS } from './engine/looks'
import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/fonts'
import './ui/style.css'
import { useStore, flush, player, st, commit, clock, toast } from './ui/store'
import * as actions from './ui/actions'
import { Home } from './ui/Home'
import { Editor, goBack } from './ui/Editor'
import { JobCard, Toasts } from './ui/Dialogs'

class Guard extends Component<{ children: ReactNode }, { e: Error | null }> {
  state = { e: null as Error | null }
  static getDerivedStateFromError(e: Error) { return { e } }
  componentDidCatch() { void flush() }
  render() { return this.state.e ? <div className="fail"><h1>Algo deu errado</h1><p>Seu projeto está salvo. Reabra o editor para continuar.</p><pre>{this.state.e.message}</pre><button className="btn main" onClick={() => location.reload()}>Reabrir</button></div> : this.props.children }
}
function App() { const open = useStore(s => !!s.project); return <>{open ? <Editor /> : <Home />}<JobCard /><Toasts /></> }
addEventListener('unhandledrejection', e => { console.error('não tratado', e.reason); if (e.reason?.name === 'QuotaExceededError') toast('O armazenamento do aparelho está cheio.', 'erro') })
// botão Voltar do Android
Object.assign(window, { tekuBack: () => { if (st().project) { void goBack(); return true } return false }, __teku: { st, commit, player, clock, actions, flush, lib: { EFFECTS, TRANSITIONS }, example: () => import('./ui/Create').then(m => m.openExample()) } })
// recursos que versões antigas do Android System WebView não têm
const lacks = [!('VideoEncoder' in window) && 'WebCodecs', !navigator.storage?.getDirectory && 'armazenamento de arquivos', !document.createElement('canvas').getContext('webgl2') && 'WebGL 2'].filter(Boolean)
createRoot(document.getElementById('root')!).render(lacks.length ? <div className="fail"><h1>Atualização necessária</h1><p>Este aparelho não oferece: {lacks.join(', ')}. No Android, atualize “Android System WebView” e “Google Chrome” na Play Store e abra o TEKU EDITOR de novo.</p></div> : <Guard><App /></Guard>)
