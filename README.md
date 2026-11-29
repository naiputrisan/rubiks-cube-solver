[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/naiputrisan/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/naiputrisan/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver

A Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 29 November 2026" bounty ($175 in USDC).

One program, `main.ts` (Node 22, no dependencies), answers a set of 10 scrambled 3x3x3 cubes: it reads each `cube.txt` (54-letter facelet string, Kociemba order) from `/input/<id>/` and writes a move string that solves it to `/output/<id>/solution.txt`, in the half-turn metric, within one 60-second wall budget for the whole set.

## How it works

My own implementation of Kociemba's two-phase algorithm, written from scratch for this entry:

- **Cube model** — cubie form (corner/edge permutation + orientation), facelet parsing per the kit's documented layout.
- **Phase 1** — IDA* search to the subgroup `<U, D, R2, F2, L2, B2>`, guided by pruning tables (corner twist, edge flip, UD-slice) built at runtime by BFS.
- **Phase 2** — IDA* inside the subgroup, guided by corner-permutation and edge-permutation pruning tables.
- **Search driver** — keeps searching after its first solution for shorter ones, within a fixed node budget per cube (30M nodes), so solutions get shorter the longer it searches. The two-phase tables for the edge permutation are built from the smaller slice tables plus a merge table, which keeps startup to ~1.5 s.
- **Deterministic** — every cutoff is a node count, never the wall clock, so two runs write byte-identical answers.

## Practice score

Scored with the kit's own scorer on the published practice set (10 cubes, scrambles of 16–18 moves):

| | Score (of 1,000,000) | Mean moves |
|---|---|---|
| This solver | **662,198** | 19.5 |
| House baseline (two-phase 1.0.0) | 564,967 | 21.1 |

Every instance answered, all 10 solved. The solver beats the house baseline on 9 of 10 cubes and ties it on the tenth.

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<input-dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` is plain JavaScript in a `.ts` file (no TypeScript-only syntax), so Node 22 runs it as-is.
