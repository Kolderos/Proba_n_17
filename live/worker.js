/* NAV-IA Directo · trabajador en segundo plano.
   Recibe imágenes de la cámara, estima la profundidad con Depth Anything V2 Small (métrico de interior en el modo Interior, general en la calle) y devuelve puntos en metros.
   Todo se calcula en el dispositivo: ninguna imagen sale de aquí. */
"use strict";
/* ════ Geometría (corre en el motor, live/worker.js) ════
   Cámara: x derecha, y abajo, z hacia delante. "down": dirección de la gravedad en esos ejes, del sensor del móvil. */
const GEO = { STEP: 2 };          // se usa 1 píxel de cada 2 en cada eje
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/* Escala de cada imagen. El modelo da distancias coherentes entre sí, pero en su propia unidad: falta el factor a metros.
   Hay dos pistas y se combinan: el suelo, a una altura conocida bajo el móvil, y el factor habitual del modelo, que cambia poco.
   Sin la segunda, el asiento de un sillón o una mesa pasan por suelo y todo sale al doble de lejos. */
const SCALE_F = 0.0022;          // factor habitual por píxel de focal
class Scale {
  constructor() { this.k = 0; this.p = 0; this.odd = 0; this.good = []; }
  reset() { this.k = 0; this.odd = 0; this.good = []; }
  fit(inv, w, h, K, camH, down) {
    this.p = this.k ? this.k * K.f : SCALE_F * K.f;
    /* Con el suelo bien visto varias veces ya se sabe el factor de este móvil: una encimera o un sofá que ocupan la imagen no pueden hacerse pasar por suelo */
    const L = this.good, M = L.length >= 8 ? L.slice().sort((a, b) => a - b)[L.length >> 1] * K.f : 0, sig = M ? 0.12 : 0.2; if (M) this.p = Math.exp(0.35 * Math.log(this.p) + 0.65 * Math.log(M));
    const g = [], q = [];
    for (let y = Math.floor(h * 0.3); y < h; y += 3) for (let x = 2; x < w; x += 4) {
      const gi = (((x + 0.5 - K.cx) / K.f) * down[0] + ((y + 0.5 - K.cy) / K.f) * down[1] + down[2]) / camH; if (gi < 0.14) continue;
      g.push(gi); q.push(inv[y * w + x]);
    }
    const n = g.length; let best = { score: -1e9, s: 0, seen: 0 };
    const test = (s, sg) => {
      let inl = 0, below = 0; for (let i = 0; i < n; i++) { const e = q[i] / (s * g[i]) - 1; if (e > -0.09 && e < 0.09) inl++; else if (e < -0.18) below++; }
      const z = Math.log(s / this.p) / sg; return { score: (inl - 1.2 * below) * Math.exp(-0.5 * z * z), s, seen: inl / n, below: below / n };
    };
    if (n > 60) for (let k = -26; k <= 34; k++) { const r = test(this.p * Math.exp(k * 0.02), sig); if (r.score > best.score) best = r; }
    if (best.s) for (const k of [-0.013, -0.007, 0.007, 0.013]) { const r = test(best.s * Math.exp(k), sig); if (r.score > best.score) best = r; }
    /* Un suelo muy claro que no cuadra con el factor habitual, varias imágenes seguidas, manda sobre él (calle, pasillos largos) */
    if (n > 60 && best.seen < 0.45) { let wide = { score: -1e9 }; for (let k = -30; k <= 30; k++) { const r = test(SCALE_F * K.f * Math.exp(k * 0.03), 9); if (r.score > wide.score) wide = r; } if (wide.seen > 0.6 && wide.below < 0.05) { if (++this.odd >= 3) { best = wide; this.p = wide.s; } } else this.odd = 0; } else this.odd = 0;
    const ok = best.s > 0 && best.score > 0 && best.seen >= 0.12, trust = ok ? clampG((best.seen - 0.08) / 0.4, 0, 0.85) : 0;
    const s = Math.exp(trust * Math.log(ok ? best.s : this.p) + (1 - trust) * Math.log(this.p));
    if (ok) this.p = Math.exp(Math.log(this.p) + 0.25 * trust * Math.log(best.s / this.p));
    this.p = clampG(this.p, SCALE_F * K.f * 0.55, SCALE_F * K.f * 1.9);
    if (ok && best.seen > 0.3 && best.below < 0.06) { L.push(best.s / K.f); if (L.length > 80) L.shift(); }
    this.k = this.p / K.f;                       // se guarda por píxel de focal: vale para los dos tamaños de imagen
    return { s, seen: ok ? best.seen : 0, down };
  }
}
/* En la calle se usa el modelo general, que ve bien el suelo a la luz del sol pero da "cerca/lejos" sin unidad: hacen falta un factor y un desplazamiento
   (cerca = factor / metros + desplazamiento). Los dos salen del suelo, que se sabe a qué altura queda bajo el móvil. El desplazamiento absorbe también
   la pendiente de la calle y el pequeño retraso del sensor de inclinación, que antes convertían una acera en cuesta en un obstáculo a 2 metros. */
