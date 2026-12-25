# Cost of a lecture hour

**Estimated, not measured.** No request has been made with a real key. The Share tab shows actual spending as you use it.

Speech recognition, computation and drawing run on your machine and cost nothing per hour. Only the planner is billed.

| Per planner request | Tokens (estimate) | Price per million | |
|---|---|---|---|
| Instructions, read from cache | 7,600 | $0.20 | $0.0015 |
| Board, recent speech, the sentence | 1,500 | $4 | $0.0060 |
| Answer, including brief thinking | 400 | $20 | $0.0080 |
| **Total** | | | **about $0.016** |

| Lecture | Requests an hour | An hour |
|---|---|---|
| Mostly built-in subjects | 60 | $1 |
| Mixed | 250 | $4 |
| Everything free-form, talking without pause | 500 | $8 |

Add about $0.20 an hour for background guesses, if you turn them on (`CHALK_PREDICT=on`; they are off), and $0.04 each time more than five minutes pass without a request, because the instructions are then cached again.

Requests now start at the first short pause and are dropped if you go on talking. A dropped request still costs its input and whatever was written so far; this is not in the table.

With Luminal the panel shows tokens only, unless `LUMINAL_PRICE` gives the price per million input and output tokens.

Biggest uncertainty: answer length. If answers average 1,000 tokens, the mixed hour is about $7.

To spend less: `CHALK_MODEL=claude-sonnet-5-6` for about half (quality on this task unknown, so run `npm run eval -- --model` with each); or add phrases for sentences you use often ([EXTENDING](EXTENDING.md)). The evaluation itself makes roughly 100 requests, so about $1–2.

Prices are first-party API prices as of December 2026.
