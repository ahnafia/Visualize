# For coding agents

Instructions for any AI agent that works on this repository. People can read the [README](README.md) instead.

Chalk is a lecture whiteboard: someone speaks or types, and the board draws, revises and explains. Text becomes operations, operations change the board, and the board is drawn on the instructor's, students' and projector's screens.

## Commands

Node 22 or later.

```bash
npm install
npm run typecheck
npm test             # needs no account or network
npm run build
npm start            # http://localhost:4173, students: Share tab
npm run eval         # scored lectures; -- --model uses a real model and may cost money
```

Run `npm run typecheck` and `npm test` before you say something is done. For anything visible, open the app in a real browser and look at it.

## Where things are

| | |
|---|---|
| `src/core` | The board: operations, layout, computation, `types/` for subjects, `inspect.ts` finds faults in drawings |
| `src/lang` | From words to operations: instant rules, the planner, what "it" refers to |
| `src/server` | Rooms, storage, speech, and connections to models ([MODELS](docs/MODELS.md)) |
| `src/render`, `src/client` | Drawing, camera, the page |
| `tests/laws.test.ts` | Rules that must hold on generated boards |
| `evals` | Lectures with expected results |

Read [ARCHITECTURE](docs/ARCHITECTURE.md) before a larger change, and [PROBLEMS](docs/PROBLEMS.md) for what is known to be wrong and why.

## Rules

- **Fix causes, not examples.** A fix must hold for every subject and wording. No word lists, no exceptions for one sentence, no threshold taken from one screenshot. Where you can, add it as a law in `tests/laws.test.ts`.
- **Do not weaken or delete a test to make it pass.** If a test describes behaviour you changed on purpose, say so.
- **Do not tune against `evals/turns-heldout.ts` or `evals/turns-fresh-*.ts`.** Use the totals; do not read the cases. Use `evals/turns-dev.ts` for work.
- **Model output is data.** Never run it as code. Everything goes through validated operations.
- **Stay independent of any one model.** What is special to a service belongs in its file under `src/server`.
- **Report honestly:** what failed, what was not checked, and what became worse.
- Never commit `.env`, keys or recorded lectures.
