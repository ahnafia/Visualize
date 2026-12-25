# Problems and things to notice

What is known to be wrong, where it comes from, and what has not been checked. Limits that are accepted are in [LIMITATIONS](LIMITATIONS.md). Nothing on this page is fixed yet.

## The main cause

**The board stores where things are, not what belongs to what.** In a free drawing (`figure`), a label and the thing it names are usually separate items. What belongs together is then guessed from ids or distance, and a guess can be wrong on any subject.

## Problems and their origin

| Problem | Where it comes from | Sure? |
|---|---|---|
| Labels drift, sit by the wrong thing, move when something is added, or cover a new drawing | In `src/core/types/general.ts`, `apart` and `offHeads` move words to a free spot on every redraw. They know neither the owner of a word nor where it was before. Label placing on axes (`src/core/types/math.ts`) can put a point's coordinates beside another point. | Read in the code for figures; seen on screen for axes |
| A screen reader is told of an arrow nobody drew | `tellFigure` takes the nearest words as the ends of an arrow | Read in the code |
| `tan(θπ/180) − 6/8 = 0 ⇒ θ ≈ 36.87` in front of a class, without a degree sign | The `solve` working prints the equation the solver uses, not the one a teacher would write | Read in the code |
| Yellow looks brown in the light theme | One yellow serves both text and filled shapes, and it is dark so that text can be read (`src/render/theme.ts`) | Read in the code |
| The same sentence gives different results | The planner writes coordinates without seeing the picture, and its answers vary | Seen in repeated runs |
| 7 to 25 seconds before some drawings start | Mostly the planner's thinking and writing. Up to five tests shared the machine, so the times may be too high | Not timed alone |
| A changed label moved again about five seconds later, with nothing said | Perhaps the check of finished drawings (`check` in `src/lang/conductor.ts`), which may ask the planner to put a drawing right | Suspected only |
| The view stays shifted after the side panel is closed | Not looked into | Seen by two reviewers |
| The board's private replies cannot be reached by voice | They are in the side panel, which only opens by hand. This includes the reply that it cannot open the panel | Seen by one reviewer |
| Narrow angles have no visible arc; axes grow beyond the range asked for; secondary text is small | Not looked into | Seen by one reviewer each |

## Things to notice

- **The checks share the blind spot.** `src/core/inspect.ts` looks for words that overlap, are cut off or cannot be read. It does not ask whether a label is beside the right thing, so "no legibility fault" does not mean "correct".
- **The gain on unseen lectures may partly be chance.** 170 of 180 runs passed, 161 with the code before the rework. The two were not run at the same time, and two late fixes came from an anonymous summary of failures in this same set.
- **Weakest there:** topic changes (12 of 15), questions to the class (9 of 12) and references such as "the other one" (20 of 24).
- **Reviewers are simulated**, and sentences were typed. See LIMITATIONS for what no real person has tried.
- **One stored test picture was changed on purpose:** in the "market" lecture the shifted demand curve used to be cut off at the top and now fits.

## Reviews, round 10

| Reviewer | Verdict | Critical or High |
|---|---|---|
| Cookery chef, voice only, light theme | USABLE | none |
| High-school maths teacher, 1920x1080 | NOT USABLE | solver notation shown to the class; coordinates beside the wrong point |
| Autistic student, reduced motion | NOT USABLE | a changed label left its object and moved twice (1 of 6 tries) |
| Football coach, tablet | not finished | stopped by a usage limit |
| First-time user, 12 everyday tasks | not finished | stopped by a usage limit |

The goal is two rounds in a row in which everyone says USABLE. It has not been reached.

## Proposed next step

Store the relations: each label names its object and each arrow its two ends. Then three rules can hold for every subject and be tested on generated drawings:

1. A label is nearer to its own object than to any other.
2. Nothing moves unless its object does or the speaker asks for it.
3. Descriptions use stored links, never distance.

This should replace the guessing described above, not add to it. It will not make the planner faster or stop it from misunderstanding a sentence.
