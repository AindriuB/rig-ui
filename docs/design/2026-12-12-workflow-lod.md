# Adaptive detail for Rig workflows

**Accepted · 12 December 2026 · Rig t-00zt**

Use semantic zoom in the shared workflow view. Changing the level of detail
(LOD) changes what information is shown. Scaling the map remains useful for
inspecting geometry. Dashboard, Teams, developer and repository views share
the same workflow component and selection model.

## What stays true at every level

- Keep the workflow name and version, active scope and data freshness visible.
  Separate declared transitions, current work and actual task history.
  A contributor is not necessarily the person expected to act.
- Summarise blockers, outstanding review requests and unassessed work with
  direct access to the matching tasks. Count distinct tasks within a scope.
  Preserve partial, stale and unavailable states even when the count is zero.
- Respect user-defined topology. Cycles, alternate paths, multiple endings,
  disconnected states and unused transitions remain discoverable. Repeated
  visits alone do not indicate failure. Visual grouping never changes gates,
  task state, transitions or permissions.

## Levels of detail

| Level | Visible information | How to investigate |
| --- | --- | --- |
| 0 · Summary | Scope, open work, attention counts and coverage | Choose an attention count or open the workflow |
| 1 · Groups | Author-defined groups and their counts | Expand a group. Keep ungrouped states reachable. Skip this level when no groups exist |
| 2 · Stages | State name, task count, oldest wait with its basis, explicit requests | Expand a state or inspect incoming and outgoing connections |
| 3 · Tasks | Searchable task previews, contributors, explicit waits and next action | Select a task or reveal remaining matches |
| 4 · Task detail | Current state, guidance, revision evidence and chronological visits including repeats | Inspect a visit or return to the originating task |

Use **Stages** as the default workflow representation. Keep the full **Map**
available at any level. Connections explains possible moves. Journey records
actual visits. This decision leaves the [Overview pilot](2026-12-12-attention-rollout.md)
and existing saved dashboard layouts intact.

## How to choose detail

Use the space inside the panel, workflow complexity and user intent.
A short workflow can start expanded. A dense workflow starts with a compact
summary and searchable stages or groups. A developer scope with two matches
can show both tasks directly. A narrow panel shows one readable view at a time.

Explicit choices take priority. Provide labelled keyboard and touch controls
for every zoom action. Search across the authorised scope, including collapsed
and paginated results. Reveal a match in context. Back restores scope,
selection, focus and scroll. Keep a selected task accessible across updates.
Use different thresholds for expanding and collapsing to prevent flicker.
Respect reduced motion. Never require pinch, hover or animation to navigate.

Limit layout work, cache geometry by definition and layout inputs, render
visible items where useful and load history on demand. Retain accessible
navigation and accurate scope totals when only a subset is mounted.

## Delivery and evidence

1. **t-kf21** establishes shared scope and attention summaries.
2. **t-qmqe** addresses graph layout cost and label readability independently.
3. **t-5yht** builds adaptive disclosure on the shared scope model.

See the [dashboard audit](2026-12-12-dashboard-audit.md), [interactive study](mockups/workflow-study.html)
and [stress rehearsal](2026-12-12-workflow-stress.md). The ten-stage page,
five-task preview, oldest-first ordering and 20,000-edge search budget are
experiments. Group metadata and automatic thresholds remain design work.

Verify the same selected task across team, contributor and repository views,
including simultaneous versions. Exercise a small chain, a sparse graph,
the 100-state branching example and a busy feedback loop. Confirm that
resizing through a threshold during a live update preserves focus and that
a reviewer can still reach a hidden blocker with keyboard or touch.
