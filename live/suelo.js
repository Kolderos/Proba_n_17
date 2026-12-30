/* NAV-IA · suelo. Busca pavimento de botones (podotáctil) en la imagen, sin red neuronal.
   El suelo se endereza como si se viera desde arriba, a escala real, y en cada trozo de 38 cm se mira si el dibujo se repite en cuadrícula:
   los botones se repiten igual en dos direcciones perpendiculares cada 5–9 cm. Las baldosas con ranuras solo se repiten en una, y los adoquines son más grandes.
   Todo se calcula en el dispositivo. */
"use strict";
const SU = { R: 0.008, F0: 0.7, F1: 3.3, X: 1, N: 48, ST: 24, M: 15, TH: 0.18, CON: 3.5, S: 0 };          // S: hacia qué lado se mira; con una guía a la vista, hacia su extremo de la calzada
function axesOf(d) { const zc = d[2], n = Math.hypot(-zc * d[0], -zc * d[1], 1 - zc * zc), f = [(-zc * d[0]) / n, (-zc * d[1]) / n, (1 - zc * zc) / n]; return { f, r: [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]] }; }
/* Vista desde arriba: fila 0 = lo más lejano. bad: píxeles que no salen en la foto */
function topView(g, w, h, K, camH, down) {
  const { f, r } = axesOf(down), nx = Math.round((2 * SU.X) / SU.R), ny = Math.round((SU.F1 - SU.F0) / SU.R), o = new Float32Array(nx * ny), bad = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) { const F = SU.F1 - (y + 0.5) * SU.R; for (let x = 0; x < nx; x++) {
    const X = SU.S - SU.X + (x + 0.5) * SU.R, Z = F * f[2] + X * r[2] + camH * down[2], i = y * nx + x; if (Z < 0.1) { bad[i] = 1; continue; }
    const u = (K.f * (F * f[0] + X * r[0] + camH * down[0])) / Z + K.cx - 0.5, v = (K.f * (F * f[1] + X * r[1] + camH * down[1])) / Z + K.cy - 0.5; if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) { bad[i] = 1; continue; }
    const a = u | 0, b = v | 0, p = u - a, q = v - b, j = b * w + a; o[i] = (g[j] * (1 - p) + g[j + 1] * p) * (1 - q) + (g[j + w] * (1 - p) + g[j + w + 1] * p) * q; } }
  return { g: o, bad, nx, ny };
}
function box(a, nx, ny, r) {          // media móvil, tres pasadas: casi una campana de Gauss. En vertical va fila a fila, que es mucho más rápido
  let s = a, t = null; const k = 1 / (2 * r + 1), col = new Float64Array(nx);
  for (let it = 0; it < 3; it++) {
    const m = new Float32Array(nx * ny); for (let y = 0; y < ny; y++) { let q = 0; const o = y * nx; for (let x = -r; x <= r; x++) q += s[o + Math.min(nx - 1, Math.max(0, x))]; for (let x = 0; x < nx; x++) { m[o + x] = q * k; q += s[o + Math.min(nx - 1, x + r + 1)] - s[o + Math.max(0, x - r)]; } }
    t = new Float32Array(nx * ny); col.fill(0); for (let y = -r; y <= r; y++) { const o = Math.min(ny - 1, Math.max(0, y)) * nx; for (let x = 0; x < nx; x++) col[x] += m[o + x]; }
    for (let y = 0; y < ny; y++) { const o = y * nx, i = Math.min(ny - 1, y + r + 1) * nx, j = Math.max(0, y - r) * nx; for (let x = 0; x < nx; x++) { t[o + x] = col[x] * k; col[x] += m[i + x] - m[j + x]; } } s = t;
  }
  return t;
}
const MM = 2 * SU.M + 1, AC = new Float32Array(MM * MM), LAGS = [];
for (let y = 0; y <= SU.M; y++) for (let x = -SU.M; x <= SU.M; x++) { const r = Math.hypot(x, y); if ((y > 0 || x > 0) && r <= SU.M + 0.5) LAGS.push([x, y, r]); }
const RING = LAGS.filter((l) => l[2] >= 0.04 / SU.R && l[2] <= 0.093 / SU.R);
function acAt(x, y) { x += SU.M; y += SU.M; if (x < 0 || y < 0 || x > MM - 1 || y > MM - 1) return -1; const a = Math.min(MM - 2, x | 0), b = Math.min(MM - 2, y | 0), p = x - a, q = y - b, j = b * MM + a; return (AC[j] * (1 - p) + AC[j + 1] * p) * (1 - q) + (AC[j + MM] * (1 - p) + AC[j + MM + 1] * p) * q; }
/* Cuánto se parece el trozo a una cuadrícula cuadrada: 0 nada, 0,6 botones nítidos */
function gridScore(n, nx, x0, y0) {
  const N = SU.N, M = SU.M; let e = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = n[(y0 + y) * nx + x0 + x]; e += v * v; } e /= N * N; if (e < 1e-3) return 0;
  AC.fill(0); AC[M * MM + M] = 1;
  for (const [dx, dy] of LAGS) { let s = 0; const xa = Math.max(0, -dx), xb = Math.min(N, N - dx), yb = N - dy; for (let y = 0; y < yb; y++) { let i = (y0 + y) * nx + x0 + xa, j = i + dy * nx + dx; for (let x = xa; x < xb; x++, i++, j++) s += n[i] * n[j]; } s /= (xb - xa) * yb * e; AC[(M + dy) * MM + M + dx] = s; AC[(M - dy) * MM + M - dx] = s; }
  const c = (x, y) => { const a = acAt(x, y); return Math.min(a, (a - acAt(x / 2, y / 2)) * 0.65); }; let best = 0;
  for (const [x, y] of RING) { let s = c(x, y); if (s <= best) continue; s = Math.min(s, c(-y, x)); if (s <= best) continue; 
    /* Entre medias no puede haber nada repetido: en un dibujo de rayas, un salto en diagonal también cae en rayas y parecería una cuadrícula */
    if (Math.max(acAt((x - y) / 2, (x + y) / 2), acAt((x + y) / 2, (y - x) / 2)) > s * 0.5) continue; const dg = Math.min(acAt(x - y, x + y), acAt(x + y, y - x)); if (Math.hypot(x, y) * 1.42 <= SU.M && dg < s * 0.4) continue; if (s <= best) continue;
    /* Baldosa de cuadrícula: las ranuras son líneas, así que a medio paso en recto el dibujo aún se parece y a medio paso en diagonal es lo contrario. En los botones, sueltos, las dos cosas dan casi lo mismo. */
    const dm = (acAt((x - y) / 2, (x + y) / 2) + acAt((x + y) / 2, (y - x) / 2)) / 2; if (dm < -0.3 || (acAt(x / 2, y / 2) + acAt(-y / 2, x / 2)) / 2 - dm > 0.25) return 0; best = s; }
  return best;
}
/* skip (solo en las pruebas): píxeles que no hay que mirar */
function findTiles(gray, w, h, K, camH, down, skip) {
  const T = topView(gray, w, h, K, camH, down), { nx, ny } = T, lo = box(T.g, nx, ny, 3), hi = new Float32Array(nx * ny), sq = new Float32Array(nx * ny); for (let i = 0; i < hi.length; i++) { hi[i] = T.g[i] - lo[i]; sq[i] = hi[i] * hi[i]; }
  const va = box(sq, nx, ny, 4), nn = new Float32Array(nx * ny); for (let i = 0; i < nn.length; i++) { const v = hi[i] / (Math.sqrt(Math.max(0, va[i])) + 2.5); nn[i] = v > 2.5 ? 2.5 : v < -2.5 ? -2.5 : v; }
  const S = skip ? topView(skip, w, h, K, camH, down).g : null, cols = Math.floor((nx - SU.N) / SU.ST) + 1, rows = Math.floor((ny - SU.N) / SU.ST) + 1, sc = new Float32Array(cols * rows).fill(-1);
  for (let b = 0; b < rows; b++) for (let a = 0; a < cols; a++) {
    const x0 = a * SU.ST, y0 = b * SU.ST; let out = 0, sk = 0, v = 0, k = 0; for (let y = 0; y < SU.N; y += 4) for (let x = 0; x < SU.N; x += 4) { const i = (y0 + y) * nx + x0 + x; k++; out += T.bad[i]; v += va[i]; if (S) sk += S[i]; }
    if (out > k * 0.02 || sk > k * 0.05) continue; if (Math.sqrt(v / k) < SU.CON) { sc[b * cols + a] = 0; continue; } sc[b * cols + a] = gridScore(nn, nx, x0, y0);
  }
  /* Solo cuenta una mancha de al menos cinco trozos juntos y dos de ancho en cada sentido */
  const lab = new Uint8Array(cols * rows), res = []; let big = 0;
  for (let i0 = 0; i0 < sc.length; i0++) { if (lab[i0] || sc[i0] < SU.TH) continue; const q = [i0], C = []; lab[i0] = 1; let xa = 99, xb = -1, ya = 99, yb = -1; while (q.length) { const i = q.pop(), x = i % cols, y = (i / cols) | 0; C.push(i); xa = Math.min(xa, x); xb = Math.max(xb, x); ya = Math.min(ya, y); yb = Math.max(yb, y); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * cols + X; if (X >= 0 && Y >= 0 && X < cols && Y < rows && !lab[j] && sc[j] >= SU.TH) { lab[j] = 1; q.push(j); } } }
    if (C.length < 5 || xb === xa || yb === ya) continue; big = Math.max(big, C.length); for (const i of C) res.push(SU.S - SU.X + ((i % cols) * SU.ST + SU.N / 2) * SU.R, SU.F1 - (((i / cols) | 0) * SU.ST + SU.N / 2) * SU.R); }
  return { cells: res, big, seen: sc.reduce((a, v) => a + (v >= 0 ? 1 : 0), 0) };
}
/* ─── Bordes del camino ───
   Vista desde arriba en color. Se aprende cómo es el suelo que se pisa (los primeros 80 cm) y se sigue hacia delante, fila a fila, hasta donde deja de parecerse:
   hierba junto a tierra, bordillo y calzada junto a acera, pared. Con los dos bordes se ajusta una curva y se mide cuánto gira. */
