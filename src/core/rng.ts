/** Seeded generator (mulberry32) so every simulation replays identically. */
export function rng(seed: number) {
  let a = (seed | 0) || 1;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()), int: (lo: number, hi: number) => lo + Math.floor(u() * (hi - lo + 1)) };
}
export type Rng = ReturnType<typeof rng>;
