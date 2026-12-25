/** Note names, chords and scales, spelled the way musicians write them: the seventh of C7 is B♭, never A♯. */
const L = 'CDEFGAB', BASE = [0, 2, 4, 5, 7, 9, 11];
export interface Pitch { /** steps of the staff above C0 */ p: number; /** sharps (+) or flats (−) */ a: number }
export const semis = (q: Pitch) => 12 * Math.floor(q.p / 7) + BASE[((q.p % 7) + 7) % 7] + q.a;
export const nameOf = (q: Pitch) => L[((q.p % 7) + 7) % 7] + (q.a > 0 ? '♯'.repeat(q.a) : '♭'.repeat(-q.a));
const acc = (s: string) => [...s].reduce((n, c) => n + (/[#♯]/.test(c) ? 1 : -1), 0);
export function pitch(n: string): Pitch { const m = /^([A-Ga-g])([#♯b♭]{0,2})(-?\d)?$/.exec(n.trim()); if (!m) throw new Error(`"${n}" is not a note name`); return { p: L.indexOf(m[1].toUpperCase()) + 7 * (m[3] === undefined ? 4 : +m[3]), a: acc(m[2]) }; }
/** `steps` letters above the root, exactly `half` semitones. */
const above = (r: Pitch, steps: number, half: number): Pitch => { const q = { p: r.p + steps, a: 0 }; q.a = semis(r) + half - semis(q); return q; };
type I = [number, number][]; const R: I = [[0, 0]], MAJ: I = [...R, [2, 4], [4, 7]], MIN: I = [...R, [2, 3], [4, 7]], DIM: I = [...R, [2, 3], [4, 6]];
const Q: [RegExp, I, string][] = [
  [/^(?:maj|M|Δ|major ?)(?:7|7th|seventh)?$/, [...MAJ, [6, 11]], 'major seventh'], [/^(?:m7[b♭]5|ø7?|half[- ]dim(?:inished)?(?: ?7)?)$/, [...DIM, [6, 10]], 'half-diminished seventh'], [/^(?:m|min|-|minor )(?:7)$/, [...MIN, [6, 10]], 'minor seventh'], [/^(?:mM7|m\(maj7\)|minmaj7)$/, [...MIN, [6, 11]], 'minor-major seventh'],
  [/^(?:7|dom7)$/, [...MAJ, [6, 10]], 'dominant seventh'], [/^(?:dim|°)7$/, [...DIM, [6, 9]], 'diminished seventh'], [/^(?:dim|°)$/, DIM, 'diminished triad'], [/^(?:aug|\+)$/, [...R, [2, 4], [4, 8]], 'augmented triad'], [/^(?:m|min|-)$/, MIN, 'minor triad'], [/^$/, MAJ, 'major triad'],
  [/^sus4$/, [...R, [3, 5], [4, 7]], 'suspended fourth'], [/^sus2$/, [...R, [1, 2], [4, 7]], 'suspended second'], [/^6$/, [...MAJ, [5, 9]], 'major sixth'], [/^(?:m|min)6$/, [...MIN, [5, 9]], 'minor sixth'], [/^9$/, [...MAJ, [6, 10], [8, 14]], 'dominant ninth'], [/^maj9$/, [...MAJ, [6, 11], [8, 14]], 'major ninth'], [/^(?:m|min)9$/, [...MIN, [6, 10], [8, 14]], 'minor ninth'], [/^add9$/, [...MAJ, [8, 14]], 'added ninth'],
];
/** "Dm7", "G7", "B♭maj7" → its notes from the root up, in octave 4. */
export function chord(symbol: string): { notes: Pitch[]; kind: string; name: string } {
  const m = /^([A-G])([#♯b♭]?)(.*)$/.exec(symbol.trim()); if (!m) throw new Error(`"${symbol}" is not a chord name such as Dm7 or G7`); const q = m[3] === 'maj' || m[3] === 'M' ? Q.find(x => x[2] === 'major triad')! : Q.find(x => x[0].test(m[3])); if (!q) throw new Error(`"${symbol}": unknown kind of chord`);
  const r = pitch(m[1] + m[2]); return { notes: q[1].map(([s, h]) => above(r, s, h)), kind: q[2], name: nameOf(r) + m[3].replace(/^maj$|^M$/, '').replace(/^min|^-/, 'm') };
}
const SCALES: Record<string, I> = { major: [[0, 0], [1, 2], [2, 4], [3, 5], [4, 7], [5, 9], [6, 11], [7, 12]], minor: [[0, 0], [1, 2], [2, 3], [3, 5], [4, 7], [5, 8], [6, 10], [7, 12]], 'harmonic minor': [[0, 0], [1, 2], [2, 3], [3, 5], [4, 7], [5, 8], [6, 11], [7, 12]], 'major pentatonic': [[0, 0], [1, 2], [2, 4], [4, 7], [5, 9], [7, 12]], 'minor pentatonic': [[0, 0], [2, 3], [3, 5], [4, 7], [6, 10], [7, 12]], blues: [[0, 0], [2, 3], [3, 5], [4, 6], [4, 7], [6, 10], [7, 12]] };
export const scale = (root: string, kind: string): Pitch[] | undefined => SCALES[kind]?.map(([s, h]) => above(pitch(root), s, h));
export const full = (q: Pitch) => nameOf(q) + Math.floor(q.p / 7);
/** Chord names as they are said: "D minor 7", "G7", "B flat major 7", "F sharp half diminished". Lower case, except that a lone "a" must look like a note. */
export const SAID = /\b([a-g])(?: ?(sharp|flat|#))? ?(half[- ]diminished(?: (?:7|7th|seventh))?|(?:major|minor|diminished|dominant|maj|min|m)[ -]?(?:7|7th|seventh)|major|minor|diminished|augmented|(?:dominant )?(?:7|7th|seventh))(?: (?:chord|triad))?\b(?! (?:scale|pentatonic|key|\w+ scale))/g;
export function chordsSaid(s: string, raw = s): { symbol: string; text: string }[] {
  return [...s.matchAll(SAID)].filter(m => m[1] !== 'a' || !/^(?: (?:chord|triad|arpeggio))? (?:on|built on|from|over) [a-g]\b/.test(s.slice(m.index! + m[0].length))).filter(m => m[1] !== 'a' || /7|sevent|chord|triad/.test(m[0]) || /(?:^|\s)A (?:major|minor|dim|aug)/.test(raw) && !/^\W*A (?:major|minor)/.test(raw)).filter(m => !/^[a-g] (?:7th|seventh)/.test(m[0])).map(m => { const k = m[3], sv = /7|sevent/.test(k); const q = /half/.test(k) ? 'm7♭5' : /dim/.test(k) ? (sv ? 'dim7' : 'dim') : /aug/.test(k) ? 'aug' : /^(?:minor|min|m)\b|^m\d/.test(k) ? (sv ? 'm7' : 'm') : /^maj/.test(k) ? (sv ? 'maj7' : '') : '7'; return { symbol: m[1].toUpperCase() + (m[2] === 'flat' ? '♭' : m[2] ? '♯' : '') + q, text: m[0] }; });
}
