// Gera os ícones do Windows e do Android a partir de public/icon.svg (requer Google Chrome).
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await b.newPage()
const svg = readFileSync('public/icon.svg', 'utf8'), fg = svg.replace(/<rect width="64"[^>]*>/, '')
async function out(src, size, file, inner = 1, round = false) { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;display:grid;place-items:center;overflow:hidden;${round ? 'clip-path:circle(50%);' : ''}}svg{width:${size * inner}px;height:${size * inner}px;display:block}</style>${src}`); await p.screenshot({ path: file, omitBackground: true }) }
await out(svg, 512, 'build/icon.png'); await out(svg, 256, 'public/icon.png')
const R = 'android/app/src/main/res/mipmap-'
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) { await out(svg, 48 * k, `${R}${d}/ic_launcher.png`); await out(svg.replace(/rx="14"/, 'rx="0"'), 48 * k, `${R}${d}/ic_launcher_round.png`, 1, true); await out(fg, 108 * k, `${R}${d}/ic_launcher_foreground.png`, 0.66) }
await b.close()
