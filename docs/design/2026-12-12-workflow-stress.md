# Can someone find one task in 100 states?

[Accepted workflow design · Adaptive detail](2026-12-12-workflow-lod.md)

Open the [workflow study](mockups/workflow-study.html), choose **Try 100 states**
and switch Compact layout off and on. Both versions use the same synthetic work.
The compact view sorts occupied states by oldest task, pages ten states at a
time, and previews five tasks per state. It retains all transitions in
Connections and shows newest visits first in the task history.

## Rehearse the design

1. Ask a participant to find the billing export waiting on Sam among Cyd's
   contributions. Observe their first action, wrong turns and time to answer.
   Confirm that they distinguish the contributor from the requested reviewer.
2. Ask what happened before the current state. The answer key is t-709 in
   s85, with 12 returns from s84 to s81. The 134 visits include 48 repeat
   visits. Those visits alone do not establish failure.
3. Find the busiest state and inspect a task outside the preview. Dispatch
   has 185 tasks. Compare its incoming and outgoing options in Connections.
4. Find an empty terminal state and determine whether any task reached it.
   Zero current tasks cannot establish zero past visits.
5. Repeat with keyboard and at phone width. Record whether closing detail
   restores focus. Counterbalance which design each participant sees first.

## Local Chromium observations

The [rehearsal](../../e2e/workflow-stress.spec.ts) compares a chain with a
100-state graph containing 216 directed transitions, two terminal states,
short cycles, long returns and a busy dispatch state. The built dashboard
receives mock tasks and graph responses. The study is a separate HTML
prototype. The initial prototype expands dispatch. The compact version
starts collapsed and sorts by age. Heights below are viewport multiples
for the initial page, including its controls. Paging reduces the amount
shown. It does not reduce the total work or prove a faster human lookup.

| Window | Stages original → compact | Board original → compact | Connections original → compact | Fully visible map names after search limit |
| --- | --- | --- | --- | --- |
| 1440 × 900 | 20.9 → 1.2 | 58.1 → 3.5 | 16.7 → 2.1 | 15 |
| 1024 × 768 | 24.5 → 1.4 | 68.1 → 4.2 | 23.5 → 2.6 | 11 |
| 390 × 844 | 32.1 → 2.0 | 132.2 → 11.2 | 26.3 → 5.0 | 0 |
| 320 × 760 | 35.7 → 2.2 | 146.8 → 12.5 | 29.2 → 5.6 | 0 |

The original chain rendered within 192 ms in one run. The branching graph
missed the five-second assertion twice. The local layout experiment caps
the search for the longest path at 20,000 edge examinations. The same
branching graph reached all 100 rows and the expected dispatch count in
281 ms in one run. These are elapsed browser checks, including reload and
assertion polling, not a performance guarantee. The chosen path may be
shorter than the true longest path. State and edge data remain intact.
One long name overlaps its count. At phone widths the dock leaves only
100–146 pixels of canvas. Both issues remain open.

## Repeat and extend

With UI and server dependencies installed, build both and run
`npm run test:e2e -- e2e/workflow-stress.spec.ts`. Use a Chromium install
compatible with the project. Test the next iteration against a sparse
workflow, a disconnected definition, a self-loop, multiple versions and
a live event burst while inspecting a later page. Check for dropped or
duplicate tasks, changes in focus and unexpected reordering. Keep the
selected task stable when the sort order changes. Collect repeated timings
and real phone observations before setting a performance threshold.