const STREET = { s: 5.1, t: 0.08 };
class ScaleShift {
  constructor() { this.reset(); }
  reset() { this.s = STREET.s; this.t = STREET.t; this.n = 0; }
  fit(q, w, h, K, camH, down) {
    const G = [], Q = []; for (let y = Math.floor(h * 0.3); y < h; y += 4) for (let x = 2; x < w; x += 6) { const g = (((x + 0.5 - K.cx) / K.f) * down[0] + ((y + 0.5 - K.cy) / K.f) * down[1] + down[2]) / camH; if (g < 0.14) continue; G.push(g); Q.push(q[y * w + x]); }
    const n = G.length, ss = this.n > 4 ? 0.16 : 0.26, st = this.n > 4 ? 0.09 : 0.13; let best = { score: -1e9 }, r = 12345;
    const test = (s, t) => {
      if (!(s > 1)) return null; let inl = 0, below = 0; for (let i = 0; i < n; i++) { const e = (Q[i] - t) / (s * G[i]) - 1; if (e > -0.07 && e < 0.07) inl++; else if (e < -0.18) below++; }
      const a = Math.log(s / this.s) / ss, b = (t / s - this.t) / st; return { score: (inl - 1.2 * below) * Math.exp(-0.5 * (a * a + b * b)), s, t, seen: inl / n };
    };
    if (n > 80) {
      for (let k = 0; k < 220; k++) {
        r = (r * 16807) % 2147483647; const i = r % n; r = (r * 16807) % 2147483647; const j = r % n, dg = G[i] - G[j]; if (Math.abs(dg) < 0.08) continue;
        const s = (Q[i] - Q[j]) / dg, c = test(s, Q[i] - s * G[i]); if (c && c.score > best.score) best = c;
      }
      { const c = test(this.s, this.t * this.s); if (c && c.score > best.score) best = c; }
      if (best.s) { let m = 0, a = 0, b = 0, aa = 0, ab = 0; for (let i = 0; i < n; i++) { const e = (Q[i] - best.t) / (best.s * G[i]) - 1; if (e > -0.07 && e < 0.07) { m++; a += G[i]; b += Q[i]; aa += G[i] * G[i]; ab += G[i] * Q[i]; } } const d = m * aa - a * a; if (m > 30 && d > 1e-6) { const s = (m * ab - a * b) / d, c = test(s, (b - s * a) / m); if (c && c.score > best.score * 0.97) best = c; } }
    }
    const ok = best.score > 0 && best.seen >= 0.15, k = ok ? clampG((best.seen - 0.1) / 0.35, 0, 0.9) : 0;
    const s = ok ? Math.exp(k * Math.log(best.s) + (1 - k) * Math.log(this.s)) : this.s, t = ok ? k * (best.t / best.s) + (1 - k) * this.t : this.t;
    if (ok) { this.s = Math.exp(Math.log(this.s) + 0.3 * k * Math.log(best.s / this.s)); this.t += 0.3 * k * (best.t / best.s - this.t); this.n++; }
    this.s = clampG(this.s, 2.8, 9); this.t = clampG(this.t, -0.25, 0.4);
    /* Se devuelve 1/metros en cada píxel: a partir de aquí todo es igual que con el otro modelo */
    const out = new Float32Array(w * h), off = t * s; for (let i = 0; i < out.length; i++) out[i] = Math.max((q[i] - off) / s, 1 / 60);
    return { inv: out, s: 1, seen: ok ? best.seen : 0, k: s, t, down };
  }
}
const clampG = (v, a, b) => Math.max(a, Math.min(b, v));
/* Puntos para el mapa: [lateral, delante, altura, 1 = más allá del alcance]. Se descartan los del borde entre algo cercano y su fondo:
   ahí el modelo inventa distancias intermedias, y eran una de las causas de avisos falsos. */
