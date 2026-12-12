# Dashboard release proposal · 12 December 2026

[Accepted workflow design · Adaptive detail](2026-12-12-workflow-lod.md)

[Try the concept](mockups/dashboard-focus.html) with sample data. Select
**In review**, inspect **Review evidence**, then close and change the repo.
The study illustrates navigation and hierarchy. It simplifies the real graph,
reports and event stream. It has no connection to HQ.

## What gets in the way

On a fresh layout with the built UI and mock HQ at 1440 × 900 the centre
column measured 786 pixels. The Inspector consumed 338 pixels before
selection and the Events area took 280 pixels with zero events. At 1024
the controls wrapped. At 390 the centre column was about 146 pixels and
the toolbar clipped. Saved layouts can differ.

## Release order

1. **Keep the investigation in scope.** [Overview](../../src/features/queue/Overview.tsx)
   links to a bare Dashboard path. Carry team, repos, developers and states
   in both directions. Preserve the return URL for Overview-only filters
   and restore focus. [FlowGraph](../../src/features/flow/FlowGraph.tsx)
   matches workflow name alone. Test two versions with overlapping states,
   separate their counts and selections, and show version in the heading.
   Indicate partial data at the dashboard cap. Distinguish time in state
   from review wait and label estimates that fall back to last update.
2. **Simplify the first view.** Keep Overview for triage and Dashboard for
   tracing work. Offer a focused layout alongside existing saved layouts.
   Keep one labelled tab row for Flow, Tasks, Metrics and Reports. Open Run
   from a task. Keep search available and move Reset layout into a menu.
   Fold Explorer into a scope picker with saved views. Retain the graph's
   return paths and zoom controls. Expose the legend through Help.
3. **Show detail on demand.** Select a step to see its tasks, then a task
   for the blocker, responsible person if known, next action and evidence.
   Back restores the step, scroll and focus. Keep Activity visible with
   live or disconnected status and access to Events, Audit and Findings.
   Allow pinning on desktop. On narrow screens show one view at a time
   with a readable step list and optional map.

## Coordinated release check

Use one disposable repo. Record a review request and later note in Rig,
forward through Relay, check HQ history and the UI for the same task,
revision, reviewer and wait. Disconnect and reconnect, checking for gaps
or duplicates. Rehearse with the previous supported versions before
deciding which components need changes. Update rig-site navigation and
screenshots once the UI settles.

Check direct links, custom layouts, keyboard and reduced motion, phone
width, zoom and live updates during selection. Keep the existing home
pilot decision separate. [Human validation](2026-12-12-attention-rollout.md)
is still pending.
