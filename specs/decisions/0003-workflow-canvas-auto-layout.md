---
type: decision
status: decided
status_date: 2026-12-02
---

# 0003 · Workflow canvas: auto-layout, steps added through "+"

Applies to the workflow editor and run view in `apps/web`. Code: #495 (epic #494). Follows
[0002](./0002-one-side-panel-sheet.md).

## Context

Until December 2026 the workflow canvas was free-form. Nodes sat wherever they were dropped, handles were on the left
and right, and steps were connected by dragging from handle to handle. New nodes were added from a left rail and
placed below the last one. The design handoff of 2 Dec 2026 draws a vertical flow instead: a centred column, a "+" on
every connector, condition branches side by side. It doesn't say how positions come about.

## Decision

Sven, 2 Dec 2026: the canvas lays itself out from the graph.

- **Layout:** layered top to bottom, a node's layer being the longest path from a root. Condition branches sit side
  by side, Yes (`sourceHandle: 'true'`) left and No right. A node with several parents is centred under them. Any DAG
  the API accepts lays out without overlaps, even shapes the "+" UI can't create (several roots, merges). Plain code,
  no dependency: `layoutFlow` in `@repo/workflow` (`src/graph/layout.ts`).
- **No dragging, no handles, no drawn edges, no keyboard delete.** Pan, zoom and fit view stay.
- **Adding a step:** only through "+", on an edge (insert in place: source → new → target) or at an open end.
- **Removing a step:** in a chain, its parent reconnects to its child. A condition: when only one branch has steps,
  that branch stays (also when it's No), without a confirmation. When both have steps, Yes stays and an
  `AlertDialog` names the No-branch steps that go. Only steps reachable through the No branch alone are removed; a
  step also reached another way stays. The step that takes the condition's place is selected. `planRemoveStep` and
  `removeStep` in `@repo/workflow` (`src/graph/edit.ts`).
- **Stored format unchanged:** the computed positions are still written into `node.position` on save. Positions
  don't count as changes (`isExecutionEquivalent` ignores them).
- **View:** fit on first load. After an insert or delete the zoom stays, and the view pans only if the selected step
  would leave the visible area (the canvas left of the Sheet).

## Alternatives that lost

- **Auto-layout plus dragging:** positions persist until the next insert re-lays them out. More states to test, and
  moved nodes drift from the design.
- **Keep the free canvas** with top and bottom handles and "+" that places the new node: the smallest change, but
  merges and crossings don't look like the design, and users still draw edges by hand.
- **A layout library** (dagre, elkjs): the graphs are small and mostly trees with branches; 300 lines of tested code
  cover them without a dependency.

## Consequences

- The left rail (node palette and recent runs) is gone. The add-step menu and insert in place, planned for step 4 of
  #494, ship with step 1.
- Saved positions from the free-form canvas are overwritten on the next save. Nothing else reads them.
- `@repo/workflow` has unit tests (`bun test`), run in CI next to `@repo/editor`.