/* thin (en la calle): en los bordes se conservan los píxeles que ya están en lo más cercano. Sin eso, a un bolardo de 15 cm visto a 3 m no le quedaba casi nada. */
function toPoints(inv, w, h, K, camH, down, s, gain, mask, thin) {
  const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]);
  const right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]];
  const st = GEO.STEP, out = new Float32Array(Math.ceil(h / st) * Math.ceil(w / st) * 4); let n = 0, mi = 0;
  for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st, mi++) {
    const q = inv[y * w + x], a = inv[y * w + Math.max(0, x - 2)], b = inv[y * w + Math.min(w - 1, x + 2)], c = inv[Math.max(0, y - 2) * w + x];
    const Z = s / q, px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z;
    const H = camH - (px * down[0] + py * down[1] + Z * down[2]);
    let F = (px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain, X = (px * right[0] + py * right[1] + Z * right[2]) * gain;
    if (mask) mask[mi] = F < 6 && H < 0.2 + 0.03 * F ? 1 : F < 5 && H > 0.25 + 0.03 * F && H < 1.9 ? 2 : 0;
    if ((Math.abs(a - b) > 0.22 * q && !(thin && q > 0.94 * Math.max(a, b))) || c > 1.25 * q) continue;
    let HH = H, cut = 0; const R = Math.hypot(X, F); if (!(F > 0.1)) continue;
    if (R > 6.3) { const k = 6.3 / R; X *= k; F *= k; HH = camH + (H - camH) * k; cut = 1; }
    out[n++] = X; out[n++] = F; out[n++] = HH; out[n++] = cut;
  }
  return out.slice(0, n);
}
/* Lateral y distancia de cada punto de la imagen, sin descartar ninguno: sirve para situar en el mapa el destino que señala Claude */
function fullPoints(inv, w, h, K, camH, down, s, gain) {
  const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]], st = GEO.STEP, out = []; 
  for (let y = 0; y < h; y += st) for (let x = 0; x < w; x += st) { const Z = s / inv[y * w + x], px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z; out.push((px * right[0] + py * right[1] + Z * right[2]) * gain, (px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain); }
  return Float32Array.from(out);
}
/* Puertas: el propio modelo de profundidad da una puntuación por cuadro de 14 × 14 píxeles. Se juntan los cuadros vecinos
   y solo cuentan si miden como una puerta: más de 1,6 m de alto y entre 0,45 y 2,2 m de ancho. */
function findDoors(score, inv, w, h, K, camH, down, s, gain) {
  const W = w / 14, Hh = h / 14, n = W * Hh, P = new Float32Array(n), lab = new Int16Array(n).fill(-1), out = [];
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { let a = 0, c = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= Hh) continue; a += score[Y * W + X]; c++; } P[y * W + x] = a / c; }
  const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]];
  for (let i0 = 0; i0 < n; i0++) {
    if (lab[i0] >= 0 || P[i0] < 0) continue;
    const q = [i0], C = []; lab[i0] = i0; let sum = 0;
    while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; C.push(i); sum += P[i]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, k = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < Hh && lab[k] < 0 && P[k] >= 0) { lab[k] = i0; q.push(k); } } }
    if (C.length < Math.max(6, n * 0.045)) continue;
    const X = [], F = [], H = []; let top = false;
    for (const i of C) {
      const u = (i % W) * 14 + 7, v = ((i / W) | 0) * 14 + 7, Z = s / inv[(v | 0) * w + (u | 0)], px = ((u - K.cx) / K.f) * Z, py = ((v - K.cy) / K.f) * Z;
      X.push((px * right[0] + py * right[1] + Z * right[2]) * gain); F.push((px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain); H.push(camH - (px * down[0] + py * down[1] + Z * down[2])); if (v < 14) top = true;
    }
    const so = (a) => a.slice().sort((x, y) => x - y), at = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))], sx = so(X), sf = so(F), sh = so(H), wide = Math.hypot(at(sx, 0.95) - at(sx, 0.05), at(sf, 0.9) - at(sf, 0.1)) + (14 / K.f) * at(sf, 0.5);
    if ((at(sh, 0.95) < 1.6 && !top) || wide < 0.45 || wide > 2.2 || at(sf, 0.5) > 6) continue;
    out.push({ x: at(sx, 0.5), f: at(sf, 0.5), w: wide, p: sum / C.length, n: C.length });
  }
  return out;
}
/* ════ Interior: qué hay alrededor, dirección por dirección ════
   La imagen se reparte en direcciones de 1,5 grados. En cada una se guarda a qué distancia está lo primero que estorbaría a una persona (near),
   a qué distancia está la pared o lo que haya a la altura del pecho (tall) y hasta dónde se ve suelo libre (floor). */
