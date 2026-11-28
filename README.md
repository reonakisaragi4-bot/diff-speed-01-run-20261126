# Diff two texts faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/reonakisaragi4-bot/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/reonakisaragi4-bot/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for the make.fun bounty
[Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126):
`solve.js` returns exactly the answer makefun-diff 1.0.0 returns for every
case's `{ old, new }` input, but faster.

## How it works

The reference builds a linked list of path objects per diagonal per edit.
This implementation runs Myers's greedy search over flat `Int32Array`
V-vectors with a full trace, then backtracks the script — same rule,
same tie-breaks (the common prefix, then the common suffix of what is
left; on each diagonal the furthest point wins, the deletion when a
deletion and an insertion reach the same point; no edge diagonal pruned;
every run of equal lines followed as far as it goes) — and builds the
patch by the reference's own hunk rule (3 kept lines of context, runs at
most 6 kept lines apart share a hunk, deletions before insertions in
each run, `%` after a line with no newline). No state is kept between
cases: everything is built inside `run()`.

On the kit's practice set (4 cases, 21k–31k lines each) it answers all
4 cases byte-identically to the reference, at about 2.5–3× the reference's
solve speed (median of interleaved runs on this VM).

## How it runs

`main.ts` is the entrypoint (Node 22). It reads every case from
`/input/cases.json` (or `$MAKEFUN_INPUT_DIR`), answers each with `run`
from `solve.js`, and writes `/output/answers.json` (or
`$MAKEFUN_OUTPUT_DIR`). Nothing is installed; no network is used.

Run it locally with the practice set:

```sh
MAKEFUN_INPUT_DIR=path/to/input MAKEFUN_OUTPUT_DIR=path/to/output node main.ts
```

## Files

- `main.ts` — entrypoint (the house baseline's driver, unchanged)
- `solve.js` — the faster diff, a dependency-free ES module
- `package.json` — `{"type": "module"}`
- `LICENSE` — MIT
- `.makefun/owner.json` — ownership proof for @rkstore89 (no GitHub login linked)
