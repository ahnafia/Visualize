/** Expressions: parsed by mathjs, checked against a whitelist, never `eval`ed as code. */
import { create, all, type MathNode } from 'mathjs';
const math = create(all, { matrix: 'Array' as any });
const FN = new Set(('abs acos acosh asin asinh atan atan2 atanh cbrt ceil cos cosh cross csc cot det diag dot erf exp expm1 factorial floor gamma hypot identity inv ' +
  'log log10 log1p log2 max mean median min mod multiply norm permutations combinations pow prod round sec sign sin sinh size sqrt square std sum tan tanh trace transpose variance ones zeros add subtract range').split(' '));
const NODES = new Set(['ConstantNode', 'SymbolNode', 'OperatorNode', 'ParenthesisNode', 'FunctionNode', 'ArrayNode', 'AccessorNode', 'IndexNode', 'RelationalNode', 'ConditionalNode']);
/** tau and phi are names of quantities (a delay, a phase) in nearly every lecture, not the numbers a maths library takes them for. */
export const CONST = new Set(['pi', 'e', 'Infinity', 'i', 'true', 'false']);

export interface Expr { src: string; vars: string[]; eval(scope: Record<string, any>): any; node: MathNode }
const cache = new Map<string, Expr>();

export function parse(src: string): Expr {
  const hit = cache.get(src); if (hit) return hit;
  const node = math.parse(src.replace(/π/g, 'pi').replace(/\bln\b/g, 'log').replace(/−/g, '-').replace(/·|×/g, '*'));
  const vars = new Set<string>();
  node.traverse((n: any, path: string, parent: any) => {
    if (!NODES.has(n.type)) throw new Error(`"${src}": ${n.type.replace('Node', '').toLowerCase()} is not allowed here`);
    if (n.type === 'FunctionNode' && !(n.fn?.type === 'SymbolNode' && FN.has(n.fn.name))) throw new Error(`"${src}": unknown function ${n.fn?.name ?? '?'}`);
    if (n.type === 'ConstantNode' && typeof n.value === 'string' && parent?.type !== 'IndexNode') throw new Error(`"${src}": text is not allowed in an expression`);
    if (n.type === 'SymbolNode' && !(parent?.type === 'FunctionNode' && path === 'fn') && !CONST.has(n.name)) vars.add(n.name);
  });
  const c = node.compile();
  const e: Expr = { src, vars: [...vars], node, eval: scope => c.evaluate(scope) };
  if (cache.size > 4000) cache.clear();
  cache.set(src, e); return e;
}
/** Numeric function of named variables. Undefined and complex results come back as NaN. */
export function fn(src: string, args: string[], scope: Record<string, any> = {}): (...v: number[]) => number {
  const e = parse(src);
  const miss = e.vars.filter(v => !args.includes(v) && !Object.hasOwn(scope, v));
  if (miss.length) throw new Error(`"${src}" uses undefined ${miss.join(', ')}`);
  const sc: Record<string, any> = { ...scope };
  return (...v) => { for (let i = 0; i < args.length; i++) sc[args[i]] = v[i]; const r = e.eval(sc); return typeof r === 'number' ? r : typeof r === 'boolean' ? +r : NaN; };
}
/** Symbolic derivative, checked numerically before it is returned. */
export function derivative(src: string, v: string, scope: Record<string, any> = {}): string {
  const d = math.derivative(parse(src).node, v).toString({ implicit: 'show' });
  const f = fn(src, [v], scope), g = fn(d, [v], scope); let seen = 0;
  for (const x of [0.37, 1.21, -0.83, 2.6]) { const a = f(x + 1e-5), b = f(x - 1e-5), y = g(x); if (![a, b, y].every(Number.isFinite)) continue; seen++; const n = (a - b) / 2e-5; if (Math.abs(n - y) > 1e-3 * (1 + Math.abs(y))) throw new Error(`derivative of ${src} failed its numeric check`); }
  if (!seen) throw new Error(`derivative of ${src} could not be checked`);
  return d;
}
export const simplify = (src: string) => math.simplify(parse(src).node).toString();
/** Two expressions agree if they agree at many sample points. Returns null when it cannot tell. */
export function agree(a: string, b: string): boolean | null {
  const A = parse(a), B = parse(b), vars = [...new Set([...A.vars, ...B.vars])]; let ok = 0; let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 4 - 1.7;
  for (let i = 0; i < 24; i++) {
    const sc: any = {}; for (const v of vars) sc[v] = r();
    let x: any, y: any; try { x = A.eval({ ...sc }); y = B.eval({ ...sc }); } catch { return null; }
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x - y) > 1e-7 * (1 + Math.abs(x) + Math.abs(y))) return false; ok++;
  }
  return ok >= 4 ? true : null;
}