const ROOM = { bin: 1.5 * Math.PI / 180, n: 80 };
function roomScan(inv, w, h, K, camH, down, s, gain) {
  const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]];
  const N = ROOM.n, low = Array.from({ length: N }, () => []), hi = Array.from({ length: N }, () => []), fl = Array.from({ length: N }, () => []), top = new Float32Array(N);
  /* La propia mano: algo que entra por abajo a menos de 60 cm, más estrecho que medio encuadre y que no llega arriba. Se sigue hacia arriba mientras la distancia no dé un salto.
     Con el móvil por delante no hay otra cosa que entre así, y si no se quita, la app cree que hay un obstáculo pegado. */
  const cw = w >> 1, own = new Int16Array(cw).fill(h), P3 = (x, y) => { const Z = s / inv[y * w + x], px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z; return [(px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain, camH - (px * down[0] + py * down[1] + Z * down[2])]; };
  for (let c = 0; c < cw; c++) { const x = c * 2; let y = h - 2, [F, H] = P3(x, y); if (!(F < 0.6 && H > 0.09 && H < 1.1)) continue; let p = F, last = y; for (y -= 2; y > 0; y -= 2) { [F, H] = P3(x, y); if (H < 0.1 || F > 0.95 || F - p > 0.07) break; p = Math.max(p, F); last = y; } own[c] = last; }
  let hand = false; for (let c = 0; c < cw;) { if (own[c] >= h) { c++; continue; } let e = c, ty = h; while (e < cw && (own[e] < h || own[e + 1] < h || own[e + 2] < h)) { ty = Math.min(ty, own[e]); e++; } if (e - c > cw * 0.78 || ty < h * 0.3 || e - c < 4) { for (let k = c; k < e; k++) own[k] = h; } else hand = true; c = e; }
  const hz = new Uint8Array(cw); if (hand) { const o2 = own.slice(); for (let c = 0; c < cw; c++) { let m = h; for (let k = -3; k <= 3; k++) if (o2[c + k] < m) m = o2[c + k]; if (m < h) { own[c] = Math.max(0, m - 5); hz[c] = 1; } } }
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (hand && y >= own[x >> 1]) continue;
    const q = inv[y * w + x], a = inv[y * w + Math.max(0, x - 2)], b = inv[y * w + Math.min(w - 1, x + 2)]; if (Math.abs(a - b) > 0.25 * q && q < 0.94 * Math.max(a, b)) continue;
    const Z = s / q, px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z, H = camH - (px * down[0] + py * down[1] + Z * down[2]);
    const F = (px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain, X = (px * right[0] + py * right[1] + Z * right[2]) * gain; if (!(F > 0.12)) continue;
    const i = Math.floor(Math.atan2(X, F) / ROOM.bin + N / 2); if (i < 0 || i >= N) continue; const R = Math.hypot(X, F); if (R < 0.95 && hz[x >> 1]) continue;       // restos del borde de la mano
    if (H < 0.13 + 0.03 * R) { if (H > -0.3 - 0.05 * R) fl[i].push(R); continue; }
    if (H > 2.05) continue; if (H > 0.22 + 0.03 * R) low[i].push(R); if (H > 0.95) hi[i].push(R); if (H > top[i]) top[i] = H;
  }
  const at = (a, p) => { if (a.length < 4) return NaN; a.sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
  const near = new Float32Array(N), tall = new Float32Array(N), floor = new Float32Array(N), fmin = new Float32Array(N);
  for (let i = 0; i < N; i++) { near[i] = at(low[i], 0.06); tall[i] = at(hi[i], 0.35); floor[i] = at(fl[i], 0.95); fmin[i] = at(fl[i], 0.03); }
  return { near, tall, floor, fmin, top, hand };
}
const azOf = (i, N = ROOM.n) => (i + 0.5 - N / 2) * ROOM.bin;
/* Lateral, delante, altura y profundidad de cada punto, a la mitad de resolución: sirve para poner en metros los objetos que reconoce el otro detector */
function depthGrid(inv, w, h, K, camH, down, s, gain) {
  const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]], out = new Float32Array((w >> 1) * (h >> 1) * 4); let n = 0;
  for (let y = 0; y < (h >> 1) * 2; y += 2) for (let x = 0; x < (w >> 1) * 2; x += 2) { const Z = s / inv[y * w + x], px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z; out[n++] = (px * right[0] + py * right[1] + Z * right[2]) * gain; out[n++] = (px * fwd[0] + py * fwd[1] + Z * fwd[2]) * gain; out[n++] = camH - (px * down[0] + py * down[1] + Z * down[2]); out[n++] = Z * gain; }
  return out;
}
/* ─── Gran angular en interiores ───
   A 0,7x el modelo conserva las formas pero cambia de tamaño todo de una imagen a otra. Por eso la imagen ancha no se mide sola: se encaja sobre la última de 1x,
   que sí está en metros, en la parte que las dos ven. De ahí salen un factor y un desplazamiento que valen también para los lados. */
