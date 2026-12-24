# The board language

A board changes only through these operations. The interpreter, the planner, the pen and the drag handles all use them. Types: `src/core/ir.ts`.

| Operation | |
|---|---|
| `create {id, type, props, label?, near?, epistemic?}` | New object. `near: {id, side}` places it by another |
| `update {id, props, compare?}` | Changes only the properties given; `null` removes one. `compare` keeps the earlier version as a ghost |
| `transform {id, type, props}` | Same object, new kind |
| `branch {from, id, props}` | An alternative beside the original |
| `delete` · `restore` · `revert {id, props?}` | Restore brings back the object, what it needs, and what lived on it |
| `relate {from, to, kind, label?}` · `unrelate` | A visible connection |
| `highlight {id, part?, only?}` · `unhighlight` · `focus {ids, part?}` | Attention |
| `play {id, from?, to?, rate?}` | Runs an object's animation |
| `pin` · `collapse` · `move` | Arrangement |
| `topic {title}` | Starts a new region of the board |
| `ask {text}` · `answered` | A question to the class whose answer is held back |
| `notice {text, severity}` | Seen only by the instructor |

```json
{"op":"create","id":"A","type":"matrix","props":{"value":[[2,1],[0,1]]}}
{"op":"update","id":"plane","props":{"transform":"A","area":true}}
```

**Properties can be formulas.** Any number or list may be a string starting with `=`: `"=det(A.value)"`, `"=2*g.value"`. They are recomputed when what they name changes; cycles are refused.

**`epistemic`** says where a fact came from: `stated` by the instructor, `derived` by computation, `assumed` to make drawing possible. Assumptions are listed in the private view. Guesses are never on the board at all.

## Guarantees

- Each operation is checked against its type's schema, then computed. A bad one is rejected with a sentence saying why and leaves no trace; the others in the batch still apply. With `strict`, all or nothing.
- One batch is one entry: `{rev, kind, at, by, said, ops, changes, notices, group}`. `changes` holds every before and after.
- `undo` and `redo` are entries too. Entries with one `group` (a sentence, a drag) undo together.
- `Board.replay(log)` rebuilds the same board without recomputing history. `board.fork()` is a cheap private copy.
- An operation written against revision *n* (`base`) is refused if the properties it sets have changed since.

Saved lectures are this log as JSON.
