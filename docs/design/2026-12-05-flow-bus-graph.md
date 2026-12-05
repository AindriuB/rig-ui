# Flow graph redesign: bus layout, linked panels

Status: approved by Andrew, 2026-12-05. Input to `/plan`; no task files exist yet.
Reference implementation: `docs/design/2026-12-05-flow-bus-mockup.html` (clickable; it defines layout and interaction). It is also published privately at https://claude.ai/artifact/AmY25NnniBQGoo1VcwdG2p. The mockup references `today.png` for its "Today" tab; that image is not in the repo, so that tab renders without it.

## Problem

Review of the running app (e2e stack, rig-ui ff449c6) found the ELK and React Flow graph (`src/features/flow/FlowGraph.tsx`, `src/features/flow/layout.ts`) hard to read:

- Edges have no arrowheads. Fix-loop edges cross each other, and their counts exist only in native `title` tooltips (`FlowGraph.tsx:102-122`).
- Node numbers are unlabelled ("4", "5d 11h").
- Selection is amber, the same as the implementing state colour and the accent.
- Nodes are small in a large canvas, there is no legend and there is no hover feedback.
- Nothing links the graph to Explorer, Inspector task rows, Events rows or the header KPIs. The only link is click to Inspector through store selection (`src/state/store.ts:32-35`, `:177`).

Andrew's words: "the edges are like spaghetti, hard to see which transition the dot follows"; "not clear what the numbers mean on the state cards"; and for larger workflows, curved back-edges get messy.

## A. Theme fix (do first)

The in-app toggle sets `html[data-theme]` and the `app.css` variables, but the `--rig-*` tokens follow only the OS setting (`src/theme/app.css:1-4`, `src/theme/tokens.css`). With the app dark and the OS light, the canvas is cream, and Explorer names and Flow KPIs render `#1b1e23` on dark. Dockview is hard-coded dark (`src/shell/Dock.tsx:43`).

One theme source must drive the tokens, the canvas and dockview. A "Save current view" menu item was also seen missing in one light/dark combination; check it during this fix.

## B. Bus layout

Modelled on `rig workflow show --graph` (rig 1.1.0, `internal/workflow/render_graph.go` in the rig repo, origin/main). Reuse rig's `RenderGraph` ordering rules (`mainPath`, `stateOrder`) as the reference for row order. The target shape, from the CLI for kit-loop (12 states: intake, planned, implementing, reviewed, verified, pr_open, ci_green, ready, merged, changes, stopped, resumed):

```
    ● intake                                plan
    ⇅    ↓ owns set, spec set
    ● planned  (start)                      fanout
    │    deps merged
┌─┬▶● implementing ───────────────────────┐ review
│ │ │    no open findings                 │
│ │ ● reviewed ───────────────────────────┤ verify
│ │ │    sha is head, takes sha           │
│ │ ● verified ─────────────────────────┬─┤ record
│ │ │    takes pr                       │ │
│ │ ● pr_open ──────────────────────────┤─┤ wait-ci
│ │ │    sha = verified, takes sha      │ │
│ │ ● ci_green ─────────────────────────┤─┤ pr-review
│ │ │    no open findings               │ │
│ │ ● ready ────────────────────────────┼─┤ merge  (human)
│ │ │    sha = verified, takes sha      │ │
│ │ ● merged ◀──────────────────────────┘ │ -  (final)
│ │                                       │
│ └─● changes ◀───────────────────────────┘ fanout  (rounds += 1)
│
│   ● stopped ◀── any non-final state       decide  (human)
│   │
└───● resumed                               resume  (human)

edges:
  changes → implementing              rounds < 4
  verified|pr_open|ci_green → merged  sha = verified, takes sha
  stopped → resumed                   takes reason
on new commit → implementing
```

The CLI's `┼` (a tap crossing an inner lane) is ambiguous: it reads as a join. The UI replaces it with an explicit gap.

### Layout rules