const camBasis = (down, head) => { const zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]]; return { fwd, right, down, c: Math.cos(head), s: Math.sin(head) }; };
/* Puntos de una imagen ya medida, en el sitio: [x, z, hacia abajo desde el móvil] */
function roomPoints(inv, w, h, K, down, head, pos, s) {
  const B = camBasis(down, head), out = []; for (let y = 2; y < h; y += 5) for (let x = 2; x < w; x += 5) { const q = inv[y * w + x], a = inv[y * w + x - 2], b = inv[y * w + Math.min(w - 1, x + 2)]; if (Math.abs(a - b) > 0.12 * q) continue; const Z = s / q, px = ((x + 0.5 - K.cx) / K.f) * Z, py = ((y + 0.5 - K.cy) / K.f) * Z, X = px * B.right[0] + py * B.right[1] + Z * B.right[2], F = px * B.fwd[0] + py * B.fwd[1] + Z * B.fwd[2]; out.push(pos[0] + X * B.c + F * B.s, pos[1] - X * B.s + F * B.c, px * down[0] + py * down[1] + Z * down[2]); }
  return out;
}
/* Devuelve 1/metros en cada píxel, o null si las dos imágenes no cuadran */
function alignWide(inv, w, h, K, down, head, pos, pts) {
  const B = camBasis(down, head), Q = [], P = [];
  for (let i = 0; i < pts.length; i += 3) { const dx = pts[i] - pos[0], dz = pts[i + 1] - pos[1], X = dx * B.c - dz * B.s, F = dx * B.s + dz * B.c, D = pts[i + 2], Z = B.right[2] * X + B.fwd[2] * F + down[2] * D; if (Z < 0.15) continue; const u = (K.f * (B.right[0] * X + B.fwd[0] * F + down[0] * D)) / Z + K.cx, v = (K.f * (B.right[1] * X + B.fwd[1] * F + down[1] * D)) / Z + K.cy; if (u < 0 || v < 0 || u >= w || v >= h) continue; Q.push(inv[(v | 0) * w + (u | 0)]); P.push(1 / Z); }
  const n = Q.length; if (n < 250) return null; const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; }; let a = med(P.map((p, i) => p / Q[i])), b = 0, tol = 0.35, k = 0;
  for (let it = 0; it < 6; it++) {
    let m = 0, x = 0, y = 0, xx = 0, xy = 0; const E = []; for (let i = 0; i < n; i++) { const e = Math.abs(a * Q[i] + b - P[i]) / P[i]; E.push(e); if (e > tol) continue; const wt = 1 / P[i]; m += wt; x += wt * Q[i]; y += wt * P[i]; xx += wt * Q[i] * Q[i]; xy += wt * Q[i] * P[i]; k++; }
    const d = m * xx - x * x; if (!(d > 1e-9)) return null; a = (m * xy - x * y) / d; b = (y - a * x) / m; if (!(a > 0)) return null; tol = clampG(2.2 * med(E), 0.05, 0.3);
  }
  const E = P.map((p, i) => Math.abs(a * Q[i] + b - p) / p), err = med(E); if (err > 0.1) return null;
  const out = new Float32Array(w * h); for (let i = 0; i < out.length; i++) out[i] = Math.max(a * inv[i] + b, 1 / 12); return { inv: out, err, n };
}


/* ════ Motor ════ */
const ENGINES = {
  gpu: { lib: "ort/ort.jspi.min.js", mjs: "ort/ort-wasm-simd-threaded.jspi.mjs", wasm: "ort/ort-wasm-simd-threaded.jspi.wasm",
         parts: ["v6-gpu.json"], ep: "webgpu", ref: {"fino": [0.08156, 0.08292, 0.08304, 0.08229, 0.08172, 0.1065, 0.10929, 0.08395, 0.09859, 0.14518, 0.15305, 0.1007, 0.19975, 0.21456, 0.21914, 0.19998, 0.31715, 0.32069, 0.31874, 0.31091], "rapido": [0.1007, 0.10012, 0.10032, 0.10061, 0.10266, 0.12741, 0.12818, 0.10351, 0.11897, 0.17362, 0.17438, 0.11685, 0.21976, 0.24189, 0.2441, 0.21661, 0.33028, 0.33165, 0.32986, 0.3305]} },
  cpu: { lib: "ort/ort.wasm.min.js", mjs: "ort/ort-wasm-simd-threaded.mjs", wasm: "ort/ort-wasm-simd-threaded.wasm",
         parts: ["v10-cpu-1.json", "v10-cpu-2.json"], ep: "wasm", store: "cpu-fino", ref: {"fino": [0.08156, 0.08292, 0.08304, 0.08229, 0.08172, 0.1065, 0.10929, 0.08395, 0.09859, 0.14518, 0.15305, 0.1007, 0.19975, 0.21456, 0.21914, 0.19998, 0.31715, 0.32069, 0.31874, 0.31091]} },
};
/* En la calle, otro modelo: el de interior veía la acera a 2 metros como si se levantara del suelo */
ENGINES["gpu-calle"] = { ...ENGINES.gpu, parts: ["v8-calle-gpu.json"], ref: {"fino": [0.0, 0.0, 0.0, 0.0, 0.0, 0.62704, 0.64107, 0.0, 0.61533, 1.66332, 1.71386, 0.57653, 2.5487, 2.86575, 2.86837, 2.47194, 4.51567, 4.54546, 4.48735, 4.37159], "rapido": [0.0, 0.0, 0.0, 0.0, 0.0, 0.58627, 0.59553, 0.0, 0.51674, 1.49979, 1.49797, 0.52765, 2.13219, 2.49198, 2.50453, 2.15214, 3.74746, 3.79726, 3.80283, 3.73267]}, street: true };
ENGINES["cpu-calle"] = { ...ENGINES.cpu, store: "", parts: ["v8-calle-cpu-1.json", "v8-calle-cpu-2.json"], ref: {"fino": [0.0, 0.0, 0.0, 0.0, 0.0, 0.58627, 0.59553, 0.0, 0.51674, 1.49979, 1.49797, 0.52765, 2.13219, 2.49198, 2.50453, 2.15214, 3.74746, 3.79726, 3.80283, 3.73267]}, street: true };
/* La GPU lleva dos tamaños de imagen con los mismos pesos: el fino y uno un 40 % más ligero para móviles que no llegan */
const SIZE = { gpu: { fino: [196, 252], rapido: [154, 196] }, cpu: { fino: [154, 196] } };
SIZE["gpu-calle"] = SIZE.gpu; SIZE["cpu-calle"] = SIZE.cpu;
/* En interiores, siempre el fino: con el pequeño, la mitad de las imágenes de una casa salían con las distancias a más de un 30 % de las del fino */
SIZE.cpu = { fino: [196, 252] };
const MODEL_TAG = "da2s-int-3";
const here = (p) => new URL(p, self.location.href).href;
let eng = null;
const V = {};          // vista → { w, h, session, cx, input, scale, scaleAt }

