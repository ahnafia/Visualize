import { numbers } from '../lang/normalize.ts';
const words = (s: string) => numbers(s.toLowerCase()).replace(/[^a-z0-9.\- ]/g, ' ').replace(/(?<!\d)[.\-]|[.\-](?!\d)/g, ' ').split(/\s+/).filter(Boolean);
/**
 * One text from two recognisers. The large one is better at words but, depending on how the audio falls into its blocks, loses the last word or two of a phrase.
 * If the small one heard the same words and then up to two more, those are added. If the large one heard next to nothing, the small one is used.
 */
export function reconcile(large: string, small: string): string {
  if (large.length < Math.max(2, small.length * 0.5)) return small; const a = words(large), b = words(small); const more = b.length - a.length; if (more < 1 || more > 2 || a.some((w, i) => w !== b[i])) return large;
  return `${large.replace(/[.,?!\s]+$/, '')} ${b.slice(-more).join(' ')}`;
}
