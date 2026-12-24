/** A small schema language. One definition drives validation, defaults, the model's documentation and voice control. */
export interface Meta { doc?: string; def?: any; say?: string[]; req?: boolean; unit?: string }
export type Field = Meta & (
  | { k: 'num'; min?: number; max?: number; int?: boolean }
  | { k: 'str'; max?: number }
  | { k: 'bool' }
  | { k: 'enum'; of: readonly string[] }
  | { k: 'arr'; of: Field; min?: number; max?: number }
  | { k: 'obj'; fields: Record<string, Field> }
  | { k: 'map'; of: Field }
  | { k: 'ref'; types?: string[] }
  | { k: 'expr'; vars?: string }
  | { k: 'any' });
export type Schema = Record<string, Field>;
export const s = {
  num: (m: Meta & { min?: number; max?: number; int?: boolean } = {}): Field => ({ k: 'num', ...m }),
  str: (m: Meta & { max?: number } = {}): Field => ({ k: 'str', ...m }),
  bool: (m: Meta = {}): Field => ({ k: 'bool', ...m }),
  one: (of: readonly string[], m: Meta = {}): Field => ({ k: 'enum', of, ...m }),
  arr: (of: Field, m: Meta & { min?: number; max?: number } = {}): Field => ({ k: 'arr', of, ...m }),
  obj: (fields: Record<string, Field>, m: Meta = {}): Field => ({ k: 'obj', fields, ...m }),
  map: (of: Field, m: Meta = {}): Field => ({ k: 'map', of, ...m }),
  ref: (types?: string[], m: Meta = {}): Field => ({ k: 'ref', types, ...m }),
  expr: (m: Meta & { vars?: string } = {}): Field => ({ k: 'expr', ...m }),
  any: (m: Meta = {}): Field => ({ k: 'any', ...m }),
};

/** A string beginning with "=" is a live formula and is accepted where any value is. */
export const isFormula = (v: unknown): v is string => typeof v === 'string' && v.length > 1 && v[0] === '=' && v[1] !== '=';

export function check(f: Field, v: any, path: string, errs: string[]): any {
  if (isFormula(v)) return v;
  const bad = (want: string) => { errs.push(`${path}: expected ${want}, got ${JSON.stringify(v)?.slice(0, 60)}`); return undefined; };
  switch (f.k) {
    case 'num': {
      const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
      if (typeof n !== 'number' || !Number.isFinite(n)) return bad('a finite number');
      if (f.int && !Number.isInteger(n)) return bad('an integer');
      if (f.min !== undefined && n < f.min) return bad(`a number >= ${f.min}`);
      if (f.max !== undefined && n > f.max) return bad(`a number <= ${f.max}`);
      return n;
    }
    case 'str': if (typeof v === 'number') v = String(v); if (typeof v !== 'string') return bad('text'); return v.slice(0, f.max ?? 2000);
    case 'expr': if (typeof v === 'number') v = String(v); return typeof v === 'string' && v.length <= 400 ? v : bad('an expression');
    case 'bool': return typeof v === 'boolean' ? v : bad('true or false');
    case 'enum': return f.of.includes(v) ? v : bad(`one of ${f.of.join(' | ')}`);
    case 'ref': return typeof v === 'string' && /^[A-Za-z]\w*$/.test(v) ? v : bad('an object id');
    case 'arr': {
      if (!Array.isArray(v)) return bad('a list');
      if (f.min !== undefined && v.length < f.min) return bad(`at least ${f.min} items`);
      if (v.length > (f.max ?? 400)) return bad(`at most ${f.max ?? 400} items`);
      return v.map((x, i) => check(f.of, x, `${path}[${i}]`, errs));
    }
    case 'obj': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('an object');
      return checkProps(f.fields, v, path + '.', errs, false);
    }
    case 'map': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('an object');
      const o: any = {}; for (const [k, x] of Object.entries(v)) if (safeKey(k)) o[k] = check(f.of, x, `${path}.${k}`, errs); return o;
    }
    case 'any': return v;
  }
}
const safeKey = (k: string) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype';

/** `partial` is a patch: nothing is required, and null removes a property (back to its default). */
export function checkProps(sc: Schema, v: Record<string, any>, path: string, errs: string[], partial: boolean): any {
  const out: any = {};
  for (const [k, x] of Object.entries(v)) {
    const f = Object.hasOwn(sc, k) ? sc[k] : undefined;
    if (!f) { errs.push(`${path}${k}: unknown property (known: ${Object.keys(sc).join(', ')})`); continue; }
    if (x === null || x === undefined) { if (partial) out[k] = null; continue; }
    const r = check(f, x, path + k, errs); if (r !== undefined) out[k] = r;
  }
  if (!partial) for (const [k, f] of Object.entries(sc)) if (f.req && !(k in out) && !errs.some(e => e.startsWith(path + k))) errs.push(`${path}${k}: required`);
  return out;
}
export function withDefaults(sc: Schema, p: Record<string, any>): any {
  const o: any = {};
  for (const [k, f] of Object.entries(sc)) {
    if (k in p && p[k] !== null) o[k] = f.k === 'obj' && p[k] && !isFormula(p[k]) ? withDefaults(f.fields, p[k])
      : f.k === 'arr' && f.of.k === 'obj' && Array.isArray(p[k]) ? p[k].map((x: any) => (x && typeof x === 'object' ? withDefaults((f.of as any).fields, x) : x)) : p[k];
    else if (f.def !== undefined) o[k] = structuredClone(f.def);
  }
  return o;
}
/** Compact signature text for the model. */
export function describe(f: Field): string {
  const d = f.k === 'num' ? (f.int ? 'int' : 'num') : f.k === 'enum' ? f.of.map(x => `"${x}"`).join('|') : f.k === 'arr' ? `[${describe({ ...f.of, doc: undefined })}]`
    : f.k === 'obj' ? `{${Object.entries(f.fields).map(([k, x]) => `${k}${x.req ? '' : '?'}:${describe({ ...x, doc: undefined })}`).join(', ')}}`
    : f.k === 'map' ? `{name: ${describe({ ...f.of, doc: undefined })}}` : f.k === 'ref' ? `id${f.types ? ` of ${f.types.join('/')}` : ''}` : f.k;
  return d + (f.def !== undefined && typeof f.def !== 'object' ? `=${JSON.stringify(f.def)}` : '') + (f.doc ? ` (${f.doc})` : '');
}