function b64ToBytes(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function fetchPart(name, onBytes) {
  const r = await fetch(here(name));
  if (!r.ok) throw new Error("No se pudo descargar " + name + " (" + r.status + ")");
  const chunks = []; const rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); onBytes(value.length); }
  const j = JSON.parse(await new Blob(chunks).text());
  return { bytes: b64ToBytes(j.base64), graphs: j.grafos && Object.fromEntries(Object.entries(j.grafos).map(([k, v]) => [k, b64ToBytes(v)])) };
}
/* El modelo se guarda en el navegador para no volver a descargarlo */
async function loadModel(name, parts, total) {
  const base = "https://navia.local/" + MODEL_TAG + "/" + (eng.store || name) + "/", G = Object.keys(SIZE[name]), K = ["pesos", ...G];
  let cache = null;
  try {
    cache = await caches.open("navia-modelos");
    for (const q of await cache.keys()) if (!q.url.includes("/" + MODEL_TAG + "/")) await cache.delete(q);       // versiones anteriores
    const hit = await Promise.all(K.map((k) => cache.match(base + k)));
    if (hit.every(Boolean)) { const [w, ...g] = await Promise.all(hit.map(async (h) => new Uint8Array(await h.arrayBuffer()))); if (w.length > 1e6) { postMessage({ t: "progress", got: total, total, cached: true }); return { weights: w, ...Object.fromEntries(G.map((k, i) => [k, g[i]])) }; } }
  } catch (e) { cache = null; }
  let got = 0, graphs = null;
  const bufs = [];
  for (const p of parts) { const x = await fetchPart(p, (n) => { got += n; postMessage({ t: "progress", got, total }); }); bufs.push(x.bytes); graphs = graphs || x.graphs; }
  const out = new Uint8Array(bufs.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const b of bufs) { out.set(b, o); o += b.length; }
  const M = { weights: out, ...graphs };
  try { if (cache) { for (const k of G) await cache.put(base + k, new Response(M[k])); await cache.put(base + "pesos", new Response(M.weights)); } } catch (e) {}
  return M;
}

/* Autocomprobación: una imagen fija cuya respuesta correcta se conoce. Si la GPU del móvil calcula mal, se detecta aquí y se usa la CPU. */
function testInput(w, h) {
  const x = new Float32Array(3 * w * h), M = [0.485, 0.456, 0.406], D = [0.229, 0.224, 0.225];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const yy = (r + 0.5) / h, xx = (c + 0.5) / w;
    for (let k = 0; k < 3; k++) {
      let v;
      if (yy < 0.45) v = 0.8 - 0.4 * yy + 0.05 * k;
      else { const d = 1 / (yy - 0.4); v = 0.42 + ((Math.floor((xx - 0.5) * d * 3 + 100) + Math.floor(d * 2)) % 2 ? 0.12 : -0.12); }
      if (xx > 0.4 && xx < 0.6 && yy > 0.3 && yy < 0.72) v = 0.15 + 0.1 * k;
      x[k * w * h + r * w + c] = (v - M[k]) / D[k];
    }
  }
  return x;
}
function pool(d, w, h) {      // media de 1/profundidad en una rejilla de 4 × 5
  const out = [];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) {
    let s = 0, n = 0;
    for (let y = Math.floor((j * h) / 5); y < Math.floor(((j + 1) * h) / 5); y++) for (let x = Math.floor((i * w) / 4); x < Math.floor(((i + 1) * w) / 4); x++) { s += eng.street ? d[y * w + x] : 1 / Math.max(d[y * w + x], 1e-3); n++; }
    out.push(s / n);
  }
  return out;
}
async function infer(v, x) {
  const t = new ort.Tensor("float32", x, [1, 3, v.h, v.w]), r = await v.session.run({ [v.session.inputNames[0]]: t }), out = {};
  for (const n of v.session.outputNames) { const o = r[n]; out[n === "puerta" ? "door" : n === "paso" ? "zebra" : "z"] = o.getData ? await o.getData() : o.data; if (o.dispose) o.dispose(); }
  return out;
}

