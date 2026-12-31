/** Relógio 00:00.00. Arredonda uma vez só, para nunca mostrar 100 centésimos. */
export const time = (t: number, fps = 0) => { const n = Math.floor(Math.max(0, t) * 100 + 1e-4), s = Math.floor(n / 100), m = Math.floor(s / 60), h = Math.floor(m / 60), z = (x: number) => String(x).padStart(2, '0'); const b = `${h ? h + ':' : ''}${z(m % 60)}:${z(s % 60)}`; return fps ? `${b}.${z(n % 100)}` : b }
