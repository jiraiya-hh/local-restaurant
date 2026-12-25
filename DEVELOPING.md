# Working on the code

## Where things are

| Files | What |
|---|---|
| `src/main.rs`, `src/api.rs` | start of the program; the addresses the pages ask, and who may use them |
| `src/orders.rs`, `src/discount.rs`, `src/calls.rs`, `src/menu.rs`, `src/sheet.rs` | what changes the data |
| `src/view.rs`, `src/report.rs` | what only reads it |
| `src/db.rs`, `src/update.rs` | the database and its daily copy; the update button |
| `web/common.js`, `web/words.js`, `web/join.js` | shared by all pages; `words.js` has the Burmese; `join.js` is the first page |
| `web/bills.js`, `web/calls.js` | tables and bills, and calling, for the pages that need them |
| `web/waiter.js`, `web/kitchen.js`, `web/counter.js` | one screen each |
| `web/menu.js`, `web/today.js`, `web/reports.js`, `web/setup.js`, `web/update.js` | the other tabs of the counter |
| `tests/evening.mjs` | a whole evening in a real browser, one function per scene |

The files in `web/` are built into the program: run `cargo build` after changing one. The
pages load them as plain scripts, in the order of the `<script>` lines, with no other tools.

## Coding style

We follow the [Linux kernel coding
style](https://www.kernel.org/doc/Documentation/process/coding-style.rst) as closely as Rust
and JavaScript allow, so anyone can read, review and maintain any part. `rustfmt` and
`prettier` handle the layout.

- **Tabs, 8 wide; lines up to 100 columns.** Only a text that people read, or that is searched
  for, may run over: it stays in one piece.
- **Short functions that do one thing**: about 50 lines. `clippy` warns at 100.
- **Shallow nesting**: `clippy` warns past 5 levels. Return early.
- **Comments say what and why**, above the function, never how. If a part needs a label to be
  followed, make it a function with that name.
- **Few local variables**: about 10. One declaration per line.
- **No panic on what a file or a person can cause.** `expect("why")` is for what the lines
  above have made sure of.
- **No error is dropped.** No `let _ =` on a result, and no `unwrap_or_default()` that turns a
  failed read into "nothing there". What the staff must know is said on the screen; the rest
  goes to the program's window.
- **One subject per file**, under about 1,500 lines.
- **Not taken from the kernel**: 80 columns, brace placement and `goto`.

Before committing:

```bash
cargo fmt --all
cargo clippy --all-targets                  # must print no warnings
npx prettier@3.10.3 --write web tests
cargo test
node tests/words.mjs                        # every text has its Burmese
cargo build && node tests/evening.mjs       # needs Chromium and Python
```

GitHub checks the style on every push (the `style` job).