async function init(name, total) {
  eng = ENGINES[name];
  if (name.startsWith("gpu")) {
    const a = navigator.gpu && (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }));
    if (!a) throw new Error("sin WebGPU");
    if (!a.features.has("shader-f16")) throw new Error("GPU sin cálculo de 16 bits");
    if (!("Suspending" in WebAssembly)) throw new Error("navegador sin JSPI");
  }
  const M = await loadModel(name, eng.parts, total);
  postMessage({ t: "stage", text: "Preparando el modelo" });
  importScripts(here(eng.lib));
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { mjs: here(eng.mjs), wasm: here(eng.wasm) };
  const ms = {};
  for (const k of Object.keys(SIZE[name])) {
    const [w, h] = SIZE[name][k], v = (V[k] = { w, h, input: new Float32Array(3 * w * h) });
    v.session = await ort.InferenceSession.create(M[k], { executionProviders: [eng.ep], graphOptimizationLevel: "all", externalData: [{ path: "pesos.bin", data: M.weights }] });
    v.cx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
    const got = pool((await infer(v, testInput(w, h))).z, w, h);
    const top = Math.max(...eng.ref[k]), err = got.map((q, i) => (eng.street ? (2 * Math.abs(q - eng.ref[k][i])) / top : Math.abs(q / eng.ref[k][i] - 1))).sort((a, b) => a - b), med = err[err.length >> 1];
    if (!(med < 0.25)) throw new Error("la autocomprobación falló (" + (Number.isFinite(med) ? Math.round(med * 100) + " %" : "sin datos") + ")");
    const x = testInput(w, h), t0 = performance.now(); await infer(v, x); ms[k] = performance.now() - t0;
  }
  postMessage({ t: "ready", engine: name, size: SIZE[name], ms });
}

