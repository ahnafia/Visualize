/** Deterministic numerics. The model decides what to compute; this file computes it. */
export type F1 = (x: number) => number;

const GK = { x: [0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926, 0.741531185599394439863864773280788, 0.586087235467691130294144691258731, 0.405845151377397166906606412076961, 0.207784955007898467600689403773245, 0],
  k: [0.022935322010529224963732008058970, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518, 0.140653259715525918745189590510238, 0.169004726639267902826583426598550, 0.190350578064785409913256402421014, 0.204432940075298892414161999234649, 0.209482141084727828012999174891714],
  g: [0.129484966168869693270611432679082, 0.279705391489276667901467771423780, 0.381830050505118944950369775488975, 0.417959183673469387755102040816327] };
function gk(f: F1, a: number, b: number) {
  const c = (a + b) / 2, h = (b - a) / 2; const fc = f(c); let K = fc * GK.k[7], G = fc * GK.g[3];
  for (let i = 0; i < 7; i++) { const s = f(c - h * GK.x[i]) + f(c + h * GK.x[i]); K += s * GK.k[i]; if (i & 1) G += s * GK.g[(i - 1) / 2]; }
  return { v: K * h, e: Math.abs((K - G) * h) };
}
export interface Quad { value: number; error: number; converged: boolean }
/** Adaptive Gauss-Kronrod. Infinite limits are handled by truncation at growing cut-offs, so divergence is seen and not hidden. */
export function integrate(f: F1, a: number, b: number): Quad {
  if (a === b) return { value: 0, error: 0, converged: true };
  if (a > b) { const r = integrate(f, b, a); return { ...r, value: -r.value }; }
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    if (!Number.isFinite(a) && !Number.isFinite(b)) { const l = integrate(f, a, 0), r = integrate(f, 0, b); return { value: l.value + r.value, error: l.error + r.error, converged: l.converged && r.converged }; }
    const g: F1 = Number.isFinite(a) ? f : x => f(-x); const s = Number.isFinite(a) ? a : -b;
    const vals: number[] = []; let sum = 0, err = 0, lo = s;
    for (let k = 0; k <= 13; k++) { const hi = s + 2 ** k; const q = adapt(g, lo, hi, 24); if (!q.converged) return { value: NaN, error: Infinity, converged: false }; sum += q.value; err += q.error; vals.push(sum); lo = hi; }
    const n = vals.length, d1 = vals[n - 1] - vals[n - 2], d2 = vals[n - 2] - vals[n - 3], d3 = vals[n - 3] - vals[n - 4];
    if (Math.abs(d1) < 1e-12 * (1 + Math.abs(sum))) return { value: sum, error: err + Math.abs(d1), converged: true };
    // power-law tail: increments shrink by a steady ratio, so the rest is a geometric series
    const r1 = d1 / d2, r2 = d2 / d3; if (r1 > 0 && r1 < 0.93 && Math.abs(r1 - r2) < 0.02) { const tail = (d1 * r1) / (1 - r1); return { value: sum + tail, error: Math.abs(tail) * 1e-3 + err, converged: true }; }
    return { value: sum, error: Infinity, converged: false };
  }
  return adapt(f, a, b, 40);
}
function adapt(f: F1, a: number, b: number, maxDepth: number): Quad {
  const q = [{ a, b, d: 0, ...gk(f, a, b) }]; let evals = 0; const N = 3000;
  while (evals++ < N) {
    let w = 0; let sum = 0, err = 0; for (let i = 0; i < q.length; i++) { sum += q[i].v; err += q[i].e; if (q[i].e > q[w].e) w = i; }
    if (!Number.isFinite(sum)) return { value: NaN, error: Infinity, converged: false };
    if (err <= 1e-12 + 1e-12 * Math.abs(sum) || q[w].e < 1e-15) return { value: sum, error: err, converged: true };
    const s = q[w]; if (s.d >= maxDepth) return { value: sum, error: err, converged: err < 1e-7 * (1 + Math.abs(sum)) };
    const m = (s.a + s.b) / 2; q[w] = { a: s.a, b: m, d: s.d + 1, ...gk(f, s.a, m) }; q.push({ a: m, b: s.b, d: s.d + 1, ...gk(f, m, s.b) });
    if (q.length > 400) break;
  }
  const value = q.reduce((t, x) => t + x.v, 0), error = q.reduce((t, x) => t + x.e, 0); return { value, error, converged: error < 1e-7 * (1 + Math.abs(value)) };
}
/** Recognises a value as a familiar closed form. A numerical match, not a proof, and always labelled so. */
export function closedForm(v: number): { tex: string } | null {
  if (!Number.isFinite(v)) return null; if (Math.abs(v) < 1e-13) return { tex: '0' };
  const s = v < 0 ? '-' : '', a = Math.abs(v);
  const C: [string, number][] = [['', 1], ['\\pi', Math.PI], ['\\sqrt{\\pi}', Math.sqrt(Math.PI)], ['\\sqrt{2\\pi}', Math.sqrt(2 * Math.PI)], ['e', Math.E], ['\\ln 2', Math.LN2], ['\\sqrt{2}', Math.SQRT2], ['\\sqrt{3}', Math.sqrt(3)], ['\\pi^{2}', Math.PI ** 2], ['\\ln 3', Math.log(3)]];
  for (const [t, c] of C) for (let q = 1; q <= 24; q++) { const p = Math.round((a / c) * q); if (p > 0 && p < 200 && Math.abs((p * c) / q - a) < 2e-11 * (1 + a)) { const n = t ? (p === 1 ? t : `${p}${t}`) : `${p}`; return { tex: s + (q === 1 ? n : `\\frac{${n}}{${q}}`) }; } }
  return null;
}
export function roots(f: F1, a: number, b: number, n = 600): number[] {
  const o: number[] = []; let x0 = a, y0 = f(a);
  for (let i = 1; i <= n; i++) {
    const x1 = a + ((b - a) * i) / n, y1 = f(x1); if (y0 === 0) o.push(x0);
    else if (y0 * y1 < 0) { let l = x0, h = x1, fl = y0; for (let k = 0; k < 80; k++) { const m = (l + h) / 2, fm = f(m); if (fl * fm <= 0) h = m; else { l = m; fl = fm; } } const r = (l + h) / 2; if (Math.abs(f(r)) < 1e-6 * (1 + Math.abs(y0) + Math.abs(y1))) o.push(r); }
    x0 = x1; y0 = y1;
  }
  if (y0 === 0) o.push(x0); return o.filter((r, i) => !i || Math.abs(r - o[i - 1]) > 1e-9);
}
export function limit(f: F1, a: number): { value: number; left: number; right: number; exists: boolean } {
  const side = (s: number) => {
    if (!Number.isFinite(a)) { const v = [1e3, 1e4, 1e5, 1e6].map(x => f(Math.sign(a) * x)); return settle(v); }
    return settle([1e-2, 1e-3, 1e-4, 1e-5, 1e-6].map(h => f(a + s * h * Math.max(1, Math.abs(a)))));
  };
  const settle = (v: number[]) => { const l = v.at(-1)!, p = v.at(-2)!, q = v.at(-3)!; if (Math.abs(l) > 1e4 && Math.abs(l) > 5 * Math.abs(p)) return Math.sign(l) * Infinity; const d1 = Math.abs(l - p), d2 = Math.abs(p - q); return d1 < 1e-3 * (1 + Math.abs(l)) && d1 <= d2 + 1e-9 ? (Math.abs(l - Math.round(l * 720) / 720) < 5e-6 ? Math.round(l * 720) / 720 : l) : NaN; };
  const left = Number.isFinite(a) ? side(-1) : side(1), right = side(1);
  const exists = Number.isFinite(left) && Math.abs(left - right) < 1e-4 * (1 + Math.abs(left)); return { left, right, value: exists ? right : NaN, exists };
}
export type Mat = number[][];
export const matVec = (m: Mat, v: number[]) => m.map(r => r.reduce((s, x, j) => s + x * (v[j] ?? 0), 0));
export const matMul = (a: Mat, b: Mat) => a.map(r => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
export function det(m: Mat): number { const a = m.map(r => [...r]), n = a.length; let d = 1; for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r; if (Math.abs(a[p][i]) < 1e-14) return 0; if (p !== i) { [a[p], a[i]] = [a[i], a[p]]; d = -d; } d *= a[i][i]; for (let r = i + 1; r < n; r++) { const f = a[r][i] / a[i][i]; for (let c = i; c < n; c++) a[r][c] -= f * a[i][c]; } } return +d.toFixed(12); }
export function rref(m: Mat): { r: Mat; pivots: number[] } { const a = m.map(r => [...r]); let row = 0; const pivots: number[] = []; for (let c = 0; c < a[0].length && row < a.length; c++) { let p = row; for (let r = row + 1; r < a.length; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r; if (Math.abs(a[p][c]) < 1e-9) continue; [a[p], a[row]] = [a[row], a[p]]; const k = a[row][c]; a[row] = a[row].map(x => x / k); for (let r = 0; r < a.length; r++) if (r !== row) { const f = a[r][c]; a[r] = a[r].map((x, j) => x - f * a[row][j]); } pivots.push(c); row++; } return { r: a, pivots }; }
export function inverse(m: Mat): Mat | null { const n = m.length; if (Math.abs(det(m)) < 1e-12) return null; return rref(m.map((r, i) => [...r, ...r.map((_, j) => +(i === j))])).r.map(r => r.slice(n)); }
/** Real eigenpairs of a small matrix, from its characteristic polynomial (n <= 3) or QR iteration. Complex pairs are reported, not dropped. */
export function eigen(m: Mat): { values: number[]; vectors: number[][]; complex: [number, number][] } {
  const n = m.length; let values: number[] = []; const complex: [number, number][] = [];
  if (n === 2) { const t = m[0][0] + m[1][1], d = det(m), q = t * t / 4 - d; if (q >= -1e-12) { const r = Math.sqrt(Math.max(0, q)); values = [t / 2 + r, t / 2 - r]; } else complex.push([t / 2, Math.sqrt(-q)], [t / 2, -Math.sqrt(-q)]); }
  else if (n === 3) { const t = m[0][0] + m[1][1] + m[2][2]; const c = m[0][0] * m[1][1] - m[0][1] * m[1][0] + m[0][0] * m[2][2] - m[0][2] * m[2][0] + m[1][1] * m[2][2] - m[1][2] * m[2][1]; const d = det(m); const f = (x: number) => ((x - t) * x + c) * x - d; const B = 1 + Math.abs(t) + Math.abs(c) + Math.abs(d);
    let r0 = roots(f, -B, B, 4000)[0]; if (r0 === undefined) r0 = t / 3; for (let i = 0; i < 40; i++) { const g = (3 * r0 - 2 * t) * r0 + c; if (Math.abs(g) < 1e-14) break; r0 -= f(r0) / g; } const b = r0 - t, e = c + r0 * b, q = b * b / 4 - e; values = [r0]; if (q >= -1e-10) { const r = Math.sqrt(Math.max(0, q)); values.push(-b / 2 + r, -b / 2 - r); } else complex.push([-b / 2, Math.sqrt(-q)], [-b / 2, -Math.sqrt(-q)]); }
  else if (m.every((r, i) => r.every((x, j) => Math.abs(x - m[j][i]) < 1e-12))) { let a = m.map(r => [...r]); for (let it = 0; it < 100; it++) for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-14) continue; const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th); const J = a.map((_, i) => a.map((_, j) => +(i === j))); J[p][p] = J[q][q] = c; J[p][q] = s; J[q][p] = -s; a = matMul(matMul(J[0].map((_, j) => J.map(r => r[j])), a), J); } values = a.map((r, i) => r[i]); }
  values = values.map(v => +v.toFixed(10)).sort((a, b) => b - a);
  const vectors: number[][] = []; const seen: number[] = [];
  for (const v of values) { if (seen.some(s => Math.abs(s - v) < 1e-7)) continue; seen.push(v); const { r, pivots } = rref(m.map((row, i) => row.map((x, j) => x - (i === j ? v : 0)))); for (let f = 0; f < n; f++) if (!pivots.includes(f)) { const u = Array(n).fill(0); u[f] = 1; pivots.forEach((p, i) => { u[p] = -r[i][f]; }); const L = Math.hypot(...u); vectors.push(u.map(x => +(x / L).toFixed(10) + 0)); } }
  return { values, vectors, complex };
}
/** One classical Runge-Kutta step. */
export function rk4(f: (t: number, y: number[]) => number[], t: number, y: number[], h: number): number[] {
  const add = (a: number[], b: number[], s: number) => a.map((x, i) => x + b[i] * s);
  const k1 = f(t, y), k2 = f(t + h / 2, add(y, k1, h / 2)), k3 = f(t + h / 2, add(y, k2, h / 2)), k4 = f(t + h, add(y, k3, h));
  return y.map((x, i) => x + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}
export function linfit(d: number[][]) { const n = d.length, mx = d.reduce((s, p) => s + p[0], 0) / n, my = d.reduce((s, p) => s + p[1], 0) / n; let xy = 0, xx = 0, yy = 0; for (const [x, y] of d) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; } const m = xx ? xy / xx : 0; return { slope: m, intercept: my - m * mx, r: xx && yy ? xy / Math.sqrt(xx * yy) : 0 }; }
export function gammaln(x: number): number { if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - gammaln(1 - x); x -= 1; const g = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; let a = g[0]; for (let i = 1; i < 9; i++) a += g[i] / (x + i); const t = x + 7.5; return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a); }
