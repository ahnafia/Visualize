# Limitations

## Never tested

- **Only Claude has planned drawings, and only through a signed-in Claude Code.** The Claude API with a key, Luminal, other services, local models and other makers' agents have never answered: no key was available. They share the prompt and parser, and their connections are tested with stand-ins ([MODELS](MODELS.md)). Claude has planned real lecture sentences, with `CHALK_PROVIDER=claude-code`: the first drawing usually came 1 to 3 seconds after the sentence, and detailed figures took up to 12.
- **No real classroom, professor or student** has used it. No evidence that it helps learning.
- **Speech**: nine clips and one 70-second lecture, synthetic voices only, added noise at 10–15 dB. No real accents, lecture-hall echo, chatter or hours of continuous use.
- **The Docker image and compose file** were not built. The same build steps were run by hand.
- Safari, Firefox, real tablets and pens, and a real projector were not tried. Browser tests used Chromium.

## Goals missed

- **First partial words in 250 ms: 0.77 s.** The recogniser works in blocks of 1.28 s; four staggered copies hide most of that. Faster models were tried and made three to four times as many mistakes.
- **Undo under 50 ms**: p95 1 ms, but one undo of 50 on the largest board took 52 ms.
- First planned drawing under 1.5 s: unknown, see above.

## Works, with limits

- **Unfamiliar concepts need the planner.** Without it all 14 held-out ones draw nothing. Familiar subjects in unfamiliar wording: 20 of 25 held-out cases.
- **Mishearings reach the board.** In the demo "a Punnett square" is heard as "upon it square". Technical words and some number homophones are corrected; ordinary words are not.
- **Drawing starts before the sentence ends**, so a shape can change while you are still talking. Questions and "what if" wait for the end, so an answer is not given away.
- **English only.** The grammar, number words and speech models all assume it.
- **It hears everyone.** There is no speaker recognition: a student's loud "undo" is obeyed.
- **A 0.7 s pause ends a phrase**, even mid-sentence. Raise `CHALK_PAUSE` if you think aloud slowly; everything then takes that much longer.
- **"It" and "the graph" are understood by the planner**, from what was last drawn, changed and marked. Without a planner, "the graph" is the last one touched.
- **Changes of mind are not always followed.** On 60 lectures written by others and run three times, 170 of 180 runs ended as they should (161 before the last rework, which may partly be chance). References and topic changes fail most.
- **A shape without a label is only described by its kind** ("2 circles") to a screen reader.
- **On a phone, a wide drawing may be shown in part** when it cannot be read whole.
- Private checks cover claims it can compute: arithmetic, determinants, derivatives, sums, addresses. It does not know history, biology or law. No notice does not mean no mistake.
- Simulations are teaching models. Molecule shapes come from electron-pair counting, reactions are balanced but not predicted, orbits ignore relativity, Raft leaves out log compaction and membership changes, networks train on toy data.
- 3D is a painter's algorithm on a 2D canvas: surfaces, points and arrows, no meshes from files, and intersecting surfaces can overlap wrongly.
- Free diagrams are boxes, arrows and simple shapes. It will not draw a convincing heart or map.
- One server process, one instructor voice at a time. Two people editing at once: the later change wins.
- Frame rates were measured on small windows without a GPU, and not on a 4K projector.

## The score

74/100 on held-out cases without a planner; the first run scored 68. The seven failures that were then used to improve wording were moved out of the held-out set and replaced by new cases, so the two numbers are not on the same questions. Development cases score 100, which says only that they were fixed. I wrote the software and the cases, so both share blind spots.