const BO = { C: 0.05, X: 2.4, F0: 0.8, F1: 5.4, T: 9 };
function blocks(px, w, h, B) {            // media de color y rugosidad por bloques de B × B píxeles
  const W = (w / B) | 0, H = (h / B) | 0, A = [0, 1, 2, 3].map(() => new Float32Array(W * H)), k = 1 / (B * B);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, s = 0, q = 0; for (let j = 0; j < B; j++) { let i = ((y * B + j) * w + x * B) * 4; for (let a = 0; a < B; a++, i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; const l = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; s += l; q += l * l; } }
    r = r * k + 6; g = g * k + 6; b = b * k + 6; const t = r + g + b, i = y * W + x, m = s * k; A[0][i] = Math.log(t / 3); A[1][i] = (r - b) / t; A[2][i] = (2 * g - r - b) / t; A[3][i] = Math.log(1.5 + (Math.sqrt(Math.max(0, q * k - m * m)) / (m + 12)) * 40);
  }
  return { A, W, H };
}
function groundMap(px, w, h, K, camH, down) {
  const B = 4, { A, W, H } = blocks(px, w, h, B), { f, r } = axesOf(down), nx = Math.round((2 * BO.X) / BO.C), ny = Math.round((BO.F1 - BO.F0) / BO.C), O = A.map(() => new Float32Array(nx * ny)), bad = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) { const F = BO.F0 + (y + 0.5) * BO.C; for (let x = 0; x < nx; x++) {          // fila 0 = lo más cercano
    const X = -BO.X + (x + 0.5) * BO.C, Z = F * f[2] + X * r[2] + camH * down[2], i = y * nx + x; if (Z < 0.1) { bad[i] = 1; continue; }
    const u = ((K.f * (F * f[0] + X * r[0] + camH * down[0])) / Z + K.cx) / B - 0.5, v = ((K.f * (F * f[1] + X * r[1] + camH * down[1])) / Z + K.cy) / B - 0.5; if (u < 0 || v < 0 || u >= W - 1 || v >= H - 1) { bad[i] = 1; continue; }
    const a = u | 0, b = v | 0, p = u - a, q = v - b, j = b * W + a; for (let c = 0; c < 4; c++) { const M = A[c]; O[c][i] = (M[j] * (1 - p) + M[j + 1] * p) * (1 - q) + (M[j + W] * (1 - p) + M[j + W + 1] * p) * q; }
  } }
  return { O, bad, nx, ny };
}
const med = (a) => { const b = a.slice().sort((p, q) => p - q); return b.length ? b[b.length >> 1] : 0; };
const SG = [0.13, 0.013, 0.013, 0.3];      // cuánto varía de por sí un mismo suelo en cada medida
/* x = a + b·F + c·F², sin dejarse llevar por los puntos sueltos */
function curve(P) {
  if (P.length < 14) return null; let w = P.map(() => 1), k = null;
  for (let it = 0; it < 8; it++) {
    const S = [0, 0, 0, 0, 0], Y = [0, 0, 0]; P.forEach(([F, x], i) => { const f = F - 2.5; let m = w[i]; for (let n = 0; n < 5; n++) { S[n] += m; if (n < 3) Y[n] += m * x; m *= f; } }); S[4] += 0.6;
    const [a, b, c, d, e] = S, D = a * (c * e - d * d) - b * (b * e - c * d) + c * (b * d - c * c); if (Math.abs(D) < 1e-6) return null;
    k = [(Y[0] * (c * e - d * d) - b * (Y[1] * e - d * Y[2]) + c * (Y[1] * d - c * Y[2])) / D, (a * (Y[1] * e - Y[2] * d) - Y[0] * (b * e - c * d) + c * (b * Y[2] - c * Y[1])) / D, (a * (c * Y[2] - d * Y[1]) - b * (b * Y[2] - c * Y[1]) + Y[0] * (b * d - c * c)) / D];
    w = P.map(([F, x]) => { const f = F - 2.5, u = (x - k[0] - k[1] * f - k[2] * f * f) / 0.12; return 1 / (1 + u * u * u * u); });
  }
  const ok = P.filter((_, i) => w[i] > 0.5), F = ok.map((p) => p[0]); if (ok.length < 14 || ok.length < P.length * 0.6) return null; const f0 = Math.min(...F), f1 = Math.max(...F); if (f1 - f0 < 1.5) return null;
  return { k, f0, f1, n: ok.length, x: (q) => { const f = q - 2.5; return k[0] + k[1] * f + k[2] * f * f; }, t: (q) => Math.atan(k[1] + 2 * k[2] * (q - 2.5)) };
}
function findPath(px, w, h, K, camH, down) {
  const G = groundMap(px, w, h, K, camH, down), { O, bad, nx, ny } = G, mid = nx >> 1, res = { izq: null, der: null, giro: null, ancho: null, out: { izq: null, der: null } };
  let y0 = -1; for (let y = 0; y < 24; y++) if (!bad[y * nx + mid - 5] && !bad[y * nx + mid + 5]) { y0 = y; break; } if (y0 < 0) return res;
  const seed = [[], [], [], []]; for (let y = y0; y < Math.min(ny, y0 + 16); y++) for (let x = mid - 5; x <= mid + 5; x++) { const i = y * nx + x; if (!bad[i]) for (let c = 0; c < 4; c++) seed[c].push(O[c][i]); }
  if (seed[0].length < 60) return res; const mu = seed.map(med), sg = seed.map((a, c) => Math.min(SG[c] * 2.2, Math.max(SG[c], 1.6 * med(a.map((v) => Math.abs(v - mu[c]))))));
  /* Las baldosas y las sombras cambian poco a poco con la distancia: el modelo las sigue despacio */
  const dist = (i, m) => { let s = 0; for (let c = 0; c < 4; c++) { const u = (O[c][i] - m[c]) / sg[c]; s += c === 3 ? 0.4 * Math.min(16, u * u) : Math.min(25, u * u); } return s; };
  const P = { izq: [], der: [] }, last = { izq: null, der: null }, fuera = { izq: [], der: [] }, lejos = { izq: [], der: [] }, m = mu.slice(); let c0 = mid, seen = 0;
  for (let y = y0; y < ny; y++) {
    const F = BO.F0 + (y + 0.5) * BO.C, E = {}, D = new Float32Array(nx); for (let x = 0; x < nx; x++) { const i = y * nx + x; D[x] = bad[i] ? -1 : dist(i, m); }
    if (D[c0] < 0) break; let near = 0; for (let x = c0 - 3; x <= c0 + 3; x++) if (D[x] >= 0 && D[x] < BO.T) near++; if (near < 4) { if (++seen > 5) break; continue; } seen = 0;
    for (const [k, g] of [["izq", -1], ["der", 1]]) { let run = 0; for (let x = c0; x > 0 && x < nx - 1; x += g) { if (D[x] < 0) break; run = D[x] > BO.T ? run + 1 : 0; if (run >= 4) { E[k] = x - g * 3; break; } } }
    const in_ = [[], [], [], []]; for (let x = (E.izq ?? c0 - 8) + 1; x < (E.der ?? c0 + 8); x++) if (x >= 0 && x < nx && D[x] >= 0 && D[x] < BO.T) for (let c = 0; c < 4; c++) in_[c].push(O[c][y * nx + x]);
    if (in_[0].length > 5) for (let c = 0; c < 4; c++) m[c] += (med(in_[c]) - m[c]) * 0.12;
    for (const [k, g] of [["izq", -1], ["der", 1]]) if (E[k] != null) {
      const x = -BO.X + (E[k] + 0.5) * BO.C; P[k].push([F, x]); last[k] = E[k]; for (let q = 6; q <= 10; q++) { const X = E[k] + g * q, i = y * nx + X; if (X >= 0 && X < nx && !bad[i]) fuera[k].push([O[0][i] - m[0], O[2][i] - m[2], O[1][i]]); } for (let q = 13; q <= 18; q++) { const X = E[k] + g * q, i = y * nx + X; if (X >= 0 && X < nx && !bad[i]) lejos[k].push(O[0][i] - m[0]); }
    }
    let t = c0; if (E.izq != null && E.der != null) t = (E.izq + E.der) / 2; else if (E.izq != null) t = Math.max(c0, E.izq + 9); else if (E.der != null) t = Math.min(c0, E.der - 9); c0 = Math.round(c0 + Math.max(-2, Math.min(2, t - c0)));
  }
  for (const k of ["izq", "der"]) { const c = curve(P[k]); if (!c || fuera[k].length < 30) continue; const luz = med(fuera[k].map((v) => v[0])), verde = med(fuera[k].map((v) => v[1]));
    /* Lo de fuera tiene que ser claramente otra cosa: si solo cambia un poco el tono es el mismo suelo, manchado o con otra luz */
    if (Math.abs(luz) < 0.33 && Math.abs(verde) < 0.05) continue; res[k] = c; res.out[k] = { luz, verde, lejos: lejos[k].length >= 30 ? med(lejos[k]) : null }; }
  /* Curva: un borde corto no basta (hojas, alcorques). Si uno de los dos es largo y recto, el camino es recto y el otro es un estorbo */
  let L = [res.izq, res.der].filter((c) => c && c.f1 > 3.4 && c.f0 < 2.6 && c.n >= 42); { const g3 = (c) => c.t(Math.min(4.6, c.f1)) - c.t(1.6), r = L.filter((c) => c.n >= 58 && Math.abs(g3(c)) < 0.14); if (r.length === 1 && L.length === 2) L = r; L = L.filter((c) => Math.abs(g3(c)) < 0.8 || c.n >= 62); } if (L.length) { let a = 0, n = 0; const S = []; for (const c of L) { const g = c.t(Math.min(4.6, c.f1)) - c.t(1.6); S.push(g); a += g * c.n; n += c.n; } if (L.length < 2 || Math.sign(S[0]) === Math.sign(S[1]) || Math.abs(S[0] - S[1]) < 0.35) res.giro = a / n; res.rumbo = L.reduce((s, c) => s + c.t(1.6) * c.n, 0) / n; res.dos = L.length === 2; }
  if (res.izq && res.der) res.ancho = res.der.x(2) - res.izq.x(2); return res;
}
/* ─── Franjas ───
   Las franjas de un paso de peatones miden medio metro y se repiten cada metro. Los peldaños se repiten cada 25–45 cm y una rejilla de desagüe, cada 3–6 cm.
   Se mira a qué distancia se repite de verdad el dibujo del suelo. reg: [x0, x1, f0, f1] en metros, donde la red cree ver un paso. */
