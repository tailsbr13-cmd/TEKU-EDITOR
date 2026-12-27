// Cria as mídias de teste (formas sintéticas e uma voz sintetizada em português).
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
mkdirSync('tests/e2e/media', { recursive: true }); process.chdir('tests/e2e/media')
const f = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: 'inherit' }), L = (...x) => x.flatMap(s => ['-f', 'lavfi', '-i', s]), X = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p']
f(...L('testsrc2=s=1280x720:r=30:d=6', 'sine=440:r=48000:d=6'), ...X, '-g', '60', '-c:a', 'aac', 'a.mp4')
f(...L('smptebars=s=720x1280:r=60:d=4', 'sine=880:r=44100:d=4'), ...X, '-c:a', 'aac', 'b.mp4')
f(...L('color=0x00d040:s=640x360:r=30:d=3,drawbox=x=240:y=100:w=160:h=160:color=red:t=fill'), ...X, 'green.mp4')
f(...L('color=0x2060ff:s=800x600:d=1'), '-frames:v', '1', 'foto.png'); f(...L('sine=220:r=44100:d=8'), 'musica.mp3')
f('-i', '../voz.ogg', '-ar', '48000', '-ac', '1', 'voz.wav')
f('-i', 'voz.wav', ...L('anoisesrc=c=pink:a=0.06:r=48000:seed=3'), '-filter_complex', '[0][1]amix=2:duration=first:normalize=0', '-ac', '1', 'fala_ruido.wav')
f(...L('color=0x303848:s=1280x720:r=30:d=20'), '-i', 'fala_ruido.wav', '-shortest', ...X, '-c:a', 'aac', 'fala.mp4')
f(...L('testsrc2=s=640x360:r=30:d=2', 'smptebars=s=640x360:r=30:d=1.5', 'mandelbrot=s=640x360:r=30'), '-filter_complex', '[2]trim=duration=2.5,setpts=PTS-STARTPTS[m];[0][1][m]concat=n=3,format=yuv420p', '-c:v', 'libx264', '-g', '60', 'cenas.mp4')
f('-i', 'voz.wav', '-i', 'voz.wav', ...L('anoisesrc=c=pink:a=0.01:r=48000:seed=5', 'testsrc2=s=640x360:r=30:d=60'), '-filter_complex', '[0]apad=pad_dur=2[a];[a][1]concat=n=2:v=0:a=1,volume=0.15[b];[b][2]amix=2:duration=first:normalize=0[o]', '-map', '3:v', '-map', '[o]', '-shortest', ...X, '-c:a', 'aac', 'pausas.mp4')
