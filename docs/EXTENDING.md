# Adding a subject

Two steps: what it is, and how people say it. Only the first is required. The planner reads every type's documentation, so it can use a new one at once.

## 1. A type

```ts
import { defineType } from '../types.ts';
import { s } from '../schema.ts';
import { fmt } from '../expr.ts';
import { M, fit } from '../marks.ts';

defineType({
  type: 'lens', title: 'Thin lens', nouns: ['lens', 'converging lens', 'optics'],
  doc: 'A thin lens forming an image of an object. Distances in cm. The image is computed, not chosen.',
  schema: { f: s.num({ req: true, doc: 'focal length; negative diverges' }), object: s.num({ req: true, min: 0.1, doc: 'object distance' }) },
  example: { f: 10, object: 30 },
  exports: 'image, magnification',
  compute: p => {
    if (p.object === p.f) throw new Error('an object at the focal point forms no image');
    const image = 1 / (1 / p.f - 1 / p.object);
    return { out: { image, magnification: -image / p.object }, assumptions: ['Thin lens, rays near the axis.'] };
  },
  draw: ({ p, out }) => fit([
    M.line('axis', 0, 100, 400, 100, 'dim', 1.5),
    M.line('lens', 200, 20, 200, 180, 'blue', 3),
    M.arrow('object', 200 - p.object * 4, 100, 200 - p.object * 4, 60, 'ink', 3),
    M.arrow('image', 200 + out.image * 4, 100, 200 + out.image * 4, 100 - 40 * out.magnification, 'yellow', 3),
    M.text('m', 0, 205, `image at ${fmt(out.image)} cm, magnified ${fmt(out.magnification)}×`, 15, 'dim'),
  ], 12),
});
```

Put it in a file in `src/core/types/` and import that from `src/core/index.ts`.

- **Throw** in `compute` when the request is impossible. The message goes to the instructor privately and to the planner to correct itself, so write it for a person.
- **Name marks for what they are**, not their position. A mark with the same name in the next version moves; a new name fades in.
- Depend only on the arguments. For randomness take a seed as a property.
- `inside: ['axes']` with `drawOn` draws in another object's coordinates. `dur` on the drawing makes it playable, and `draw` receives the time `t`. `handles` makes things draggable. `parts` makes them nameable ("zoom into the second neuron").

`npx vitest run -u` adds its example to the drawing regressions and fails if labels collide or anything leaves the frame.

## 2. Phrases (optional)

A rule in `src/lang/subjects.ts` makes a phrasing work without a planner, and, if marked `direct`, instant and free with one:

```ts
rule('lens', /lens (?:with|of) (?:a )?focal length (?:of )?(\d+)/, (c, m) => [mk(c.id('lens'), 'lens', { f: +m[1], object: 3 * +m[1] })]);
```

Text arrives lower-case with numbers as digits. Changing values ("double the focal length"), references, undo and comparison already work for every type through its schema; add `say: [...]` to a property for other names. Return nothing to pass the sentence on.

With a planner connected, a rule keeps only sentences it accounts for in full: `leftover` in `src/lang/grammar.ts` looks for words that are in neither the pattern, the type's vocabulary, nor the drawing, and a single one sends the sentence to the planner. Only rules marked `direct: true` act by themselves then: mark one only if its pattern is a complete command that cannot mean anything else. Do not work around this with word lists.