function stripes(G, reg) {
  const { O, bad, nx, ny } = G, P = []; let s = 0;
  for (let y = 0; y < ny; y++) { const F = BO.F0 + (y + 0.5) * BO.C; if (F < reg[2] || F > reg[3]) continue; for (let x = 0; x < nx; x++) { const X = -BO.X + (x + 0.5) * BO.C, i = y * nx + x; if (X < reg[0] || X > reg[1] || bad[i]) continue; P.push([X, F, O[0][i]]); s += O[0][i]; } }
  if (P.length < 250) return null; const lv = P.map((p) => p[2]).sort((a, b) => a - b), best = { paso: [0, 0, 0, 0], corto: [0, 0, 0, 0], con: lv[Math.floor(lv.length * 0.85)] - lv[Math.floor(lv.length * 0.15)] };          // con: cuánto se separan lo claro y lo oscuro; en baldosa lisa, casi nada
  for (let a = 0; a < 12; a++) {
    const t = (a * Math.PI) / 12, c = Math.sin(t), d = Math.cos(t), N = 220, S = new Float32Array(N), n = new Float32Array(N); let mn = 1e9, mx = -1e9;
    for (const [X, F, v] of P) { const q = X * c + F * d, b = Math.round((q + 4) / 0.05); if (b < 0 || b >= N) continue; S[b] += v; n[b]++; mn = Math.min(mn, b); mx = Math.max(mx, b); }
    /* Perfil de luz a lo largo de esa dirección; vale si las franjas son anchas, no solo una esquina */
    const idx = []; for (let b = mn; b <= mx; b++) if (n[b] >= 12) idx.push(b); if (idx.length < 24) continue; const len = (idx[idx.length - 1] - idx[0]) * 0.05, v = idx.map((b) => S[b] / n[b]), u = idx.map((b) => (b - idx[0]) * 0.05 - len / 2), m = v.length;
    let sv = 0, su = 0, suu = 0, suv = 0; for (let i = 0; i < m; i++) { sv += v[i]; su += u[i]; suu += u[i] * u[i]; suv += u[i] * v[i]; } const k = (m * suv - su * sv) / (m * suu - su * su), e = v.map((q, i) => q - (sv - k * su) / m - k * u[i]), E = e.reduce((p, q) => p + q * q, 0) || 1e-9;
    /* Cuánto del dibujo total explican las franjas en esta dirección */
    for (let T = 0.2; T <= 1.35; T *= 1.06) {
      if (len < T * 1.7) break; let cc = 0, ss = 0, cs = 0, ec = 0, es = 0; for (let i = 0; i < m; i++) { const w = (2 * Math.PI * u[i]) / T, C = Math.cos(w), Z = Math.sin(w); cc += C * C; ss += Z * Z; cs += C * Z; ec += e[i] * C; es += e[i] * Z; }
      const D = cc * ss - cs * cs; if (D < 1e-6) continue; const A = (ec * ss - es * cs) / D, B = (es * cc - ec * cs) / D, R = (A * ec + B * es) / E, amp = Math.hypot(A, B), q = T >= 0.72 ? "paso" : T <= 0.5 ? "corto" : ""; if (q && amp > 0.06 && R * Math.min(1, amp / 0.12) > best[q][0]) best[q] = [R * Math.min(1, amp / 0.12), T, amp, a * 15];
    }
  }
  return best;
}
/* ─── Guía de paso ───
   Banda rojiza de unos 80 cm que cruza la acera hasta el bordillo, y franja de botones junto a la calzada. De lejos se busca por el color comparado con el suelo de alrededor
   (así vale al sol y a la sombra) y por la forma: larga, recta y de ancho constante, con suelo normal a los dos lados. */
