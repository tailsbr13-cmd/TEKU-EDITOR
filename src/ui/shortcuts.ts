import { ACCEPT } from '../media/assets'
import { clock, flush, player, redo, st, toast, undo } from './store'
import * as A from './actions'
import { usePrefs } from './prefs'
const f = () => 1 / st().project!.fps
const step = (d: number) => { player.pause(); player.seek(clock.t + d) }
export const zoom = (k: number) => st().set({ pps: Math.min(600, Math.max(2, st().pps * k)) })
export interface Command { id: string; name: string; key: string; run: () => void }
/** Todos os comandos com atalho. A tecla pode ser trocada pelo usuário; `key` é o padrão. */
export const COMMANDS: Command[] = [
  { id: 'play', name: 'Reproduzir ou pausar', key: 'Espaço', run: () => player.toggle() },
  { id: 'split', name: 'Dividir no marcador de reprodução', key: 'S', run: A.split },
  { id: 'trimL', name: 'Aparar início até aqui', key: 'Q', run: () => A.trimTo('l') }, { id: 'trimR', name: 'Aparar fim até aqui', key: 'W', run: () => A.trimTo('r') },
  { id: 'del', name: 'Excluir clipe', key: 'Delete', run: A.remove }, { id: 'dup', name: 'Duplicar', key: 'Ctrl+D', run: A.duplicate },
  { id: 'copy', name: 'Copiar', key: 'Ctrl+C', run: A.copy }, { id: 'cut', name: 'Recortar', key: 'Ctrl+X', run: A.cut }, { id: 'paste', name: 'Colar aqui', key: 'Ctrl+V', run: A.paste },
  { id: 'copyL', name: 'Copiar ajustes do clipe', key: 'Ctrl+Alt+C', run: A.copyLook }, { id: 'pasteL', name: 'Colar ajustes (cor, máscara, animação e som)', key: 'Ctrl+Alt+V', run: () => { if (A.ids().length) A.pasteLook(A.ids(), A.lookParts().filter(x => x !== 'pos' && x !== 'vel')) } },
  { id: 'all', name: 'Selecionar tudo', key: 'Ctrl+A', run: A.selectAll }, { id: 'after', name: 'Selecionar daqui em diante', key: 'Shift+A', run: A.selectAfter },
  { id: 'undo', name: 'Desfazer', key: 'Ctrl+Z', run: undo }, { id: 'redo', name: 'Refazer', key: 'Ctrl+Y', run: redo },
  { id: 'prev', name: 'Um quadro para trás', key: '←', run: () => step(-f()) }, { id: 'next', name: 'Um quadro para a frente', key: '→', run: () => step(f()) },
  { id: 'prevS', name: 'Um segundo para trás', key: 'Shift+←', run: () => step(-1) }, { id: 'nextS', name: 'Um segundo para a frente', key: 'Shift+→', run: () => step(1) },
  { id: 'home', name: 'Ir para o início', key: 'Home', run: () => player.seek(0) }, { id: 'end', name: 'Ir para o fim', key: 'End', run: () => player.seek(1e9) },
  { id: 'key', name: 'Marcar keyframe', key: 'K', run: () => { if (st().sel) A.toggleKey() } }, { id: 'freeze', name: 'Congelar quadro', key: 'F', run: () => void A.freeze() },
  { id: 'mute', name: 'Silenciar clipe', key: 'M', run: () => { const on = A.selected()?.muted; A.editMany(x => { x.muted = !on }) } }, { id: 'text', name: 'Novo texto', key: 'T', run: () => A.addText() },
  { id: 'mark', name: 'Marcador na linha do tempo', key: 'B', run: A.toggleMarker },
  { id: 'markP', name: 'Marcador anterior', key: 'Shift+B', run: () => A.goMarker(-1) }, { id: 'markN', name: 'Próximo marcador', key: 'N', run: () => A.goMarker(1) },
  { id: 'zin', name: 'Aproximar linha do tempo', key: '+', run: () => zoom(1.3) }, { id: 'zout', name: 'Afastar linha do tempo', key: '-', run: () => zoom(1 / 1.3) },
  { id: 'import', name: 'Importar mídia', key: 'Ctrl+I', run: () => void A.addMedia('main', ACCEPT.any) }, { id: 'export', name: 'Exportar', key: 'Ctrl+E', run: () => st().set({ sheet: 'export' }) },
  { id: 'save', name: 'Salvar agora', key: 'Ctrl+S', run: () => void flush().then(() => toast('Projeto salvo.')) }, { id: 'keys', name: 'Ver atalhos', key: '?', run: () => st().set({ sheet: 'keys' }) },
]
export const keyOf = (c: Command) => usePrefs.getState().keys[c.id] ?? c.key
const NAMES: Record<string, string> = { ' ': 'Espaço', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backspace: 'Delete', '=': '+' }
/** Descreve a combinação pressionada; vazio enquanto só há Ctrl, Shift ou Alt. */
export function comboOf(e: KeyboardEvent) {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead'].includes(e.key)) return ''
  const n = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key), symbol = e.key.length === 1 && e.key !== ' ' && e.key.toUpperCase() === e.key.toLowerCase()
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey && !symbol ? 'Shift+' : ''}${n}`
}
export const find = (combo: string) => COMMANDS.find(c => keyOf(c) === combo) ?? (combo === 'Ctrl+Shift+Z' ? COMMANDS.find(c => c.id === 'redo') : undefined)
