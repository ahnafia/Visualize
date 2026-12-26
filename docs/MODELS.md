# Using any model or agent

Free-form speech needs a language model, called the planner here. Chalk does not depend on a particular one: a planner is anything that reads text and writes text. There are two open ways to connect one, and a few ready-made ones. Settings go in `.env`; restart afterwards.

Without a planner, the built-in subjects still work.

## A service or a local model

Anything with an OpenAI-style `/chat/completions` address: most hosted services and gateways, and local servers such as Ollama, llama.cpp, LM Studio and vLLM.

```bash
CHALK_BASE_URL=http://localhost:11434/v1   # the part before /chat/completions
CHALK_MODEL=name-of-the-model
CHALK_API_KEY=                             # leave empty if the service needs none
```

If the service refuses an optional field (`temperature`, `max_tokens`, `stream_options`), Chalk leaves it out and asks again. Use `CHALK_EXTRA` for fields a model needs, for example to turn long reasoning off.

## A command-line agent

Any program that takes a request and prints the answer as plain text:

```bash
CHALK_COMMAND=my-agent --print --no-tools --model {model}
CHALK_MODEL=name-of-the-model              # only needed for {model}
```

- The request goes to standard input. If the program wants it as an argument, write `{prompt}` where it belongs.
- It must print text only. Turn off JSON event output, colours and progress messages.
- Quotes work as in a shell, but there is no shell: no variables, no pipes. Put anything longer in a script and name that.
- **Switch the agent's tools off.** The words of a lecture are untrusted, and an agent with tools could act on them. Chalk starts it in an empty folder and turns its answer only into board operations, but it cannot take tools away from another program.
- The program is started for every request, so its starting time is added to each drawing. A service answers sooner.

## Ready-made

| `CHALK_PROVIDER` | What it needs |
|---|---|
| `claude` | `ANTHROPIC_API_KEY`, or `ant auth login`. The default model requires 30-day data retention; with zero retention, set `CHALK_MODEL` to one that allows it |
| `claude-code` | The `claude` program, installed and signed in. Runs without tools or settings. For your own lectures; for a server other people use, use a key |
| `luminal` | `LUMINAL_API_KEY`, and `LUMINAL_MODEL` for a fast model |

Chalk uses `CHALK_PROVIDER` if it is set, then `CHALK_BASE_URL`, then `CHALK_COMMAND`, then a Claude key, then a Luminal key.

## Other settings

| | |
|---|---|
| `CHALK_QUICK_MODEL` | A cheaper model for background guesses, if they are on |
| `CHALK_TIMEOUT` | Seconds to wait for an answer (60). Raise it for slow local models. Not used by the ready-made ones |
| `CHALK_PRICE` | USD per million tokens, `input,output`, so that the Share tab can show spending. Services only |
| `CHALK_EXTRA` | Extra request fields as a JSON object. Services only |
| `CHALK_MODEL=off` | No planner |

## Choosing a model

It must follow a long instruction (about 7,600 tokens) exactly, write valid JSON, and place shapes sensibly by coordinates. It should start answering within a second or two. A context of 16,000 tokens is the least to try; long lectures need more. Small models may connect and still draw badly.

Measure instead of guessing. This plays lectures full of changes of mind and prints a pass rate:

```bash
npm run eval -- --model --only=turns-dev --runs=3
```

## What has been tried

All measured results in this repository come from Claude models through `claude-code`, and the instructions were tuned with them. The two open ways are tested against stand-ins. The command way was also run on one lecture with a real agent, which was again Claude; it passed. **No other maker's model has been tried**, so expect different results, and measure first.

## Writing your own

Implement `Model` from `src/lang/planner.ts` (a name and one `stream` function) and add it to `src/server/provider.ts`. `src/server/chat.ts` and `src/server/command.ts` are short examples.