const GU = { C: 0.06, X: 3, F0: 0.8, F1: 6.4, TH: 0.05 };
function redMap(px, w, h, K, camH, down) {
  const B = 2, W = (w / B) | 0, H = (h / B) | 0, { f, r } = axesOf(down), nx = Math.round((2 * GU.X) / GU.C), ny = Math.round((GU.F1 - GU.F0) / GU.C), R = new Float32Array(nx * ny).fill(-9);
  const at = (x, y) => { let r = 0, g = 0, b = 0; for (let j = 0; j < B; j++) for (let a = 0; a < B; a++) { const i = ((y * B + j) * w + x * B + a) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; } const t = r + g + b; return t < 18 * B * B ? NaN : 0.5 * Math.log((r + 2 * B * B) * (b + 2 * B * B)) - Math.log(g + 2 * B * B); };
  for (let y = 0; y < ny; y++) { const F = GU.F0 + (y + 0.5) * GU.C; for (let x = 0; x < nx; x++) {
    const X = -GU.X + (x + 0.5) * GU.C, Z = F * f[2] + X * r[2] + camH * down[2]; if (Z < 0.1) continue; const u = Math.floor(((K.f * (F * f[0] + X * r[0] + camH * down[0])) / Z + K.cx) / B), v = Math.floor(((K.f * (F * f[1] + X * r[1] + camH * down[1])) / Z + K.cy) / B); if (u < 0 || v < 0 || u >= W || v >= H) continue;
    const q = at(u, v); if (q === q) R[y * nx + x] = q; } }
  return { R, nx, ny };
}
function findGuide(px, w, h, K, camH, down) {
  const { R: R0, nx, ny } = redMap(px, w, h, K, camH, down), R = new Float32Array(nx * ny).fill(-9), V = [];
  for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) { let s = 0, k = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = R0[(y + b) * nx + x + a]; if (q > -8) { s += q; k++; } } if (k >= 5) { R[y * nx + x] = s / k; V.push(s / k); } }
  if (V.length < 600) return { bandas: [], rojo: 0 }; V.sort((a, b) => a - b);
  /* Se mide cuánto le falta de verde respecto al rojo y al azul a la vez: la sombra, el sol y una farola cambian el equilibrio entre rojo y azul, pero no esto */
  const base = V[(V.length * 0.45) | 0], th = base + Math.max(GU.TH, (base - V[(V.length * 0.15) | 0]) * 1.8), M = new Uint8Array(nx * ny); for (let i = 0; i < R.length; i++) if (R[i] > th) M[i] = 1;
  const P = []; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (M[y * nx + x]) P.push([-GU.X + (x + 0.5) * GU.C, GU.F0 + (y + 0.5) * GU.C]); const out = { bandas: [], rojo: P.length / V.length };
  if (P.length < 90 || out.rojo > 0.45) return out; let left = P; const see = (X, F) => { const x = Math.floor((X + GU.X) / GU.C), y = Math.floor((F - GU.F0) / GU.C); return x < 0 || y < 0 || x >= nx || y >= ny || R[y * nx + x] < -8 ? -1 : M[y * nx + x]; };
  for (let it = 0; it < 1 && left.length >= 90; it++) {
    let best = null;
    for (let a = 0; a < 36; a++) {
      const t = (a * Math.PI) / 36, c = Math.cos(t), s = Math.sin(t), N = 160, H = new Uint16Array(N); for (const [X, F] of left) H[Math.floor((-X * s + F * c + 4.8) / 0.075)]++;          // t: ángulo de la banda; 0 = de lado a lado, 90 = hacia delante
      const min = (1.1 / GU.C) * (0.075 / GU.C) * 0.75; for (let i = 0; i < N; i++) { if (H[i] < min) continue; let j = i; while (j + 1 < N && H[j + 1] >= min) j++; const q0 = i * 0.075 - 4.8, q1 = (j + 1) * 0.075 - 4.8, wd = q1 - q0; i = j; if (wd < 0.5 || wd > 1.4) continue;
        const L = []; for (const [X, F] of left) { const q = -X * s + F * c; if (q >= q0 && q <= q1) L.push(X * c + F * s); } L.sort((p, q) => p - q); const l0 = L[(L.length * 0.02) | 0], l1 = L[(L.length * 0.98) | 0], len = l1 - l0, fill = (L.length * GU.C * GU.C) / (wd * len); if (len < 1.1 || len < wd * 1.25 || fill < 0.75) continue;
        /* A los dos lados tiene que verse suelo que no sea rojizo: si no, es una alfombra, un carril bici o todo el suelo */
        let ok = 0, no = 0; for (let l = l0 + 0.1; l < l1; l += 0.12) for (const q of [q0 - 0.25, q1 + 0.25]) { const m = see(l * c - q * s, l * s + q * c); if (m === 0) ok++; else if (m === 1) no++; } if (ok < 6 || no > ok * 0.55) continue;
        const sc = len * fill * (1 - 0.4 * (no / (ok + no))) - Math.abs(wd - 0.85) * 0.5; if (!best || sc > best.sc) best = { sc, t, c, s, q0, q1, l0, l1, wd, len, fill };
      }
    }
    if (!best) break; const { c, s, q0, q1, l0, l1 } = best, q = (q0 + q1) / 2;
    /* El faro de un coche, una valla o un contenedor son muchísimo más rojos que una baldosa */
    { const Q = []; for (const [X, F] of left) { const k = -X * s + F * c, l = X * c + F * s; if (k > q0 && k < q1 && l > l0 && l < l1) Q.push(R[Math.floor((F - GU.F0) / GU.C) * nx + Math.floor((X + GU.X) / GU.C)] - base); } if (med(Q) > 0.3) break; }

    out.bandas.push({ a: [l0 * c - q * s, l0 * s + q * c], b: [l1 * c - q * s, l1 * s + q * c], ancho: best.wd, lleno: best.fill }); left = left.filter(([X, F]) => { const k = -X * s + F * c; return k < q0 - 0.1 || k > q1 + 0.1; });
  }
  return out;
}
const GC = { C: 0.06, X: 3, F0: 0.7, F1: 6.4, W: [0.3, 0.42, 0.54, 0.72, 0.9, 1.08, 1.26], N: [0.16, 0.035, 0.09] };
function floorColors(px, w, h, K, camH, down) {
  const B = 2, W = (w / B) | 0, H = (h / B) | 0, { f, r } = axesOf(down), nx = Math.round((2 * GC.X) / GC.C), ny = Math.round((GC.F1 - GC.F0) / GC.C), A = [0, 1, 2].map(() => new Float32Array(nx * ny)), ok = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) { const F = GC.F0 + (y + 0.5) * GC.C; for (let x = 0; x < nx; x++) {
    const X = -GC.X + (x + 0.5) * GC.C, Z = F * f[2] + X * r[2] + camH * down[2]; if (Z < 0.1) continue; const u = Math.floor((K.f * (F * f[0] + X * r[0] + camH * down[0]) / Z + K.cx) / B), v = Math.floor((K.f * (F * f[1] + X * r[1] + camH * down[1]) / Z + K.cy) / B); if (u < 0 || v < 0 || u >= W || v >= H) continue;
    /* De cerca una casilla ocupa muchos píxeles: se promedia para que las rayas y los botones no parezcan cambios de color */
    const n = Math.max(1, Math.min(6, Math.round((GC.C * K.f) / Z / B / 2))); let R = 0, G = 0, Q = 0, k = 0; for (let b = -n + 1; b < n; b++) for (let a = -n + 1; a < n; a++) { const p = Math.min(H - 1, Math.max(0, v + b)) * B, q = Math.min(W - 1, Math.max(0, u + a)) * B, i = (p * w + q) * 4; R += px[i]; G += px[i + 1]; Q += px[i + 2]; k++; }
    if (R + G + Q < 12 * k) continue; R = Math.log(R / k + 2); G = Math.log(G / k + 2); Q = Math.log(Q / k + 2); const i = y * nx + x; ok[i] = 1; A[0][i] = (R + G + Q) / 3; A[1][i] = (R + Q) / 2 - G; A[2][i] = R - Q;
  } }
  return { A, ok, nx, ny };
}
/* Bandas rectas con contraste a los dos lados */
/* ¿La franja tiene otro tono que el suelo de los dos lados, y a los dos lados hay el mismo suelo? Ajusta ancho y centro, y la sigue hacia delante y hacia atrás mientras dure. */
function tone(M, a, b, wmin, wmax) {
  const { A, ok, nx, ny } = M, L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], v = [-u[1], u[0]], SL = 0.24, i0 = -14, NL = 40 + Math.ceil(L / SL), NQ = 48, S = [0, 1, 2].map(() => new Float32Array(NL * NQ)), n = new Uint8Array(NL * NQ);          // q de -1,44 a 1,44 m
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = y * nx + x; if (!ok[i]) continue; const X = -GC.X + (x + 0.5) * GC.C - a[0], F = GC.F0 + (y + 0.5) * GC.C - a[1], l = Math.floor((X * u[0] + F * u[1]) / SL) - i0, q = Math.floor((X * v[0] + F * v[1]) / 0.06) + 24; if (l < 0 || l >= NL || q < 0 || q >= NQ) continue; const j = l * NQ + q; n[j]++; for (let k = 0; k < 3; k++) S[k][j] += A[k][i]; }
  const avg = (k, l, q0, q1) => { let s = 0, c = 0; for (let q = Math.max(0, q0); q < Math.min(NQ, q1); q++) { const j = l * NQ + q; s += S[k][j]; c += n[j]; } return c < (q1 - q0) * 1.6 ? NaN : s / c; }, l0 = -i0, l1 = Math.min(NL, l0 + Math.ceil(L / SL)); let best = null;
  const seg = (k, l, q, w) => { const m = avg(k, l, q + 1, q + w - 1), P = avg(k, l, q - 5, q - 1), Q = avg(k, l, q + w + 1, q + w + 5); if (m !== m) return NaN; const p = (m - P) / GC.N[k], r = (m - Q) / GC.N[k]; if (P === P && Q === Q) return p * r > 0 && Math.min(Math.abs(p), Math.abs(r)) > 0.7 && Math.abs(p - r) < 1.5 * Math.min(Math.abs(p), Math.abs(r)) ? Math.sign(p) * Math.min(3, Math.min(Math.abs(p), Math.abs(r))) : 0; const e = P === P ? p : r; return e === e && Math.abs(e) > 1 ? Math.sign(e) * Math.min(1.5, Math.abs(e) * 0.7) : NaN; };
  for (const w of [5, 7, 9, 12, 15, 18, 21]) { if (w * 0.06 > wmax + 0.01) break; if (w * 0.06 < wmin - 0.01) continue; for (let q = 24 - (w >> 1) - 5; q <= 24 - (w >> 1) + 5; q++) for (let k = 0; k < 3; k++) { let p = 0, m = 0, c = 0; for (let l = l0; l < l1; l++) { const e = seg(k, l, q, w); if (e !== e) continue; c++; if (e > 0) p += e; else m -= e; } if (c < 3) continue; const sc = (Math.max(p, m) - Math.min(p, m)) / c; if (!best || sc > best.sc) best = { sc, w, q, k, g: p > m ? 1 : -1, c }; } }
  if (!best) return null; const { w, q, k, g } = best, ext = (d, l) => { let last = l, miss = 0; for (l += d; l >= 0 && l < NL; l += d) { const e = seg(k, l, q, w); if (e * g > 0) { last = l; miss = 0; } else if (++miss > 2) break; } return last; }; let hit = 0, two = 0; for (let l = l0; l < l1; l++) if (seg(k, l, q, w) * g > 0) { hit++; if (avg(k, l, q - 5, q - 1) + avg(k, l, q + w + 1, q + w + 5) < 1e9) two++; }
  const la = Math.min(l0, ext(-1, l0)), lb = Math.max(l1 - 1, ext(1, l1 - 1)), o = (q + w / 2 - 24) * 0.06, at = (l) => { const z = (l + i0) * SL; return [a[0] + u[0] * z + v[0] * o, a[1] + u[1] * z + v[1] * o]; }; return { sc: best.sc, hit: hit / Math.max(1, best.c), dos: two / Math.max(1, l1 - l0), w: w * 0.06, k, a: at(la), b: at(lb + 1) };
}
/* ─── Relieve del suelo ───
   Cada trozo de 32 cm del suelo enderezado se proyecta en 12 direcciones. Rayas: en una dirección la luz sube y baja cada 2,5–8 cm y en la perpendicular casi nada. */
