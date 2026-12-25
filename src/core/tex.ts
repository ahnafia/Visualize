/** TeX to positioned glyph outlines, so equations are ordinary geometry: crisp at any zoom, colourable, and morphable symbol by symbol. */
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/html/HtmlConfiguration.js';
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js';

export interface Glyph { id: string; d?: string; rect?: [number, number]; x: number; y: number; sx: number; sy: number; part?: string; color?: string }
export interface TexBox { w: number; up: number; down: number; glyphs: Glyph[]; error?: string }

const adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor);
const doc = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams', 'html', 'color'], formatError: (_: any, e: Error) => { throw e; } }),
  OutputJax: new SVG({ fontCache: 'none' }),
});
const cache = new Map<string, TexBox>();

/** Colour commands do not work inside \\text: close the text around them. */
export const outOfText = (s: string): string => { let o = ''; for (let i = 0; ;) { const j = s.indexOf('\\text{', i); if (j < 0) return o + s.slice(i); let k = j + 5, d = 0; do { if (s[k] === '\\') k++; else if (s[k] === '{') d++; else if (s[k] === '}') d--; k++; } while (d && k < s.length); o += s.slice(i, j); const t = s.slice(j, k); o += t.includes('\\textcolor') ? t.replace(/\\textcolor\{([\w#]+)\}\{([^{}]*)\}/g, '}\\textcolor{$1}{\\text{$2}}\\text{').replace(/\\text\{\}/g, '') : t; i = k; } };
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻', LOWERED = '₀₁₂₃₄₅₆₇₈₉₊₋', PLAIN = '0123456789+-'; const ACCENT: Record<string, string> = { '\u0300': 'grave', '\u0301': 'acute', '\u0302': 'hat', '\u0303': 'tilde', '\u0308': 'ddot', '\u030a': 'mathring', '\u030c': 'check', '\u0304': 'bar' };
const GREEKS: Record<string, string> = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ζ: 'zeta', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'varphi', χ: 'chi', ψ: 'psi', ω: 'omega' };
/** The formula font has no raised digits, Greek or accents of its own and would leave them out without a word: "0.1 s⁻¹" would read "0.1 s". Written in TeX, they show. */
export const drawable = (s0: string): string => {
  /* money, percentages and numbers of things: signs that mean something to TeX, but not to a reader. A pair of $ around a formula inside words stays. */ const s = s0.replace(/\$([A-Za-z]|[^$]*[\\^_=<>][^$]*)\$/g, '\u0001$1\u0002').replace(/(?<!\\)[$%#]/g, m => '\\' + m).replace(/[\u0001\u0002]/g, '$').replace(/\\text\{([^{}$]*)\}/g, (all, t: string) => (/\\[%#$]/.test(t) ? `\\text{${t.replace(/\\([%#$])/g, '}\\$1\\text{')}}`.replace(/\\text\{\}/g, '') : all));
  const one = (t: string, text: boolean) => { const math = (m: string) => (text ? `}${m}\\text{` : m); return t.replace(/\u00b5/g, 'μ').replace(new RegExp(`[${RAISED}]+`, 'g'), m => math(`{}^{${[...m].map(c => PLAIN[RAISED.indexOf(c)]).join('')}}`)).replace(new RegExp(`[${LOWERED}]+`, 'g'), m => math(`{}_{${[...m].map(c => PLAIN[LOWERED.indexOf(c)]).join('')}}`)).replace(/[ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ]+/g, m => math(`{}_{${[...m].map(c => 'aeoxhklmnpstijruv'['ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ'.indexOf(c)]).join('')}}`)).replace(/[ⁿⁱ]/g, m => math(`{}^{${m === 'ⁿ' ? 'n' : 'i'}}`)).replace(/½/g, () => math('\\tfrac{1}{2}')).replace(/[α-ω]/g, c => (text && GREEKS[c] ? math(`\\${GREEKS[c]}{}`) : c)).replace(/[\u00c0-\u017f]/g, c => { const [b, a] = [...c.normalize('NFD')]; return a ? (ACCENT[a] ? math(`\\${ACCENT[a]}{\\mathrm{${b}}}`) : b) : c; }); };
  if (!/[^\x00-\x7f]/.test(s)) return s;  let o = ''; for (let i = 0; ;) { const j = s.indexOf('\\text{', i); if (j < 0) return o + one(s.slice(i), false); let k = j + 5, d = 0; do { if (s[k] === '\\') k++; else if (s[k] === '{') d++; else if (s[k] === '}') d--; k++; } while (d && k < s.length); o += one(s.slice(i, j), false) + one(s.slice(j, k), true).replace(/\\text\{\}/g, ''); i = k; }
};
/** All units are em. y grows downward and the baseline is 0. Never throws: bad TeX comes back with `error` set. */
export function typeset(src: string): TexBox {
  const hit = cache.get(src); if (hit) return hit;
  let r: TexBox;
  try {
    const svg = adaptor.firstChild(doc.convert(drawable(outOfText(src)), { display: true, em: 16, ex: 8, containerWidth: 1e6 }) as any) as any;
    const vb = String(adaptor.getAttribute(svg, 'viewBox')).split(/\s+/).map(Number);
    const glyphs: Glyph[] = []; const seen: Record<string, number> = {};
    const walk = (n: any, x: number, y: number, sx: number, sy: number, part?: string, color?: string) => {
      if (!n || n.kind === '#text' || n.kind === '#comment') return;
      const at = (k: string) => adaptor.getAttribute(n, k) as string | undefined;
      for (const m of String(at('transform') ?? '').matchAll(/(translate|scale)\(([^)]*)\)/g)) {
        const [a, b] = m[2].split(/[ ,]+/).map(Number);
        if (m[1] === 'translate') { x += a * sx; y += (b || 0) * sy; } else { sx *= a; sy *= b ?? a; }
      }
      const cls = at('class'); if (cls) part = cls.trim();
      const fill = at('fill'); if (fill && fill !== 'currentColor' && fill !== 'none') color = fill;
      const push = (g: Partial<Glyph>, name: string) => { const i = (seen[name] = (seen[name] ?? 0) + 1); glyphs.push({ id: `${name}#${i}`, x: x / 1000, y: y / 1000, sx: sx / 1000, sy: sy / 1000, part, color, ...g } as Glyph); };
      if (n.kind === 'path') { const d = at('d'); if (d) push({ d }, at('data-c') ?? 'p'); }
      else if (n.kind === 'rect') { const [rx, ry, w, h] = ['x', 'y', 'width', 'height'].map(k => Number(at(k) ?? 0)); /* a frame is an outline, not a block over what it frames */ if (w && h && !at('data-hitbox') && (at('data-frame') || at('fill') === 'none')) { const k = 45; const X0 = x + rx * sx, Y0 = y + ry * sy, sx0 = sx, sy0 = sy; for (const [a, b, c, d] of [[0, 0, w, k], [0, h - k, w, k], [0, 0, k, h], [w - k, 0, k, h]]) { x = X0 + a * sx0; y = Y0 + b * sy0; push({ rect: [c, d] }, 'bar'); } } else if (w && h && !at('data-hitbox')) { x += rx * sx; y += ry * sy; push({ rect: [w, h] }, 'bar'); } }
      else if (n.kind === 'svg' && n !== svg) {
        const v = String(at('viewBox') ?? '').split(/\s+/).map(Number), W = Number(at('width')), H = Number(at('height'));
        x += Number(at('x') ?? 0) * sx; y += Number(at('y') ?? 0) * sy;
        if (v.length === 4 && W && H) { const kx = W / v[2], ky = H / v[3]; x -= v[0] * kx * sx; y -= v[1] * ky * sy; sx *= kx; sy *= ky; }
        for (const c of adaptor.childNodes(n)) walk(c, x, y, sx, sy, part, color);
      } else for (const c of adaptor.childNodes(n)) walk(c, x, y, sx, sy, part, color);
    };
    for (const c of adaptor.childNodes(svg)) walk(c, 0, 0, 1, 1);
    r = { w: vb[2] / 1000, up: -vb[1] / 1000, down: (vb[3] + vb[1]) / 1000, glyphs };
  } catch (e: any) { r = { w: Math.max(1, src.length * 0.5), up: 0.7, down: 0.2, glyphs: [], error: String(e?.message ?? e) }; }
  if (cache.size > 3000) cache.clear();
  cache.set(src, r); return r;
}
export const texText = (t: string) => `\\text{${t.replace(/[\\{}$%#&_^~]/g, ' ')}}`;
