# Limitations

## Never tested

- **Claude has never answered.** No key was available during development. The request code, streaming parser, repair, cancellation and stale-result handling are tested with a scripted stand-in only. How good the plans are, how fast they arrive and what they cost are unknown. This is the largest risk: everything outside the built-in subjects depends on it. First thing to do with a key: `npm run eval -- --model`. The same holds for **Luminal**: the address answers and rejects a wrong key as expected, and nothing beyond that has been seen.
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
- **"The" is guessed.** With three graphs on the board, "the graph" is the last one touched.
- Private checks cover claims it can compute: arithmetic, determinants, derivatives, sums, addresses. It does not know history, biology or law. No notice does not mean no mistake.
- Simulations are teaching models. Molecule shapes come from electron-pair counting, reactions are balanced but not predicted, orbits ignore relativity, Raft leaves out log compaction and membership changes, networks train on toy data.
- 3D is a painter's algorithm on a 2D canvas: surfaces, points and arrows, no meshes from files, and intersecting surfaces can overlap wrongly.
- Free diagrams are boxes, arrows and simple shapes. It will not draw a convincing heart or map.
- One server process, one instructor voice at a time. Two people editing at once: the later change wins.
- Frame rates were measured on small windows without a GPU, and not on a 4K projector.

## The score

74/100 on held-out cases without a planner; the first run scored 68. The seven failures that were then used to improve wording were moved out of the held-out set and replaced by new cases, so the two numbers are not on the same questions. Development cases score 100, which says only that they were fixed. I wrote the software and the cases, so both share blind spots.