const RE = { R: 0.008, X: 1.6, F0: 0.7, F1: 3.7, N: 40, ST: 20 }, ROT = [];
for (let a = 0; a < 12; a++) { const c = Math.cos((a * Math.PI) / 12), s = Math.sin((a * Math.PI) / 12), I = new Uint8Array(RE.N * RE.N), n = new Uint16Array(60); for (let y = 0; y < RE.N; y++) for (let x = 0; x < RE.N; x++) { const X = x - 19.5, Y = 19.5 - y, b = X * X + Y * Y > 380 ? 255 : Math.round(-X * s + Y * c) + 30; I[y * RE.N + x] = b; if (b < 255) n[b]++; } ROT.push({ I, n }); }
function reliefMap(gray, w, h, K, camH, down) {
  const { f, r } = axesOf(down), nx = Math.round((2 * RE.X) / RE.R), ny = Math.round((RE.F1 - RE.F0) / RE.R), g = new Float32Array(nx * ny), bad = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) { const F = RE.F1 - (y + 0.5) * RE.R; for (let x = 0; x < nx; x++) { const X = -RE.X + (x + 0.5) * RE.R, Z = F * f[2] + X * r[2] + camH * down[2], i = y * nx + x; if (Z < 0.1) { bad[i] = 1; continue; } const u = (K.f * (F * f[0] + X * r[0] + camH * down[0])) / Z + K.cx - 0.5, v = (K.f * (F * f[1] + X * r[1] + camH * down[1])) / Z + K.cy - 0.5; if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) { bad[i] = 1; continue; } const a = u | 0, b = v | 0, p = u - a, q = v - b, j = b * w + a, z = (gray[j] * (1 - p) + gray[j + 1] * p) * (1 - q) + (gray[j + w] * (1 - p) + gray[j + w + 1] * p) * q; if (z < 2) bad[i] = 1; g[i] = Math.log(z + 6); } }
  const lo = box(g, nx, ny, 3), T = []; for (let i = 0; i < g.length; i++) g[i] -= lo[i];
  const N = RE.N, P = new Float32Array(60), E = new Float32Array(12), PP = new Float32Array(720);
  for (let y0 = 0; y0 + N <= ny; y0 += RE.ST) for (let x0 = 0; x0 + N <= nx; x0 += RE.ST) {
    let b = 0; for (let y = 0; y < N; y += 5) for (let x = 0; x < N; x += 5) b += bad[(y0 + y) * nx + x0 + x]; if (b > 1) continue; let tot = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const z = g[(y0 + y) * nx + x0 + x]; tot += z * z; } tot /= N * N;
    for (let a = 0; a < 12; a++) {
      P.fill(0); const { I, n } = ROT[a]; for (let y = 0, k = 0; y < N; y++) { const o = (y0 + y) * nx + x0; for (let x = 0; x < N; x++, k++) if (I[k] < 255) P[I[k]] += g[o + x]; } let e = 0, m = 0; for (let i = 13; i < 48; i++) { P[i] /= n[i] || 1; m += P[i] / 35; } for (let i = 13; i < 48; i++) { P[i] -= m; e += P[i] * P[i]; } e /= 35; E[a] = e;
      for (let i = 13; i < 48; i++) PP[a * 60 + i] = P[i];
    }
    const rep = (a) => { const P = PP.subarray(a * 60, a * 60 + 60), e = E[a]; let best = 0, bl = 0; for (let L = 3; L <= 11; L++) { let s = 0; for (let i = 13; i + L < 48; i++) s += P[i] * P[i + L]; s /= (35 - L) * (e || 1); if (s <= best) continue; const h2 = L / 2, i0 = Math.floor(h2), t = h2 - i0; let q = 0; for (let i = 13; i + i0 + 1 < 48; i++) q += P[i] * (P[i + i0] * (1 - t) + P[i + i0 + 1] * t); if (q < 0) { best = s; bl = L; } } return [best, bl * RE.R]; };
    let a = 0; for (let i = 1; i < 12; i++) if (E[i] > E[a]) a = i; const o = (a + 6) % 12, [ac, p] = rep(a), [aco, po] = rep(o), F = RE.F1 - (y0 + N / 2) * RE.R, X = -RE.X + (x0 + N / 2) * RE.R; T.push({ X, F, a, e: Math.sqrt(E[a]), o: Math.sqrt(E[o]), ac, p, aco, po, s: Math.sqrt(tot), x0, y0 });
  }
  return { T, g, bad, nx, ny };
}

/* Botones o cuadrícula: se suma la autocorrelación de todos los trozos de la mancha, y así el ruido de uno solo no decide */
const LM = 13, LW = 2 * LM + 1;
function lattice(D, L) {
  const { g, nx } = D, N = RE.N, A = new Float32Array(LW * LW); let e = 0;
  for (const t of L) { let q = 0; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const z = g[(t.y0 + y) * nx + t.x0 + x]; q += z * z; } if (q < 1e-6) continue; e++;
    for (let dy = 0; dy <= LM; dy++) for (let dx = -LM; dx <= LM; dx++) { let s = 0; const xa = Math.max(0, -dx), xb = Math.min(N, N - dx); for (let y = 0; y < N - dy; y += 1) { let i = (t.y0 + y) * nx + t.x0 + xa, j = i + dy * nx + dx; for (let x = xa; x < xb; x++, i++, j++) s += g[i] * g[j]; } s *= (N * N) / ((xb - xa) * (N - dy) * q); A[(LM + dy) * LW + LM + dx] += s; if (dy) A[(LM - dy) * LW + LM - dx] += s; else if (dx > 0) A[LM * LW + LM - dx] = A[LM * LW + LM + dx]; } }
  if (!e) return null; for (let i = 0; i < A.length; i++) A[i] /= e; const at = (x, y) => { x += LM; y += LM; if (x < 0 || y < 0 || x >= LW - 1 || y >= LW - 1) return -1; const a = x | 0, b = y | 0, p = x - a, q = y - b, j = b * LW + a; return (A[j] * (1 - p) + A[j + 1] * p) * (1 - q) + (A[j + LW] * (1 - p) + A[j + LW + 1] * p) * q; };
  /* dos direcciones casi perpendiculares y de paso parecido; hf: a medio paso en recto; dg: a medio paso en diagonal */
  let b = { s: 0 }; for (let a = 0; a < 24; a++) for (let r = 4; r <= 12; r += 0.5) { const t = (a * Math.PI) / 24, x = r * Math.cos(t), y = r * Math.sin(t), v = at(x, y); if (v < b.s) continue; for (let d = -2; d <= 2; d++) for (let k = 0.8; k <= 1.26; k += 0.09) { const u = t + Math.PI / 2 + (d * Math.PI) / 36, X = r * k * Math.cos(u), Y = r * k * Math.sin(u), z = at(X, Y), m = Math.min(v, z); if (m <= b.s) continue; const hf = (at(x / 2, y / 2) + at(X / 2, Y / 2)) / 2, dg = (at((x + X) / 2, (y + Y) / 2) + at((x - X) / 2, (y - Y) / 2)) / 2; if (dg > m * 0.6) continue; b = { s: m, r: r * RE.R, k, hf, dg, a: a * 7.5 }; } }
  return b;
}

/* Caminos de rayas: trozos con rayas en la misma dirección, uno detrás de otro, en una franja estrecha y con suelo sin esas rayas a los dos lados.
   La baldosa corriente de Vigo también parece rayada de lejos, pero ocupa la acera entera. */
