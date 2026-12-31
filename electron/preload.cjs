const { contextBridge, ipcRenderer, webUtils } = require('electron')
const i = (c, ...a) => ipcRenderer.invoke(c, ...a)
contextBridge.exposeInMainWorld('tekuDesktop', {
  pathFor: f => webUtils.getPathForFile(f), stat: p => i('stat', p), relink: n => i('relink', n),
  mediaOpen: n => i('media-open', n), exportOpen: (n, e) => i('export-open', n, e), exportBeside: (p, e) => i('export-beside', p, e), write: (id, d, p) => i('write', id, d, p), close: (id, k) => i('close', id, k), reset: id => i('reset', id),
  mediaDelete: n => i('media-delete', n), mediaList: () => i('media-list'), reveal: p => i('reveal', p),
  transcode: (p, o) => i('transcode', p, o), cancelTranscode: () => i('transcode-cancel'), busy: on => i('busy', on),
  onTranscode: cb => { const f = (_e, s) => cb(s); ipcRenderer.on('transcode', f); return () => ipcRenderer.off('transcode', f) },
})
