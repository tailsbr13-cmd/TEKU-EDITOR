"""Gera todas as versões do logotipo a partir de brand/logo-oficial.png.
O desenho e as cores não são alterados: só o preto fora do contorno vira transparência e o tamanho muda.
Uso: python3 scripts/icons.py   (requer Pillow, numpy e scipy)"""
from PIL import Image
import numpy as np
from scipy import ndimage as nd
import os
src = np.asarray(Image.open('brand/logo-oficial.png').convert('RGB')).astype(np.float32)
m = src.max(2)
lab, _ = nd.label(m < 14)
out = np.isin(lab, [lab[0, 0], lab[0, -1], lab[-1, 0], lab[-1, -1]])
near = nd.binary_dilation(out, iterations=5) & ~out
a = np.ones_like(m); a[out] = 0; a[near] = np.clip(m[near] / 170, 0, 1)
rgb = np.where(a[..., None] > 0, src / np.maximum(a[..., None], 1e-3), 0).clip(0, 255)
im = Image.fromarray(np.dstack([rgb, a * 255]).astype('uint8'), 'RGBA')
im = im.crop(Image.fromarray((a * 255).astype('uint8')).getbbox())
s = max(im.size); sq = Image.new('RGBA', (s, s)); sq.paste(im, ((s - im.width) // 2, (s - im.height) // 2))
R = lambda n: sq.resize((n, n), Image.LANCZOS)
BG = (4, 4, 20, 255)
def on(w, h, n, bg=BG):
    c = Image.new('RGBA', (w, h), bg); c.alpha_composite(R(n), ((w - n) // 2, (h - n) // 2)); return c
os.makedirs('build', exist_ok=True)
R(512).save('build/icon.png'); R(256).save('public/icon.png'); R(512).save('public/logo.webp', quality=92, method=6)
R(256).save('build/icon.ico', sizes=[(n, n) for n in (16, 20, 24, 32, 40, 48, 64, 128, 256)])
on(164, 314, 140).convert('RGB').save('build/installerSidebar.bmp'); on(164, 314, 140).convert('RGB').save('build/uninstallerSidebar.bmp')
h = Image.new('RGBA', (150, 57), (255, 255, 255, 255)); h.alpha_composite(R(49), (97, 4)); h.convert('RGB').save('build/installerHeader.bmp')
for d, k in (('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)):
    p = f'android/app/src/main/res/mipmap-{d}/'
    n = int(48 * k); R(n).save(p + 'ic_launcher.png')
    c = on(n, n, int(n * .8)); y, x = np.ogrid[:n, :n]; q = np.asarray(c).copy(); q[..., 3] = np.clip(n / 2 - np.hypot(x - n / 2 + .5, y - n / 2 + .5) + .5, 0, 1) * 255; Image.fromarray(q, 'RGBA').save(p + 'ic_launcher_round.png')
    # o Android recorta em círculo: o logotipo inteiro cabe na área que nunca é cortada
    n = int(108 * k); on(n, n, int(60 * k), (0, 0, 0, 0)).save(p + 'ic_launcher_foreground.png')
