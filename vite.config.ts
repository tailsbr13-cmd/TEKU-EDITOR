import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
/** Converte os tamanhos do CSS para `--u`, que a preferência "Tamanho da interface" altera. A linha do tempo fica fora: suas medidas vivem no canvas. */
const scale: Plugin = {
  name: 'escala', enforce: 'pre',
  transform(css, id) {
    if (!id.endsWith('ui/style.css')) return
    return css.split('\n').map(l => l.startsWith('@media') && !l.includes('}') ? l : l.replace(/([^{}]*)\{([^{}]*)\}/g, (all, sel: string, body: string) => /(^|[ ,(])\.(tl|hud|guides|split|s-)\b|\.tl-|\.s-|:root/.test(sel) ? all : `${sel}{${body.replace(/(?<![\w#.-])(-?\d*\.?\d+)px/g, (m, n) => Math.abs(+n) < 4 ? m : `calc(${n}*var(--u))`)}}`)).join('\n')
  },
}
export default defineConfig({
  plugins: [scale, react()], base: '/', worker: { format: 'es' },
  define: { __VERSAO__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
  build: { target: 'chrome109', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
  server: { headers }, preview: { headers, port: 4173 },
})
