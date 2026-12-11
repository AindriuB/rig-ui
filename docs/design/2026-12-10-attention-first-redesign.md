# Rig UI: attention-first redesign

Status: proposal, not implementation.

## Goal

A developer or team lead should open Rig UI and know what needs attention, why, and who can act. Keep the existing graph for investigation rather than making it the first thing everyone has to interpret.

## Three views

### 1. Overview: what needs attention across workflows?

Start with a sortable list, one row per workflow within the selected team or organisation. Prioritise blocked work and work waiting for a person. Keep a direct link to each affected task. Reuse team, repo and developer filters where they help. Show the data timestamp, and distinguish "nothing needs attention" from "data unavailable."

```text
Overview  [All teams] [All repos]                     Updated 12:41
Workflow       Blocked   Waiting for review   Oldest waiting
Delivery           2              3                   2d 4h   >
Discovery          0              1                      6h   >
```

### 2. Workflow: where is work piling up?

Lead with the queue: task, current step, owner or waiting-on, and how long it has been there. Keep the existing graph as a toggle for understanding paths, loops and alternate branches. Do not combine unrelated workflow definitions into one diagram.

```text
Delivery  [Queue] [Graph]
Needs attention
#42 SDK upgrade   In review   Waiting for acceptance   2d 4h  >
#45 Export retry  In review   Evidence stale              3h  >
```

### 3. Task: what happened, and what can happen next?

Start with current state, who or what it is waiting on, and the next step or reason it cannot advance. Below that, show the path this task actually took, including retries, transitions and links to the evidence on the relevant revision. Show possible branches separately and only when useful. Never imply that a possible transition is available to this viewer right now.

```text
Delivery / #42 SDK upgrade                        In review
Waiting on: acceptance reviewer
Checks: tests passed on abc123; acceptance verdict missing
Next: record acceptance for abc123 before this task can advance

Actual path
  Planned > Implementing > In review
  12:10 Test report passed on abc123 [Evidence]
  12:12 Review requested [Event]
```

Figures, people and revisions above are synthetic.

## Show the state, the history and the rules separately

Keep the existing workflow graph. Give each view one question so people do not have to read the graph to decide where to look.

| View | Question | Design |
| --- | --- | --- |
| Workflow board | Where is work now? | Group tasks by current state. Make blocked items and human reviews easy to find, with time in state and the next responsible person or role where known. Use columns if there is room; stack groups on a phone. Keep the cross-workflow Overview exception-first. |
| Task timeline | How did this task get here? | Show the actual transitions, retries and evidence in a vertical timeline. Label automated work and human gates in text. Distinguish queued from running only when HQ has that evidence. Animate a confirmed transition once, only on the selected task, and respect reduced motion. |
| Workflow map | What routes are possible? | Keep the current graph as an optional full-screen drill-down, not a required pane. Highlight the selected task's recorded path and dim unused branches without hiding them. A possible edge never implies this viewer can take it or that a gate is satisfied. On mobile, open the map without the Explorer, Inspector or Events panes; return to the same selection when it closes. |

### Jira story and Rig task tree

For the single-repo prototype, link one parent Rig task to the Jira story and keep the finer-grained children in Rig by default. Show the issue once above the parent's child list. On an individual child, use a small `PROJ-10 · via parent task` reference when the parent is visible, not a badge repeated on every board row. If a team wants Jira subtasks, use Rig's explicit tracker push rather than creating them from the UI by default. Cross-repo grouping is out of this slice.

## What HQ should own

Separate three things: the workflow definition (possible paths), the event history (the path taken), and current eligibility (permissions, gates and evidence freshness). The UI can group and display these, but must not infer that a transition is allowed from an arrow or a green badge. Check which existing APIs provide enough information; if HQ cannot explain why a transition is unavailable, show that honestly and design the smallest missing read response. Do not invent a second policy engine in the browser.

Keep notifications separate from the task audit trail. The first write slice can be a scoped notice inbox with explicit acknowledgement. HQ already owns acknowledgement; Rig UI's proxy is read-only today. Prototype against the existing mock HQ, then allowlist the narrow write in the existing UI server and let HQ enforce scope and notice visibility. No new service, broad write proxy or team administration in this slice. Loading a notice does not acknowledge it.

## First prototype

1. Prototype the Workflow board to Task timeline path first. Keep the current map as a drill-down and defer a graph picker. Roll the same cases up into Overview.
2. Mock three cases: healthy progress, waiting on a named person, and evidence made stale by a newer revision. Add one unavailable-data variant so an outage never looks like a clear queue.
3. Give someone the screens without explaining the graph. They should be able to say which task needs attention, why, who acts next, and what evidence supports that answer. Then give them the graph only if they need to understand the path.

## Mobile, accessibility and scale

Treat these as acceptance criteria for the Task prototype and carry them into Workflow and Overview.

- **Mobile first.** At 320 CSS px, keep the core Task path in one column without horizontal scrolling: state, blocker, owner and next step first; vertical event timeline and evidence below. On Overview, use compact exception-first workflow rows that stack on narrow screens. Keep the graph optional on every viewport; the text view must carry the same information. No hover-only or drag-only controls. Aim for 44 × 44 CSS px for primary touch targets.
- **Accessibility.** Target [WCAG 2.2 AA](https://www.w3.org/TR/2023/REC-WCAG22-20231005/). Use semantic headings and controls, visible keyboard focus that isn't covered by sticky UI, readable contrast, and text labels for status and evidence freshness. Make details keyboard accessible, restore focus when closing them, and announce meaningful updates without reading out every incoming event or stealing focus.
- **Motion is optional.** Animate a confirmed HQ transition once, in the selected Task view only. Label the difference between automated work, work queued or stalled, and a human gate (for example, “Waiting for acceptance review · Sam”). No looping indicators or animation based on guessed progress. Respect `prefers-reduced-motion`; the same labels, state and timeline must remain clear with motion off.
- **Scale by showing less, not squeezing more in.** Use server-side filters and cursor pagination where available; identify missing HQ capabilities rather than loading every task to calculate org-wide counts. Fetch history and render the graph on demand. Live updates must not reset filters or scroll, steal focus, or reorder a row someone is interacting with. Keep stale or unavailable data visibly distinct from an empty queue.
- **Prove it.** Use fixtures with hundreds of tasks across multiple repos, workflows and developers, including a parent with ten child tasks. Check 320 CSS px, 400% desktop zoom at a 1280 CSS px starting viewport, iPhone Safari with VoiceOver, keyboard-only navigation, and reduced motion. In each mode, a reviewer should identify the blocker, owner and next step without opening the graph, then reach the relevant evidence. Confirm the first Overview page does not load every task or its history; exercise reconnection without losing the selected task.

No change to the live dashboard, permissions or API is part of this proposal.