const GREEK = new Set('alpha beta gamma delta epsilon theta lambda mu nu pi rho sigma tau phi omega eta kappa Delta Sigma Omega Theta Phi'.split(' '));
export function symTex(n: string): string {
  const [h, ...r] = n.split('_'); const m = /^([A-Za-z])(\d+)$/.exec(h);
  const base = m ? `${m[1]}_{${m[2]}}` : h === 'Infinity' ? '\\infty' : GREEK.has(h) ? `\\${h}` : h.length > 1 ? `\\mathrm{${h}}` : h;
  return r.length ? `${base}_{${r.map(x => (GREEK.has(x) ? `\\${x}` : x.length > 1 ? `\\mathrm{${x}}` : x)).join(',')}}` : base;
}
/** AST to TeX that reads the way a person would write it. */
export function toTex(src: string): string { return tex(parse(src).node as any); }
function tex(n: any, up = 0): string {
  const wrap = (t: string, p: number) => (p < up ? `\\left(${t}\\right)` : t);
  switch (n.type) {
    case 'ConstantNode': return typeof n.value === 'number' ? num(n.value) : String(n.value);
    case 'SymbolNode': return symTex(n.name);
    case 'ParenthesisNode': return tex(n.content, up);
    case 'ArrayNode': return n.items.every((x: any) => x.type === 'ArrayNode') ? `\\begin{bmatrix}${n.items.map((r: any) => r.items.map((c: any) => tex(c)).join('&')).join('\\\\')}\\end{bmatrix}` : `\\begin{bmatrix}${n.items.map((x: any) => tex(x)).join('\\\\')}\\end{bmatrix}`;
    case 'OperatorNode': {
      const a = n.args;
      if (n.fn === 'unaryMinus') return wrap(`-${tex(a[0], 2.5)}`, 1);
      if (n.op === '^') return a[0].type === 'FunctionNode' && /^(sin|cos|tan|log)$/.test(a[0].fn.name) ? `\\${a[0].fn.name}^{${tex(a[1])}}\\left(${tex(a[0].args[0])}\\right)` : wrap(`${tex(a[0], 4.5)}^{${tex(a[1])}}`, 4);
      if (n.op === '/' && a.every((x: any) => x.type === 'FunctionNode' && x.fn.name === 'log' && x.args.length === 1) && /^(?:10|2)$/.test(a[1].args[0].toString())) return `\\log_{${a[1].args[0]}}\\left(${tex(a[0].args[0])}\\right)`; if (n.op === '/') return `\\frac{${tex(a[0])}}{${tex(a[1])}}`;
      if (n.op === '*') { const l = tex(a[0], 2), r = tex(a[1], 2); return wrap(/[\d}]$/.test(l) && /^[\d-]/.test(r) || /^-/.test(r) ? `${l}\\cdot ${r}` : `${l}\\,${r}`.replace(/^(\d+(?:\.\d+)?)\\,/, '$1'), 2); }
      if (n.op === '+') { const r = tex(a[1], 1); return wrap(r.startsWith('-') ? `${tex(a[0], 1)}${r}` : `${tex(a[0], 1)}+${r}`, 1); }
      if (n.op === '-') return wrap(`${tex(a[0], 1)}-${tex(a[1], 1.5)}`, 1);
      if (n.op === '!') return `${tex(a[0], 4.5)}!`;
      return a.map((x: any) => tex(x)).join(({ '==': '=', '<=': '\\le ', '>=': '\\ge ', '!=': '\\ne ' } as any)[n.op] ?? n.op);
    }
    case 'FunctionNode': {
      const f = n.fn.name, a = n.args.map((x: any) => tex(x));
      if (f === 'sqrt') return `\\sqrt{${a[0]}}`; if (f === 'abs') return `\\left|${a[0]}\\right|`;
      if (f === 'exp') return `e^{${a[0]}}`; if (f === 'log10' || f === 'log2' || f === 'log' && a.length > 1) return `\\log_{${f === 'log' ? a[1] : f.slice(3)}}\\left(${a[0]}\\right)`; if (f === 'log') return `\\ln\\left(${a[0]}\\right)`;
      if (/^(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|det|max|min)$/.test(f)) return n.args[0].type === 'SymbolNode' || n.args[0].type === 'ConstantNode' ? `\\${f} ${a.join(',')}` : `\\${f}\\left(${a.join(',')}\\right)`;
      return `\\operatorname{${f}}\\left(${a.join(',')}\\right)`;
    }
    default: return n.toTex();
  }
}
export function num(v: number, d = 4): string {
  if (!Number.isFinite(v)) return v > 0 ? '\\infty' : v < 0 ? '-\\infty' : '?';
  if (v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3)) { const [m, e] = v.toExponential(2).split('e'); return `${+m}\\times 10^{${+e}}`; }
  return String(+v.toFixed(d));
}
/** A number with its unit, as people write it: "12 kg", "50%", and money with its sign in front, "$1.20 per loaf". */
export function amount(v: number, unit?: string, d = 2): string {
  if (!unit) return fmt(v, d); /* "thousand £" is written £200 thousand */ unit = unit.trim().replace(/^(thousand|million|billion|k|m|bn)\s*([$£€¥₹])$/i, '$2 $1'); const m = unit.trim().match(/^([$£€¥₹])\s*(?=$|[^\w])(.*)$/); if (!m) return `${fmt(v, d)}${unit.trim() === '%' ? '' : ' '}${unit}`;
  const a = Math.abs(v); const n = a >= 1e9 ? fmt(a) : Math.abs(a - Math.round(a)) < 1e-9 ? String(Math.round(a)) : a < 0.01 ? String(+a.toPrecision(2)) : a.toFixed(2); const rest = m[2].trim(); return `${v < 0 ? '−' : ''}${m[1]}${n}${rest ? (/^[/)]/.test(rest) ? '' : ' ') + rest : ''}`;
}
/** A number inside a sentence or a box: large ones are grouped, as people write them. */
export const shown = (v: number): string => (Math.abs(v) >= 1e4 && Math.abs(v) < 1e12 ? (v < 0 ? '−' : '') + (+Math.abs(v).toFixed(2)).toLocaleString('en-US') : fmt(v));
/** Short plain-text number for labels. */
export function fmt(v: number, d = 2): string {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? '–' : v > 0 ? '∞' : '-∞';
  const a = Math.abs(v); if (a !== 0 && (a >= 1e6 || a < 10 ** -d / 2)) return v.toExponential(1).replace('e+', 'e');
  return String(+v.toFixed(d)).replace('-', '−');
}
export { math };
