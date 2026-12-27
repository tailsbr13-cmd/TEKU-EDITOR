import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
export default defineConfig({
  plugins: [react()], base: '/', worker: { format: 'es' },
  build: { target: 'chrome109', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
  server: { headers }, preview: { headers, port: 4173 },
})
