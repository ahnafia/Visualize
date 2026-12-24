import { numbers } from '../lang/normalize.ts';
const words = (s: string) => numbers(s.toLowerCase()).replace(/[^a-z0-9.\- ]/g, ' ').replace(/(?<!\d)[.\-]|[.\-](?!\d)/g, ' ').split(/\s+/).filter(Boolean);
/** The reading most copies agree on. When none has more support than another, the one that heard the most words. */
export function vote(texts: string[]): string {
  const by = new Map<string, { n: number; t: string; w: number }>(); for (const t of texts) { if (!t) continue; const w = words(t), k = w.join(' '); const x = by.get(k); if (x) x.n++; else by.set(k, { n: 1, t, w: w.length }); }
  return [...by.values()].sort((a, b) => b.n - a.n || b.w - a.w)[0]?.t ?? '';
}
/** The large recogniser writes "eight, three, ten" as 8310. The small one writes words, so where the digits agree its separate numbers are used. */
function digits(large: string, small: string): string {
  const w = words(small); return large.replace(/\d+(?:[-,]? ?\d+)*/g, run => { const d = run.replace(/\D/g, ''); if (d.length < 3) return run; const mine = run.split(/\D+/).filter(Boolean); for (let i = 0; i < w.length; i++) { let acc = '', j = i; while (j < w.length && /^\d+$/.test(w[j]) && acc.length < d.length) acc += w[j++]; if (acc === d && j - i > mine.length) return w.slice(i, j).join(', '); } return run; });
}
/**
 * One text from two recognisers. The large one is better at words but, depending on how the audio falls into its blocks, loses the last word or two of a phrase.
 * If the small one heard the same words and then up to two more, those are added. If the large one heard next to nothing, the small one is used.
 */
export function reconcile(large: string, small: string): string {
  if (large.length < Math.max(2, small.length * 0.5)) return small; large = digits(large, small); const a = words(large), b = words(small); const more = b.length - a.length; if (more < 1 || more > 2 || a.some((w, i) => w !== b[i])) return large;
  return `${large.replace(/[.,?!\s]+$/, '')} ${b.slice(-more).join(' ')}`;
}
