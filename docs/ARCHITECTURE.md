# Architecture

```
microphone ─► server worker: two recognisers ─► partial / final text
                                                    │
                                              Conductor (src/lang)
              immediate │ interpreter: grammar + references, ~1 ms
              semantic  │ planner: a model streams operations, one JSON per line
              background│ guesses about the next sentence, tested on a private fork
                                                    │ operations
                                              Board (src/core)
                          validate ► compute ► lay out ► one log entry
                                                    │ entries
                      log on disk ◄── Room (src/server) ──► instructor, projector, students
                                                    │
                                  Stage (src/render): marks ► canvas, 60 fps
```

Four decisions carry the rest.

**1. The model never draws and never calculates.** It names objects and their properties in a small language ([IR.md](IR.md)). Chalk checks each line, computes the values itself, and draws. So a wrong answer from the model can choose the wrong picture, but cannot put a wrong determinant on the board, run code, or damage what is there.

**2. The log is the lecture.** Every change is one entry with its before and after. Undo, rewind, crash recovery, late joiners, private copies, replay files and "bring back the sine" are all the same mechanism. Replaying a log gives the identical board, which the tests check.

**3. Everything is a function of its properties.** `compute(properties, dependencies)` then `draw(result, time)`. Objects refer to each other by name, and formulas such as `=det(A.value)` are parsed into a graph, so changing a matrix updates what depends on it and nothing else. Results are cached by content, so a private copy or preview costs almost nothing.

**4. Drawings are flat lists of named marks.** A line or label keeps its name between versions, so the renderer can move the old one into the new one. That is why replacing ReLU with sigmoid animates in place instead of redrawing the network, without any type knowing about animation.

## One sentence, start to finish

1. Four copies of a small recogniser, each a third of a second behind the last, produce partial words about three times a second. The interpreter reads each partial and draws what it is sure of. The next partial replaces that draft; questions and conditions are not drafted.
   After 0.2 s of quiet the copies are fed silence so that they give up their last words, and they vote. If those words need the planner, its request starts here and is dropped if the final text differs.
2. The phrase ends after 0.7 s of quiet (loudness first, the recogniser's own rule in noise). The large recogniser gives the final text, checked against the vote. The draft is kept if it matches and replaced if not; either way the sentence is one step to undo.
3. The interpreter reads it against the current board. With a planner to fall back on, only taking back, pausing, moving the view and complete commands of which every word is accounted for ("plot sine of x") are applied at once; everything else is the planner's. Without a planner, accounting for 45 % is enough.
4. Otherwise, if background guesses are on (`CHALK_PREDICT=on`) and one matches, that is applied.
5. Otherwise the planner gets a digest of the board, recent speech and the sentence. Each line it writes is applied when complete, so the first object appears while the rest is still being written. Rejected lines go back once with the reasons.
6. If the board changed meanwhile, each operation is compared with the revision the planner saw. Anything that would overwrite a newer change is dropped.

At most one plan runs at a time; sentences that arrive meanwhile are planned together, and at most 12 wait. "Scratch that" aborts the request and removes what it had drawn.

## Parts

| Folder | |
|---|---|
| `src/core` | Board, schemas, expression parser, numerics, layout, all object types. No browser or network code. |
| `src/lang` | Text to operations: normalising, references, grammar, subjects, planner prompt and parser, Conductor. |
| `src/render` | Canvas stage, camera, morphing, 3D, text and mathematics. |
| `src/client` | Interface, sessions (server or in-browser), microphone, exports. |
| `src/server` | Rooms, sockets, storage, speech worker, connections to models ([MODELS](MODELS.md)). |
| `evals`, `bench`, `tests` | See below. |

Four rules hold for every subject, and `tests/laws.test.ts` checks them on generated boards, screens and drawings instead of examples:

- **What is referred to** is resolved in one place, `src/lang/context.ts`: what was last drawn, changed, marked and taken back, with the old values. The planner reads that; nothing else guesses.
- **Nothing goes, is marked or is zoomed to without the speaker's words.** The operation quotes them (`asked`) and `src/lang/ground.ts` looks the quote up in what was said. This shows that the words were said, not that they were understood.
- **The view** follows one policy, `src/render/camera.ts`, for every screen: the most important whole and readable, then its surroundings, and stay if the present view already does that. During a sentence it goes only to something that is there, and settles once at the end.
- **A finished drawing** is read by `src/core/inspect.ts` (text on text, on lines, outside, clipped, raw markup, empty). What it finds goes back to the planner once.

A large drawing is shown while it is written: its finished parts first, then the whole in their place.

Replaceable without touching the rest: the language model (`Model`, one method), speech (`Asr`), where the lecture lives (`Session`), subjects (`defineType`, `rule`).

## Safety

- Model output is data. The expression language has its own parser with a fixed list of functions; there is no `eval`.
- Instructor rights come from a random 192-bit key in the URL fragment. The server stores only its hash.
- Students are sent a reduced form of each entry: no transcript, notices, sentence, or sign of what produced it.
- Sockets check their origin, messages are rate-limited, and slow viewers are disconnected to reconnect rather than allowed to fill memory.
- Audio is never stored. Transcripts are stored with the lecture and deleted with it.

## How it is tested

Tests assert on state and computed values (`pa === 118`, "no two leaders in one term"), never on a model's opinion. Drawing regressions compare the marks of all 36 types and ten lecture scripts as text. `evals/dev.ts` may be used for tuning; `evals/heldout.ts` may not, and a case that ever informs a change moves to `dev.ts`. Weights: correctness 25, semantics 20, drawing 15, responsiveness 15, several turns 10, generalisation 10, reliability 5.