- A vertical spine of state rows, in workflow order.
- Spine edge: the transition between adjacent rows, drawn as an arrow down (up for a return). Its label is the count plus the gate text. A two-way adjacent pair is two offset arrows, "count ↓" and "count ↑".
- Every non-adjacent transition rides a bus. There is one bus per destination state, shared by all its sources.
- A bus sits on the left (spine side) if every source is below the destination (a return), otherwise on the right.
- Lanes are nested by span, shortest innermost, so buses never cross each other.
- A source joins its bus with a horizontal tap ending in a junction dot. The bus leaves at an arrowhead into the destination row.
- Where a tap crosses an inner lane it does not join; the inner bus shows a gap (it passes under).
- Wildcard transitions (`* -> stopped`) render as one stub, "from any active state", not one line per state.
- Rework (the existing `isFixLoop`, `FlowGraph.tsx` around l.102-122) is a dashed line in a rework colour plus "sent back" wording. Never colour alone.
- Bus counts appear when the edge is lit (hover, select or animation). Spine counts are always shown.

### Rows

Rows are bars with column headings:

| Column | Content |
|---|---|
| State | name, with "start" and "done" markers; the final state has a check |
| Tasks here | count of tasks in the state |
| Oldest has waited | the oldest task's time in state (the current meaning of `waitSeconds`, `FlowGraph.tsx:251-255`) |
| Holding tasks | developer avatars |
| Next step | the action, with "· you" for human states; only when the contract provides it |

The slowest non-final state gets a "longest" tag.

### Selection, tooltips, legend

- Selection is a neutral ring (the `--focus` or text colour), never a state colour or the accent.
- Custom tooltips replace native `title` ones. State: count, oldest task id and wait. Edge: count, gate, latest move. Bus: per-source counts and the total. Stub: its source set.
- A legend sits under the graph: spine arrow, bus join and arrow, sent back, gap = passes under.

### Open decisions for /plan

- Rendering: deterministic custom SVG, dropping `elkjs` and `@xyflow/react` if nothing else uses them. This is a recommendation and needs architect confirmation. Check the blast radius in `tests/e2e` as well as `src`.
- Contract: does rig-hq `/v1/workflows` expose gate text, action and human flag, wildcard edges and state order? If not, render without them and list rig-hq contract follow-ups. Standing approval covers folding rig-hq contract changes into rig-ui tasks; scope changes still ask Andrew.

## C. Moving token

Andrew likes the token; keep it.

- It follows the exact route path (spine, or tap, bus, arrow).
- During flight every other row and edge dims. The leaving row shows −1 and the arriving row +1.
- A caption rides with it: "<task> <from> → <to>".
- On landing the row pulses and shows "<task> arrived" for about 6 seconds, and the new Events row flashes.
- Reduced motion: no travel; the state change is shown instantly.

## D. Cross-panel linking

A new transient `focus` in the zustand store, separate from `selection`. Hover sets focus; click on a state pins selection (Inspector). Focus kinds: state, edge, bus, wildcard, developer, repo, team, task, event, kpi (`in-progress` or `fix-loop`).

- Graph: the lit set stays at full opacity and the rest dims (about 0.16).
- Developer, repo or team focus: rows switch to "N of M" counts; that developer's avatars ring and others fade.
- Task focus: lights the task's trail. This needs transition history; check the feed and task `previous` data, with a fallback of current state plus latest transition.
- Event row focus: lights its edge, both rows, the task and the developer. Click selects the destination state.
- KPI focus: "In a fix loop" lights rework routes; "In progress" lights non-final rows.
- Graph to panels: Explorer developer and repo rows light with "N here", Events rows light, Inspector task rows light. Non-matching panel rows fade (about 0.45).
- Inspector state view: tasks oldest first, plus "Comes in" and "Goes out" lists with counts; hovering one lights that route.
- Events: state names carry `stateColour` swatches (today they use different colours); rework rows are tagged "sent back".
- Header KPIs are relabelled "In progress · N tasks" and "In a fix loop · X% (n of N tasks)". The fix-loop rate keeps its meaning from `src/features/flow/index.tsx:28-36`.

## E. Lanes (By developer) view

Only add a visible scroll affordance so the last column is not silently cut off (`src/features/lanes/`).

## Colour check

The dataviz validator, run 2026-12-05, found the state palette fails CVD and normal-vision separation: verified and planned in dark, verified and merged in light, and rework red against merged green under deuteranopia. Therefore state identity is always the name, and rework always has dash plus label.

## Testing expectations

- Unit tests for the layout: sides, lane nesting, gap placement and the wildcard stub. Run them against the default fixture and a kit-loop-shaped workflow (the 12 states and transitions above).
- e2e tests for hover linking, selection, and the theme toggle reaching the canvas, Explorer and dockview.

## Out of scope

rig-hq server changes (follow-ups only), and the Metrics and Reports tabs.