function ribPaths(D) {
  const { T } = D, out = [], R = T.map((t) => (t.e > 1.8 * t.o && t.ac > 0.22 && t.e > 0.008 ? t.a : -1));
  for (let a = 0; a < 12; a++) {
    const c = Math.cos((a * Math.PI) / 12), s = Math.sin((a * Math.PI) / 12), B = new Map(); let any = 0;
    T.forEach((t, i) => { const d = Math.min(Math.abs(R[i] - a), 12 - Math.abs(R[i] - a)), on = R[i] >= 0 && d <= 1, q = Math.round((-t.X * s + t.F * c) / 0.12), l = t.X * c + t.F * s; if (on) any++; if (!B.has(q)) B.set(q, []); B.get(q).push([l, on ? 1 : 0, i]); }); if (any < 5) continue;
    const dens = (q0, q1, l0, l1) => { let n = 0, k = 0; for (let q = q0; q <= q1; q++) for (const [l, on] of B.get(q) || []) if (l >= l0 && l <= l1) { k++; n += on; } return [n, k]; };
    for (let q = -40; q <= 60; q++) for (const wn of [2, 3, 5, 7, 9]) {
      const L = []; for (let i = q; i < q + wn; i++) for (const e of B.get(i) || []) L.push(e); if (L.length < 5) continue; L.sort((p, r) => p[0] - r[0]);
      /* tramo más largo con al menos el 60 % de trozos rayados */
      let sum = 0, st = 0, best = null; const on = L.filter((e) => e[1]); if (on.length < 5) continue; for (let i = 0; i < on.length; i++) for (let j = on.length - 1; j >= i + 4; j--) { const l0 = on[i][0], l1 = on[j][0]; if (l1 - l0 < 0.75) break; if (best && l1 - l0 <= best.l1 - best.l0) break; const n = L.filter((e) => e[0] >= l0 && e[0] <= l1).length; if ((j - i + 1) / n >= 0.6) { best = { l0, l1, n: j - i + 1, d: (j - i + 1) / n, ids: on.slice(i, j + 1).map((e) => e[2]) }; break; } }
      if (!best || best.l1 - best.l0 < wn * 0.12 * 1.3) continue; const A = dens(q - 4, q - 2, best.l0, best.l1), Z = dens(q + wn + 1, q + wn + 3, best.l0, best.l1); if (A[1] < 3 || Z[1] < 3) continue; const f = Math.max(A[0] / A[1], Z[0] / Z[1]); if (f > 0.34) continue;
      /* Las rayas de una guía están todas a la misma distancia; en la tierra movida al andar, cada trozo da una distinta */
      const Q = best.ids.map((i) => T[i].p).sort((x, y) => x - y), md = Q[Q.length >> 1], same = Q.filter((x) => Math.abs(x - md) < 0.0085).length / Q.length; if (same < 0.6) continue;
      const sc = (best.l1 - best.l0) * (best.d - f) * Math.min(1.3, 0.7 + wn * 0.12); out.push({ sc, c, s, q: (q + (wn - 1) / 2) * 0.12, w: wn * 0.12, l0: best.l0 - 0.16, l1: best.l1 + 0.16, d: best.d, f, same, p: md, ac: best.ids.reduce((x, i) => x + T[i].ac, 0) / best.ids.length });
    }
  }
  out.sort((p, r) => r.sc - p.sc); const keep = []; for (const b of out) { if (keep.length > 2) break; const lm = (b.l0 + b.l1) / 2, X = lm * b.c - b.q * b.s, F = lm * b.s + b.q * b.c; if (keep.some((k) => Math.abs(-X * k.s + F * k.c - k.q) < 0.7 && Math.abs(k.c * b.c + k.s * b.s) > 0.8)) continue; if (keep.some((k) => { const u = (k.l0 + k.l1) / 2; return Math.hypot(u * k.c - k.q * k.s - X, u * k.s + k.q * k.c - F) < 0.5; })) continue; keep.push(b); }
  return keep.map((b) => ({ a: [b.l0 * b.c - b.q * b.s, b.l0 * b.s + b.q * b.c], b: [b.l1 * b.c - b.q * b.s, b.l1 * b.s + b.q * b.c], ...b }));
}

/* Botones: hasta tres manchas de 80 cm con relieve en dos direcciones. Se aceptan si el dibujo es de puntos sueltos: en la cuadrícula de las baldosas y en las tapas de registro,
   a medio paso en diagonal la luz es justo la contraria (dg muy negativo). */
/* hf: cuánto se parece el dibujo a medio paso en recto. Los botones están sueltos: a medio paso hay hueco (de -0,1 a 0,02 en Vigo).
   La baldosa de barras, la más corriente en las aceras de Vigo, tiene surcos seguidos y nunca baja de 0,07. */
const HF = 0.055;
/* Botones muy marcados (metálicos, por ejemplo): la cuadrícula se repite mucho y a medio paso no se parece. La losa de barras de Vigo se parece a medio paso (0,15 o más). */
const clearDots = (l, n, F) => !!l && l.s >= 0.5 && F <= 3.3 && ((n >= 15 && l.hf <= -0.05 && l.r >= 0.045) || (n >= 20 && F <= 2.6 && l.hf < 0.2 && l.r >= 0.05 && l.r <= 0.066 && l.dg > -0.3));
function findButtons(D, flojo) {
  const { T } = D, C = T.filter((t) => t.s > 0.007 && t.o > 0.3 * t.e && (t.ac > 0.2 || t.aco > 0.2)), out = [], used = new Set();
  for (let it = 0; it < 4 && out.length < 8; it++) {
    let best = null; for (const c of T) { const L = C.filter((t) => !used.has(t) && Math.abs(t.X - c.X) < 0.34 && Math.abs(t.F - c.F) < 0.34); if (L.length >= 5 && (!best || L.length > best.L.length)) best = { c, L }; } if (!best) break; const { c, L } = best; L.forEach((t) => used.add(t));
    const l = lattice(D, L.length > 10 ? L.filter((_, i) => i % 2 === 0) : L); const claro = clearDots(l, L.length, c.F); if (!l || !claro && (l.s < 0.28 || l.dg < -0.3 || l.dg < -0.57 * l.s || l.r < 0.035 || l.hf - l.dg > 0.34 || c.F > 2.6)) continue; const duro = claro || l.hf <= HF; if (!duro && !flojo) continue; out.push({ X: c.X, F: c.F, n: L.length, l, L, duro });
  }
  return out;
}

/* ─── Todo lo que hay en el suelo para seguir con el bastón: banda rojiza (de lejos), rayas y botones (de cerca, por el relieve) ─── */
function findWays(px, g, w, h, K, camH, down, flojo) {
  const D = reliefMap(g, w, h, K, camH, down), M = floorColors(px, w, h, K, camH, down), out = { ...findZones(M, D), vias: [], corr: null, nudos: [], cells: [] };
  /* Con una guía de rayas ya confirmada, un cuadro menos nítido vale como cruce de la guía, pero no como aviso de paso */
  for (const b of findButtons(D, flojo)) { out.nudos.push([b.X, b.F]); if (b.duro) for (const t of b.L) out.cells.push(t.X, t.F); }
  for (const p of ribPaths(D)) {
    if (p.sc < 0.5) continue; const t = tone(M, p.a, p.b, Math.max(0.3, p.w - 0.1), p.w + 0.32); if (!t || !goodRibs(p, t)) continue;
    if (p.w < 0.7 || t.w < 0.64) out.vias.push({ a: t.a, b: t.b, ancho: Math.min(t.w, p.w + 0.2) }); else if (!out.corr) out.corr = { a: t.a, b: t.b, ancho: t.w, lleno: 1, rayas: true };
  }
  return out;
}
/* Rayas muy claras y seguidas valen aunque el brillo del suelo cambie el tono a un lado; si son flojas, el tono tiene que confirmarlo */
/* La guía tiene las rayas juntas, cada 4 a 6,4 cm. A 8 o 9 cm son las barras de la baldosa corriente */
const goodRibs = (p, t) => p.p < 0.076 && (p.w < 0.7 && p.sc > 1.2 && p.d > 0.62 && p.same > 0.65 && p.ac > RIB_AC ? t.sc > 0.7 && t.hit > 0.4 : t.sc > 0.6 && t.hit > 0.7 && t.dos > 0.5), RIB_AC = 0.42;


/* ─── Zonas podotáctiles enteras ───
   En Vigo la guía del paso tiene forma de T: un brazo que cruza la acera y otro a lo largo del bordillo. En las esquinas es una L, o un cuadro si no cabe.
   Se prueban varios umbrales de «rojizo respecto a su alrededor» y se queda con las manchas de borde nítido. Una mancha es guía si convencen juntos su salto de color, su tamaño, su relieve y el suelo de alrededor. */
