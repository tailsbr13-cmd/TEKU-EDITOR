import { useEffect, useMemo, useState } from 'react'
import { Clapperboard, Info, Settings2, Copy, EllipsisVertical, FileArchive, FolderInput, History, LayoutTemplate, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Project, ProjectMeta } from '../core/types'
import { newProject, uid } from '../core/factory'
import { get, del, saveTemplate, listProjects, loadProject, removeProject, saveProject, versions, type Version } from '../media/db'
import { collectGarbage } from '../media/assets'
import { openProject, toast } from './store'
import { dropPending, packProject, pendingExport, pickFiles, savePending, unpackProject } from './actions'
import type { Ready } from '../media/platform'
import { Mark, Modal, time } from './widgets'
import { RatioPick } from './Dialogs'
import { About, Prefs } from './About'
import { openExample, SaveTemplate, Templates } from './Create'

export function Home() {
  const [list, setList] = useState<ProjectMeta[] | null>(null), [crash, setCrash] = useState<ProjectMeta | null>(null), [menu, setMenu] = useState<string | null>(null)
  const [dlg, setDlg] = useState<{ k: 'new' | 'prefs' | 'about' | 'tpl' } | { k: 'save'; p: Project; m: ProjectMeta } | { k: 'name' | 'del'; m: ProjectMeta } | { k: 'ver'; m: ProjectMeta; v: Version[] } | null>(null)
  const [wait, setWait] = useState<Ready>()
  const load = async () => { const l = await listProjects(); setList(l); return l }
  useEffect(() => { void (async () => {
    try {
      const l = await load(), id = await get<string>('kv', 'open'); if (id) setCrash(l.find(x => x.id === id) ?? null)
      setWait(await pendingExport())
      void navigator.storage?.persist?.(); await collectGarbage()
    } catch (e) { setList([]); toast(`Não foi possível ler os projetos: ${(e as Error).message}`, 'erro') }
  })() }, [])
  const open = async (id: string) => { const p = await loadProject(id); if (p) await openProject(p); else toast('Projeto não encontrado.', 'erro') }
  const dup = async (m: ProjectMeta) => { const p = await loadProject(m.id); if (!p) return; await saveProject({ ...p, id: uid(), name: `${p.name} (cópia)`, created: Date.now(), updated: Date.now() }, m.thumb); await load() }
  const imp = async () => { const [f] = await pickFiles('.teku,application/zip,application/octet-stream', false); if (!f) return; const p = await unpackProject(f); if (p?.template) { await saveTemplate(p); toast('Modelo adicionado em Modelos › Meus.'); setDlg({ k: 'tpl' }) } else if (p) { await saveProject(p); await openProject(p) } }
  return <main className="home" onClick={() => setMenu(null)}>
    <header><Mark size={76} /><h1>TEKU <span>EDITOR</span></h1><button className="ic" aria-label="Preferências" title="Preferências" onClick={() => setDlg({ k: 'prefs' })}><Settings2 /></button><button className="ic" aria-label="Sobre" title="Sobre" onClick={() => setDlg({ k: 'about' })}><Info /></button></header>
    {crash && <div className="crash" role="alert"><span>O editor fechou com <b>{crash.name}</b> aberto. Tudo foi salvo até o último ajuste.</span><button className="btn main" onClick={() => void open(crash.id)}>Continuar</button><button className="btn" onClick={() => { setCrash(null); void del('kv', 'open') }}>Agora não</button></div>}
    {wait && <div className="crash" role="alert"><span><b>{wait.name}.{wait.ext}</b> ficou pronto, mas não foi salvo na galeria.</span><button className="btn main" onClick={() => void savePending(wait).then(ok => ok && setWait(undefined))}>Salvar agora</button><button className="btn" onClick={() => { setWait(undefined); void dropPending(wait) }}>Descartar</button></div>}
    <div className="home-a"><button className="new grad" onClick={() => setDlg({ k: 'new' })}><Plus />Novo projeto</button><button className="btn" onClick={() => setDlg({ k: 'tpl' })}><LayoutTemplate />Modelos</button><button className="btn" onClick={() => void imp()}><FolderInput />Abrir arquivo .teku</button></div>
    <div className="quick" aria-label="Começar em um formato">{QUICK.map(([n, r, w, h]) => <button key={n} onClick={() => { const p = newProject(`Projeto ${(list?.length ?? 0) + 1}`, w, h); void saveProject(p).then(() => openProject(p)) }}><i style={{ aspectRatio: `${w}/${h}`, [w >= h ? 'width' : 'height']: 'calc(30*var(--u))' }} /><b>{n}</b><span>{r}</span></button>)}</div>
    {list && !list.length && <div className="none"><Clapperboard /><p>Seus projetos vão aparecer aqui.</p><button className="btn" onClick={() => void openExample()}>Abrir um projeto de exemplo</button></div>}
    <ul className="cards">{list?.map(m => <li key={m.id}><button className="card" onClick={() => void open(m.id)}><Thumb m={m} /><strong>{m.name}</strong><span>{time(m.dur)} · {when(m.updated)}</span></button>
      <button className="ic more" aria-label={`Opções de ${m.name}`} aria-expanded={menu === m.id} onClick={e => { e.stopPropagation(); setMenu(menu === m.id ? null : m.id) }}><EllipsisVertical /></button>
      {menu === m.id && <div className="menu" role="menu"><button onClick={() => setDlg({ k: 'name', m })}><Pencil />Renomear</button><button onClick={() => void dup(m)}><Copy />Duplicar</button><button onClick={() => void loadProject(m.id).then(p => p && packProject(p))}><FileArchive />Exportar .teku</button><button onClick={() => void loadProject(m.id).then(p => p && setDlg({ k: 'save', p, m }))}><LayoutTemplate />Salvar como modelo</button><button onClick={() => void versions(m.id).then(v => setDlg({ k: 'ver', m, v }))}><History />Versões anteriores</button><button className="danger" onClick={() => setDlg({ k: 'del', m })}><Trash2 />Excluir</button></div>}</li>)}</ul>
    {dlg?.k === 'new' && <NewDialog n={(list?.length ?? 0) + 1} close={() => setDlg(null)} />}
    {dlg?.k === 'prefs' && <Prefs close={() => setDlg(null)} />}{dlg?.k === 'about' && <About close={() => setDlg(null)} />}
    {dlg?.k === 'tpl' && <Templates close={() => setDlg(null)} />}{dlg?.k === 'save' && <SaveTemplate p={dlg.p} thumb={dlg.m.thumb} close={() => setDlg(null)} />}
    {dlg?.k === 'name' && <NameDialog m={dlg.m} close={() => { setDlg(null); void load() }} />}
    {dlg?.k === 'del' && <Modal title="Excluir projeto" onClose={() => setDlg(null)}><p>Excluir <b>{dlg.m.name}</b>? Isso não pode ser desfeito. Os vídeos originais do aparelho não são apagados.</p><footer><button className="btn" onClick={() => setDlg(null)}>Manter</button><button className="btn bad" onClick={() => void removeProject(dlg.m.id).then(() => { setDlg(null); void load().then(collectGarbage) })}>Excluir projeto</button></footer></Modal>}
    {dlg?.k === 'ver' && <Modal title={`Versões de ${dlg.m.name}`} onClose={() => setDlg(null)}>{!dlg.v.length && <p>Ainda não há versões guardadas.</p>}<div className="vers">{dlg.v.map(v => <button key={v.at} onClick={() => { const p: Project = { ...v.project, id: uid(), name: `${v.project.name} (${new Date(v.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`, updated: Date.now() }; void saveProject(p, dlg.m.thumb).then(() => openProject(p)) }}><strong>{new Date(v.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</strong><span>{v.project.clips.length} clipes. Abre como cópia.</span></button>)}</div></Modal>}
  </main>
}
const QUICK = [['YouTube', '16:9', 1920, 1080], ['TikTok, Reels, Shorts', '9:16', 1080, 1920], ['Instagram feed', '4:5', 1080, 1350], ['Quadrado', '1:1', 1080, 1080]] as const
const when = (t: number) => { const d = (Date.now() - t) / 60000; return d < 2 ? 'agora' : d < 60 ? `há ${Math.round(d)} min` : d < 1440 ? `há ${Math.round(d / 60)} h` : new Date(t).toLocaleDateString('pt-BR') }
function Thumb({ m }: { m: ProjectMeta }) { const u = useMemo(() => m.thumb && URL.createObjectURL(m.thumb), [m.thumb]); useEffect(() => () => { if (u) URL.revokeObjectURL(u) }, [u]); return <i className="thumb">{u ? <img src={u} alt="" /> : <Clapperboard />}</i> }
function NewDialog({ n, close }: { n: number; close: () => void }) {
  const [name, setName] = useState(`Projeto ${n}`), [r, setR] = useState<[number, number]>([1920, 1080])
  return <Modal title="Novo projeto" onClose={close}><form onSubmit={e => { e.preventDefault(); const p = newProject(name.trim() || `Projeto ${n}`, ...r); void saveProject(p).then(() => openProject(p)) }}><label className="field">Nome<input value={name} onChange={e => setName(e.target.value)} /></label><h3>Formato da tela</h3><RatioPick w={r[0]} h={r[1]} on={(w, h) => setR([w, h])} /><footer><button className="btn main">Criar projeto</button></footer></form></Modal>
}
function NameDialog({ m, close }: { m: ProjectMeta; close: () => void }) {
  const [name, setName] = useState(m.name)
  return <Modal title="Renomear projeto" onClose={close}><form onSubmit={e => { e.preventDefault(); void loadProject(m.id).then(async p => { if (p && name.trim()) await saveProject({ ...p, name: name.trim() }); close() }) }}><label className="field">Nome<input value={name} autoFocus onChange={e => setName(e.target.value)} /></label><footer><button className="btn main">Renomear</button></footer></form></Modal>
}
