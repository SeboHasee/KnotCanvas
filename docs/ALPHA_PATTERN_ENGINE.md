# Alpha pattern engine

## Model and validation

`src/engine/pattern.ts` models one visible color per cell in a rectangular grid. Cells are row-major palette IDs; palette entries carry unique IDs, names and `#RGB` or `#RRGGBB` colors. `createPattern` makes a white grid with a forward starting direction. `validatePattern` checks positive safe-integer dimensions, a nonempty palette, unique IDs, valid colors, cell count, references and direction. The engine's array-length bound is distinct from the smaller UI and project-file limits documented in [architecture](ARCHITECTURE.md).

## Rows and runs

`generateInstructions` visits rows top to bottom. Row 1 follows `startingDirection`; subsequent rows alternate. Forward visits left to right, backward right to left. A transition is a change from the preceding color **within the same row**; it resets at each row. Consecutive colors form runs with a color ID/name, length, and zero-based start/end x positions in traversal order.

For example, spatial rows `A A B` and `B A A`, with a forward start, produce row 1 `A × 2, B × 1` left-to-right and row 2 `A × 2, B × 1` right-to-left. `reconstructPattern` checks row direction, knot coordinates, color IDs/names and transition flags, then rebuilds the row-major cells from the knots; it does not validate or use the supplied run list.

These are **visible-color runs**, not complete working-thread or physical knotting instructions. The engine does not model which working thread is active or carried, knot type, thread switching technique, tension, finishing, or feasibility. A maker must choose and apply an appropriate alpha technique.

## Counts

`calculateMaterials` returns width as base-string count, cell count as total visible knots, per-color cell counts (including unused colors as zero), and the number of adjacent color changes within rows. It does not count changes between rows or calculate thread lengths, waste, or supplies. The UI displays base strings and within-row changes, not all per-color counts.

## Next steps

The thread and knot model is specified in draft in [CONSTRUCTION_MODEL.md](CONSTRUCTION_MODEL.md). No code implements it. It also replaces the assumption above that base strings always equal the pattern width with an explicit orientation setting.