const ZC = 0.12;          // casillas de 12 cm: basta para la forma y va cuatro veces más rápido
function halve(M) { const nx = M.nx >> 1, ny = M.ny >> 1, A = [0, 1, 2].map(() => new Float32Array(nx * ny)), ok = new Uint8Array(nx * ny); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let k = 0; const s = [0, 0, 0]; for (const j of [0, 1, M.nx, M.nx + 1]) { const i = 2 * y * M.nx + 2 * x + j; if (M.ok[i]) { k++; for (let c = 0; c < 3; c++) s[c] += M.A[c][i]; } } if (k > 1) { ok[y * nx + x] = 1; for (let c = 0; c < 3; c++) A[c][y * nx + x] = s[c] / k; } } return { A, ok, nx, ny }; }
function zoneMaps(M, D) {
  const { A, ok, nx, ny } = M, N = nx * ny, blur = (a) => { const o = new Float32Array(N); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let s = 0, k = 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const X = x + c, Y = y + b; if (X < 0 || Y < 0 || X >= nx || Y >= ny || !ok[Y * nx + X]) continue; s += a[Y * nx + X]; k++; } o[y * nx + x] = k ? s / k : 0; } return o; };
  const m = blur(A[1]), rb = blur(A[2]), V = []; for (let i = 0; i < N; i++) if (ok[i]) V.push(rb[i]); V.sort((a, b) => a - b); const md = V[V.length >> 1] || 0, T = new Float32Array(N), S = new Float32Array(N), w = []; for (let i = 0; i < N; i++) T[i] = m[i] + 0.3 * Math.max(-0.1, Math.min(0.1, rb[i] - md));
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { if (!ok[y * nx + x]) continue; w.length = 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const X = x + c, Y = y + b; if (X >= 0 && Y >= 0 && X < nx && Y < ny && ok[Y * nx + X]) w.push(T[Y * nx + X]); } w.sort((a, b) => a - b); S[y * nx + x] = w[w.length >> 1]; }
  /* 0: sin medir; 1: liso; 2: rayas; 3: botones */
  const R = new Uint8Array(N); for (const t of D.T) { const v = t.e > 0.008 && t.o > 0.3 * t.e && (t.ac > 0.2 || t.aco > 0.2) ? 3 : t.e > 1.6 * t.o && t.ac > 0.22 && t.e > 0.008 ? 2 : 1, x = Math.floor((t.X + GC.X) / ZC), y = Math.floor((t.F - GC.F0) / ZC); for (const [a, b] of [[0, 0], [1, 0], [0, 1]]) if (x + a >= 0 && x + a < nx && y + b >= 0 && y + b < ny && (v > R[(y + b) * nx + x + a] || !a && !b)) R[(y + b) * nx + x + a] = v; }
  return { S, R };
}
function morph(M, nx, ny, r, any) {          // any: dilatar; si no, erosionar
  let a = M; for (const [dx, dy, L, P] of [[1, nx, nx, ny], [nx, 1, ny, nx]]) { const o = new Uint8Array(M.length); for (let p = 0; p < P; p++) { const q = p * dy; let s = 0; for (let l = 0; l < Math.min(L, r); l++) s += a[q + l * dx]; for (let l = 0; l < L; l++) { if (l + r < L) s += a[q + (l + r) * dx]; if (l - r - 1 >= 0) s -= a[q + (l - r - 1) * dx]; const n = Math.min(L, l + r + 1) - Math.max(0, l - r); o[q + l * dx] = any ? (s > 0 ? 1 : 0) : s === n ? 1 : 0; } } a = o; } return a;
}
function zoneList(M, Z) {
  const { A, ok, nx, ny } = M, { S, R } = Z, N = nx * ny, V = []; for (let i = 0; i < N; i++) if (ok[i]) V.push(S[i]); const out = []; if (V.length < 375) return out; const n0 = V.length; V.sort((a, b) => a - b); const done = new Set(), med = (a) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; }, sd = (a) => { let s = 0, q = 0; for (const v of a) { s += v; q += v * v; } s /= a.length; return Math.sqrt(Math.max(0, q / a.length - s * s)); };
  for (let k = 0; k < 12; k++) {
    const th = V[Math.floor(n0 * (0.12 + (0.83 * k) / 11))]; let B = new Uint8Array(N); for (let i = 0; i < N; i++) if (ok[i] && S[i] > th) B[i] = 1; B = morph(morph(B, nx, ny, 1, false), nx, ny, 1, true); const L = new Uint8Array(N), st = [];
    for (let i0 = 0; i0 < N; i0++) {
      if (!B[i0] || L[i0]) continue; const C = [i0]; L[i0] = 1; for (let h = 0; h < C.length; h++) { const i = C[h], x = i % nx; for (const j of [x ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, i - nx, i + nx]) if (j >= 0 && j < N && B[j] && !L[j]) { L[j] = 1; C.push(j); } }
      if (C.length < 36 || C.length > 0.78 * n0) continue; let G = new Uint8Array(N); for (const i of C) G[i] = 1; G = morph(morph(G, nx, ny, 1, true), nx, ny, 1, false); const cell = []; for (let i = 0; i < N; i++) if (G[i]) cell.push(i);
      /* Salto de color a través del borde: a 18 cm hacia dentro y hacia fuera */
      const d = [], fine = (x, y) => (x >= 0 && y >= 0 && x < nx && y < ny && ok[y * nx + x] ? S[y * nx + x] : NaN), g = (x, y) => (x >= 0 && y >= 0 && x < nx && y < ny ? G[y * nx + x] : 0); let per = 0;
      for (const i of cell) { const x = i % nx, y = (i / nx) | 0; if (g(x - 1, y) && g(x + 1, y) && g(x, y - 1) && g(x, y + 1)) continue; per++; let gx = 0, gy = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (g(x + a, y + b)) { gx += a; gy += b; } const q = Math.hypot(gx, gy); if (q < 1) continue; gx /= q; gy /= q; const p = fine(Math.round(x + gx * 1.5), Math.round(y + gy * 1.5)) - fine(Math.round(x - gx * 1.5), Math.round(y - gy * 1.5)); if (p === p) d.push(p); }
      if (d.length < 13) continue; d.sort((a, b) => a - b); const jump = d[d.length >> 1], low = d[Math.floor(d.length * 0.2)], In = cell.map((i) => S[i]), ms = med(In), ns = med(In.map((v) => Math.abs(v - ms))) + 0.002, sc = low / ns; if (jump < 0.004 || sc < 0.4) continue;
      const O = morph(G, nx, ny, 2, true), O1 = G, I1 = morph(G, nx, ny, 1, false), a = [0, 1, 2].map(() => []), o = [0, 1, 2].map(() => []), rest = []; let ri = 0, bi = 0, ki = 0, ro = 0, ko = 0; for (let i = 0; i < N; i++) { if (!ok[i]) continue; if (!G[i]) rest.push(A[1][i]); if (I1[i]) { for (let c = 0; c < 3; c++) a[c].push(A[c][i]); if (R[i]) { ki++; if (R[i] > 1) ri++; if (R[i] === 3) bi++; } } else if (O[i] && !O1[i]) { for (let c = 0; c < 3; c++) o[c].push(A[c][i]); if (R[i]) { ko++; if (R[i] > 1) ro++; } } }
      if (a[0].length < 5 || o[0].length < 6 || rest.length < 20) continue; const sa = sd(a[1]), so = sd(o[1]), am = a.map(med), om = o.map(med); rest.sort((p, q) => p - q); let mx = 0, my = 0; for (const i of cell) { mx += i % nx; my += (i / nx) | 0; } mx /= cell.length; my /= cell.length; let sx = 0, sy = 0, sq = 0; for (const i of cell) { const x = (i % nx) - mx, y = ((i / nx) | 0) - my; sx += x * x; sy += y * y; sq += x * y; } const an = Math.atan2(2 * sq, sx - sy) / 2, c = Math.cos(an), s = Math.sin(an); let l0 = 1e9, l1 = -1e9, q0 = 1e9, q1 = -1e9; for (const i of cell) { const x = (i % nx) - mx, y = ((i / nx) | 0) - my, l = x * c + y * s, q = -x * s + y * c; l0 = Math.min(l0, l); l1 = Math.max(l1, l); q0 = Math.min(q0, q); q1 = Math.max(q1, q); }
      const W = (q1 - q0 + 1) * ZC, H = (l1 - l0 + 1) * ZC, area = cell.length * ZC * ZC;
      out.push({ cell, area, bot: ki > 5 ? bi / ki : 0, ray: ki > 5 ? (ri - bi) / ki : 0, f: [jump * 20, low * 20, Math.min(sc, 10) / 5, d.length / per, Math.log(area), om[1] * 20, (am[1] - om[1]) * 20, (am[2] - om[2]) * 10, (am[0] - om[0]) * 3, ki > 5 ? ri / ki : 0, ko > 5 ? ro / ko : 0, area / (W * H), W, H / 5, so * 20, sa * 20, (am[2] - om[2] - am[1] + om[1]) * 20, (rest[Math.floor(rest.length * 0.9)] - rest[Math.floor(rest.length * 0.1)]) * 10] });
    }
  }
  return out;
}
/* Pesos ajustados con diez fotos de calles de Vigo y Madrid marcadas a mano, y con aceras y un camino de tierra como contraejemplo */
const ZW = [0.5003, 0.4909, 1.8748, -0.5552, 0.368, 0.2512, 0.2287, 0.2365, 0.0148, 4.0994, -2.3156, -0.5412, -0.0133, -0.7543, -1.2553, -0.8981, 0.044, -0.7619, -1.7341, -0.755], ZB = 0.1175;
/* Hojas secas, vallas, contenedores y luces de coche son mucho más rojos que una baldosa: cuentan en contra */
const zx = (f) => [...f, Math.max(0, f[7] / 10 - 0.12) * 10, Math.max(0, f[6] / 20 - 0.09) * 10];
/* ¿Es baldosa de barras? Se mira el dibujo dentro de la mancha, cerca, donde se distingue */
function bars(D, M, z) {
  const G = new Set(z.cell), L = D.T.filter((t) => t.F < 2.8 && t.s > 0.007 && G.has(Math.floor((t.F - GC.F0) / ZC) * M.nx + Math.floor((t.X + GC.X) / ZC))); if (L.length < 6) return false;
  const l = lattice(D, L.length > 24 ? L.filter((_, i) => i % Math.ceil(L.length / 16) === 0) : L); return !!l && l.s > 0.25 && l.hf > 0.09;
}
/* Una zona de aviso contrasta con la acera o lleva un dibujo que se repite. El granito tiene grano, pero ni una cosa ni la otra:
   su mancha solo cuenta si cambia mucho de color, si lleva rayas o si cerca se ven botones en cuadrícula. */
