# Chalk

A board that listens while you teach, and draws, computes and animates what you are explaining.

You say "consider a neural network with three inputs, two hidden layers of five neurons, and one output", and it is there. "Feed it two, negative one, three", and the numbers run through it. "What if we used sigmoid?", and only the parts that change, change. Nothing on the board is a picture: every object is a live computation that can be opened, dragged, rewound or branched.

[Watch it follow a spoken lecture](docs/media/demo.mp4) (70 seconds, one take, unedited: a synthetic voice played into the browser's microphone, real recognition, no planner. The last sentence, about a Punnett square, is misheard and draws nothing: that subject is not built in.)

## Run it

Needs Node 22 or later.

```bash
npm install
npm run models    # optional: on-device speech recognition, about 530 MB
npm run build
npm start         # http://localhost:4173
```

### Turning on free-form speech

Chalk works without any account for the subjects it has built in. To let it draw things nobody programmed, it needs Claude:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

With a key: `cp .env.example .env`, put it after `ANTHROPIC_API_KEY=`, and restart. The panel's Share tab says whether the planner is on and what it has cost. The default planner model requires 30-day data retention; if your organisation has zero retention, set `CHALK_MODEL` to one that allows it.

### Your own Claude sign-in, without a key

If the `claude` program ([Claude Code](https://code.claude.com/docs)) is installed and signed in on the machine that runs Chalk, set `CHALK_PROVIDER=claude-code`. Drawings then count against your own Claude usage. Chalk runs it without tools, settings or MCP servers, so a lecture can only ever become board operations. It is meant for your own lectures; for a server other people use, use an API key.

### Luminal instead of Claude

Put `LUMINAL_API_KEY` in `.env`. Claude is used when both are configured, unless `CHALK_PROVIDER=luminal`. Set `LUMINAL_MODEL` to a fast model from your Luminal account; the default is the example name from their site and may be slow. This was tested against a local stand-in only, never with a real key.

## Using it

| | |
|---|---|
| Talk, or type what you would say | <kbd>Space</kbd> starts and stops listening |
| Change your mind | "No, make that four", "go back to ReLU", "undo", "scratch that" |
| Ask the class | "What do you think will happen if…?" shows the question and holds the answer until you say "let's see" |
| Talk without drawing | The pause button, or "freeze the board" |
| By hand | Drag objects, points and curves; draw with the pen; scroll to zoom into things |
| Private view | Possible slips, assumptions, transcript. Students and the projector never receive it |
| Projector | Share → Open projector window |
| Students | Share → Student link: they follow, rewind, take notes, and experiment in their own copy |
| Earlier moments | The line along the bottom edge |
| Keep it | Image, lecture notes, or a file that replays the whole lecture |

Built in: linear algebra, calculus and 3D surfaces, probability, neural networks, mechanics, orbits, circuits and other dynamic systems, virtual memory, caches, scheduling, Raft, sorting, searching and graph algorithms, molecules and reactions, markets, perspective, music, timelines, and labelled diagrams for everything else.

## What is and is not proven

| | Measured here, on 4 CPU cores |
|---|---|
| Sentence to board, built-in subjects | p50 0.6 ms, p95 5 ms |
| Spoken sentence to board | 0.30 s after you stop speaking (median), 1.1 s at worst; long sentences start drawing while you speak |
| First words on screen | **0.77 s; the 0.25 s goal is missed** |
| Word error rate, nine synthetic clips | 2.6 % |
| Rendering | 60 frames a second in headless Chromium |
| Three hours, nothing erased, 371 objects | p99 66 ms per sentence at the end |
| Held-out wording and concepts, no planner | 74/100; every one of the 14 unfamiliar concepts needs the planner |
| Free-form speech through a signed-in Claude Code | Run on scripted lectures: usually 1 to 3 s to the first drawing, detailed figures up to 12 s |
| **Free-form speech with an Anthropic or Luminal key** | **Never run: there was no key during development** |

Details: `bench/results.json`, `evals/results/`. Read [LIMITATIONS](docs/LIMITATIONS.md) and [PROBLEMS](docs/PROBLEMS.md) before relying on it.

## Develop

```bash
npm run dev          # reloads the server
npm test             # logic, server and drawing-regression tests
npm run eval         # scored cases; add  -- --model  to include the planner (costs money)
npm run bench        # all measurements; -- --core, --long, --server, --speech or --browser for one part
npm run build:standalone   # the whole board as one HTML file
```

[Architecture](docs/ARCHITECTURE.md) · [The board language](docs/IR.md) · [Adding a subject](docs/EXTENDING.md) · [Why it teaches the way it does](docs/PEDAGOGY.md) · [Deploying](docs/DEPLOY.md) · [Cost](docs/COST.md) · [Limitations](docs/LIMITATIONS.md)