const scale = new Scale(), scaleSt = new ScaleShift();
function solid(score, W) {
  const N = score.length, H = Math.ceil(N / W), L = new Uint8Array(N), out = new Uint8Array(N);
  for (let i0 = 0; i0 < N; i0++) {
    if (!(score[i0] > 0) || L[i0]) continue; const C = [i0]; L[i0] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let h = 0; h < C.length; h++) { const i = C[h], x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && score[j] > 0 && !L[j]) { L[j] = 1; C.push(j); } } }
    if (C.length >= 6 && C.length >= 0.4 * (x1 - x0 + 1) * (y1 - y0 + 1)) for (const i of C) out[i] = 1;
  }
  return out;
}
/* Cuadros de 14 × 14 píxeles que son paso de peatones, en metros: [lateral, delante, …] */
function zebraCells(score, w, h, K, camH, down) {
  const W = w / 14, zc = down[2], fwd = norm3([-zc * down[0], -zc * down[1], 1 - zc * down[2]]), right = [down[1] * fwd[2] - down[2] * fwd[1], down[2] * fwd[0] - down[0] * fwd[2], down[0] * fwd[1] - down[1] * fwd[0]], out = [];
  /* Un paso llena cuadros vecinos; en baldosas lisas la red marca cuadros sueltos. Solo valen los grupos de 6 o más, bien rellenos */
  const good = solid(score, W);
  for (let i = 0; i < score.length; i++) { if (!good[i]) continue; const a = ((i % W) * 14 + 7 - K.cx) / K.f, b = (((i / W) | 0) * 14 + 7 - K.cy) / K.f, dh = a * down[0] + b * down[1] + down[2]; if (dh < 0.12) continue;
    /* Está pintado en el suelo: su sitio sale de la altura del móvil, sin depender de la profundidad estimada */
    const Z = camH / dh; out.push(Z * (a * right[0] + b * right[1] + right[2]), Z * (a * fwd[0] + b * fwd[1] + fwd[2])); }
  return out;
}
async function frame(m) {
  const v = V[m.view], { w, h, input } = v, t0 = performance.now();
  v.cx.drawImage(m.bmp, 0, 0, w, h); m.bmp.close();
  const px = v.cx.getImageData(0, 0, w, h).data, n = w * h;
  let lum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    lum += px[j + 1];
    input[i] = (px[j] / 255 - 0.485) / 0.229; input[n + i] = (px[j + 1] / 255 - 0.456) / 0.224; input[2 * n + i] = (px[j + 2] / 255 - 0.406) / 0.225;
  }
  const t1 = performance.now();
  const R = await infer(v, input); let inv = R.z;
  const t2 = performance.now();
  const K = { f: m.f, cx: w / 2, cy: h / 2 }; let G;
  if (eng.street) { G = scaleSt.fit(inv, w, h, K, m.camH, m.down); inv = G.inv; }
  else { for (let i = 0; i < n; i++) inv[i] = 1 / Math.max(inv[i], 1e-3); G = scale.fit(inv, w, h, K, m.camH, m.down); }
  const mw = Math.ceil(w / GEO.STEP), mh = Math.ceil(h / GEO.STEP), mask = new Uint8Array(mw * mh);
  const pts = toPoints(inv, w, h, K, m.camH, m.down, G.s, m.gain, mask, eng.street);
  const res = { t: "res", id: m.id, nar: !!m.nar, head: m.head, seen: G.seen, lum: lum / n, pts, px1: m.f / GEO.STEP, mask, mw, mh, doors: R.door ? findDoors(R.door, inv, w, h, K, m.camH, m.down, G.s, m.gain) : [] };
  if (!eng.street) { res.more = !!m.wide; res.scan = roomScan(inv, w, h, K, m.camH, m.down, G.s, m.gain); res.scale = G.s / m.f / SCALE_F; }
  if (m.grid && !m.wide) { res.grid = depthGrid(inv, w, h, K, m.camH, m.down, G.s, m.gain); res.gw = w >> 1; res.gh = h >> 1; res.f = m.f; }
  if (R.zebra) res.paso = zebraCells(R.zebra, w, h, K, m.camH, m.down);
  if (m.full) { res.full = fullPoints(inv, w, h, K, m.camH, m.down, G.s, m.gain); res.fw = mw; res.fh = mh; }
  /* Para el registro del paseo: el mapa de profundidad en pequeño y lo que se estimó del suelo */
  if (m.prof) { const W = 56, H = 72, d = new Uint16Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = Math.max(0, Math.min(65535, Math.round(inv[Math.floor(((y + 0.5) * h) / H) * w + Math.floor(((x + 0.5) * w) / W)] * 1000))); res.prof = { w: W, h: H, d }; res.suelo = Object.fromEntries(Object.entries(G).filter(([, x]) => typeof x === "number" || typeof x === "boolean")); }
  res.ms = { pre: t1 - t0, red: t2 - t1, geo: performance.now() - t2 };
  postMessage(res, [mask.buffer, pts.buffer]);
  if (m.wide) await wideView(m, v, roomPoints(inv, w, h, K, m.down, m.head, [0, 0], G.s), G.seen);
}
/* La misma captura a 0,7x: enseña los lados. Se encaja sobre la de 1x que se acaba de medir; si no cuadran, no se usa. */
async function wideView(m, v, ref, seen) {
  const { w, h, input } = v, t0 = performance.now(); v.cx.drawImage(m.wide, 0, 0, w, h); m.wide.close(); const px = v.cx.getImageData(0, 0, w, h).data, n = w * h;
  for (let i = 0, j = 0; i < n; i++, j += 4) { input[i] = (px[j] / 255 - 0.485) / 0.229; input[n + i] = (px[j + 1] / 255 - 0.456) / 0.224; input[2 * n + i] = (px[j + 2] / 255 - 0.406) / 0.225; }
  const R = await infer(v, input), inv = R.z, K = { f: m.wf, cx: w / 2, cy: h / 2 }; for (let i = 0; i < n; i++) inv[i] = 1 / Math.max(inv[i], 1e-3);
  const A = alignWide(inv, w, h, K, m.down, m.head, [0, 0], ref), res = { t: "wide", id: m.id, head: m.head, seen, err: A ? A.err : 1 };
  if (A) { res.scan = roomScan(A.inv, w, h, K, m.camH, m.down, 1, m.gain); res.scan.hf = Math.atan(w / 2 / m.wf); if (m.grid) { res.grid = depthGrid(A.inv, w, h, K, m.camH, m.down, 1, m.gain); res.gw = w >> 1; res.gh = h >> 1; res.f = m.wf; } }
  res.ms = performance.now() - t0; postMessage(res);
}
self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.t === "init") await init(m.engine, m.total);
    else if (m.t === "frame") await frame(m);
    else if (m.t === "reset") { scale.reset(); scaleSt.reset(); }
  } catch (err) { postMessage({ t: m.t === "init" ? "fail" : "err", id: m.id, text: String((err && err.message) || err).slice(0, 220) }); }
};