function zoneReal(D, M, z) {
  const j = z.f[6] / 20, G = new Set(z.cell), nx = M.nx, ny = M.ny; const rayas = z.ray >= 0.3; if (rayas && j >= 0.024) return true;
  const T = D.T.filter((t) => t.F < 2.8 && t.s > 0.007 && G.has(Math.floor((t.F - GC.F0) / ZC) * nx + Math.floor((t.X + GC.X) / ZC)));
  if (T.length >= 12) { const l = lattice(D, T.length > 24 ? T.filter((_, i) => i % Math.ceil(T.length / 16) === 0) : T); if (l && l.s > 0.3 && (rayas || l.hf <= HF)) return true; if (j < 0.05 && !(j >= 0.035 && z.f[7] >= 0.8)) return false; }
  if (j < 0.028) return false;
  /* Una tapa de registro: mancha pequeña, compacta y entera a la vista */
  if (z.area < 1) { let x0 = nx, x1 = 0, y0 = ny, y1 = 0, cut = false; for (const i of z.cell) { const x = i % nx, y = (i / nx) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const k of [x > 1 ? i - 2 : -1, x < nx - 2 ? i + 2 : -1, i - 2 * nx, i + 2 * nx]) if (k < 0 || k >= nx * ny || !M.ok[k]) cut = true; } const a = x1 - x0 + 1, b = y1 - y0 + 1; if (!cut && Math.max(a, b) < 1.7 * Math.min(a, b)) return false; }
  return true;
}
function findZones(M0, D) {
  const M = halve(M0), L = zoneList(M, zoneMaps(M, D)).map((z) => ({ ...z, p: (z.f[6] > 3 ? -9 : zx(z.f).reduce((s, v, i) => s + v * ZW[i], ZB)) })).filter((z) => z.p > 1 && z.area < (z.f[6] / 20 >= 0.04 && z.f[7] / 10 >= 0.1 && z.f[7] / 10 < 0.2 ? 17 : 9.5)).sort((a, b) => b.p - a.p), used = new Uint8Array(M.nx * M.ny), out = [];
  for (const z of L) { if (z.area > 3 * L[0].area && z.f[0] < 0.4 * L[0].f[0]) continue; /* el resto de la acera, no la guía */ let n = 0; for (const i of z.cell) n += used[i]; if (n > z.cell.length * 0.2) continue; if (!zoneReal(D, M, z) || (z.ray < 0.3 && bars(D, M, z))) { for (const i of z.cell) used[i] = 1; continue; } for (const i of z.cell) used[i] = 1; const c = []; for (const i of z.cell) if (M.ok[i]) c.push(-GC.X + ((i % M.nx) + 0.5) * ZC, GC.F0 + (((i / M.nx) | 0) + 0.5) * ZC); out.push({ c, p: 1 / (1 + Math.exp(-z.p)), bot: z.bot, ray: z.ray }); if (out.length > 2) break; }
  const V = []; for (let i = 0; i < M.ok.length; i++) if (M.ok[i]) V.push(M.A[1][i]); V.sort((a, b) => a - b); const md = V[V.length >> 1] || 0; let g = 0; for (const v of V) if (v < md - 0.08) g++; return { zonas: out, verde: V.length > 200 && (md > 0.1 || g / V.length > 0.17) };
}
/* ─── Bordillo con la calzada ───
   El asfalto apenas es más oscuro que el granito: por color solo no se distingue. Lo delata la raya blanca larga que lleva al lado, con acera clara por dentro y asfalto algo más oscuro por fuera.
   Devuelve la línea en metros: [lateral, delante] de un punto, su dirección y hacia dónde queda la calzada. Sin raya pintada todavía no se reconoce. */
function findKerb(G) {
  const { O, bad, nx, ny } = G, L = O[0], V = O[2], at = (A, X, F) => { const x = Math.floor((X + BO.X) / BO.C), y = Math.floor((F - BO.F0) / BO.C); if (x < 0 || y < 0 || x >= nx || y >= ny) return null; const i = y * nx + x; return bad[i] ? null : A[i]; };
  /* Celdas más claras que lo que tienen a 25 cm a los dos lados */
  const Q = [], yM = Math.min(ny, Math.round((3.6 - BO.F0) / BO.C)), xa = Math.round((BO.X - 1.9) / BO.C), xb = nx - xa;
  for (let y = 0; y < yM; y++) for (let x = xa; x < xb; x++) { const i = y * nx + x; if (bad[i]) continue; let r = 0; for (const [a, b] of [[5, 0], [4, 4], [0, 5], [4, -4]]) { const X = x + a, Y = y + b, U = x - a, W = y - b; if (X < 0 || U < 0 || X >= nx || U >= nx || Y < 0 || W < 0 || Y >= ny || W >= ny) continue; const p = Y * nx + X, q = W * nx + U; if (bad[p] || bad[q]) continue; r = Math.max(r, L[i] - Math.max(L[p], L[q])); } if (r > 0.07) Q.push(-BO.X + (x + 0.5) * BO.C, BO.F0 + (y + 0.5) * BO.C - 1.1); }
  if (Q.length < 40) return null;
  const NR = 80, H = new Uint16Array(36 * NR), C = []; for (let a = 0; a < 36; a++) { const t = ((a * 5 - 75) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t); for (let i = 0; i < Q.length; i += 2) { const b = Math.round((Q[i] * c - Q[i + 1] * s + 4) / 0.1); if (b >= 0 && b < NR) H[a * NR + b]++; } }
  for (let k = 0; k < 7; k++) { let b = 0; for (let i = 1; i < H.length; i++) if (H[i] > H[b]) b = i; if (H[b] < 14) break; const a = (b / NR) | 0, r = b % NR; C.push([a * 5 - 75, r * 0.1 - 4]); for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) { const A = a + i, R = r + j; if (A >= 0 && A < 36 && R >= 0 && R < NR) H[A * NR + R] = 0; } }
  const IN = [-0.45, -0.35, -0.25], OUT = [0.4, 0.5, 0.6, 0.7]; let best = null;
  for (const [a0, r0] of C) for (const da of [-2.5, 0, 2.5]) { const t = ((a0 + da) * Math.PI) / 180, dx = Math.sin(t), dz = Math.cos(t); for (const g of [1, -1]) {
    const ux = g * dz, uz = -g * dx; if (uz < -0.35) continue;          // la calzada, a un lado o delante; nunca hacia los pies
    for (let e = -0.25; e <= 0.11; e += 0.05) {
      const r = r0 * g + e, cx = ux * r, cz = 1.1 + uz * r, D = [], T = [], VV = []; let n = 0, s0 = 9, s1 = -9;
      for (let s = -2.6; s <= 3.6; s += 0.1) { const X = cx + dx * s, F = cz + dz * s; if (F < BO.F0 || F > 3.6 || Math.abs(X) > 1.9) continue; let I = 0, k = 0, v = 0; for (const d of IN) { const q = at(L, X + ux * d, F + uz * d); if (q != null) { I += q; k++; v += at(V, X + ux * d, F + uz * d); } } if (k < 2) continue; let U = 0, j = 0, w = 0; for (const d of OUT) { const q = at(L, X + ux * d, F + uz * d); if (q != null) { U += q; j++; w += at(V, X + ux * d, F + uz * d); } } if (j < 2) continue; let hi = -99; for (let d = -0.1; d <= 0.26; d += 0.05) { const q = at(L, X + ux * d, F + uz * d); if (q != null && q > hi) hi = q; }
        I /= k; n++; D.push(I - U / j); T.push(hi - I); VV.push(w / j - v / k); s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
      if (n < (uz > 0.6 ? 9 : 18)) continue; const d = med(D); if (d < 0.11 || d > 0.34) continue; const p = med(T), pint = T.filter((q) => q > 0.07).length / n; if (p < 0.09 || pint < 0.85 || Math.abs(med(VV)) > 0.05) continue;
      const ok = D.filter((q) => q > Math.max(0.05, d * 0.4) && q < d * 1.9 + 0.1).length / n; if (ok < 0.9) continue;
      const sc = Math.min(d, 0.3) + Math.min(p, 0.3) + 0.2 * ok + 0.2 * pint + 0.008 * Math.min(uz > 0.6 ? n * 2 : n, 30); if (sc >= 0.955 && (!best || sc > best.sc)) best = { sc, a: a0 + da, g, r, d, p, pint, ok, n, cx, cz, dx, dz, ux, uz, s0, s1 };
    }
  } }
  return best;
}
if (typeof self !== "undefined" && typeof window === "undefined" && self.postMessage) {
  let cx = null;
  self.onmessage = (e) => {
    const m = e.data;
    try {
      const t0 = performance.now(), w = m.bmp.width, h = m.bmp.height; if (!cx || cx.canvas.width !== w || cx.canvas.height !== h) cx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }); cx.drawImage(m.bmp, 0, 0); m.bmp.close();
      const p = cx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.3 * p[j] + 0.59 * p[j + 1] + 0.11 * p[j + 2];
      const K = { f: m.f, cx: w / 2, cy: h / 2 }, B = findPath(p, w, h, K, m.camH, m.down), line = (c) => c && { k: c.k, f0: c.f0, f1: c.f1 };
      const borde = { izq: line(B.izq), der: line(B.der), giro: B.giro, dos: !!B.dos, ancho: B.ancho, fuera: B.out }, franjas = m.reg ? stripes(groundMap(p, w, h, K, m.camH, m.down), m.reg) : undefined;
      const V = findWays(p, g, w, h, K, m.camH, m.down, m.guia); const kb = findKerb(groundMap(p, w, h, K, m.camH, m.down)); postMessage({ t: "botones", id: m.id, head: m.head, cells: V.cells, bordillo: kb && { x: kb.cx, f: kb.cz, dx: kb.dx, df: kb.dz, ux: kb.ux, uf: kb.uz }, borde, franjas, guia: (V.vias.length ? null : findGuide(p, w, h, K, m.camH, m.down).bandas[0]) || V.corr, vias: V.vias, nudos: V.nudos, zonas: V.zonas, verde: V.verde, ms: performance.now() - t0 });
    } catch (err) { postMessage({ t: "botones", id: m.id, head: m.head, cells: [], big: 0, error: String((err && err.message) || err).slice(0, 160) }); }
  };
}
