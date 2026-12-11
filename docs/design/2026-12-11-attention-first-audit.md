# Attention-first redesign audit

11 December 2026 · [Original proposal](2026-12-10-attention-first-redesign.md) · Dashboard at `da8ddf1`

Keep Overview → Workflow → Task. **Make the first useful click a task.** A lead scanning several workflows needs the roll-up. A developer following up one review should be able to skip it. Both should see the same explanation when they reach the task.

## What happens today

I built the app and opened it through the real UI server with the repository's mock issuer and mock HQ in headless Chromium. These observations cover the default layout with 20 fixture tasks at 1280 × 800 and 320 × 800 CSS pixels. They are measurements and a walkthrough, not user research.

| Starting point | Observed behaviour | Design consequence |
| --- | --- | --- |
| Home | Flow showed 16 in progress and one of 20 in a fix loop. It explained paths and counts but gave no task title to follow up directly. | Keep these measures on the map. A repeat visit alone is no reason to interrupt someone. |
| Tasks | The list started with merged tasks. The 13-column table occupied 1007 px inside a 696 px panel at desktop width. At 320 px the panel was 100 px wide and Flow needed 383 px. | Keep the detailed table for comparison and CSV. Give triage the full content width even on desktop. |
| Filtered Tasks | Opening `/tasks?dev=ada&state=missing` showed “all repos”, “0 tasks”, column headings and Export CSV. Explorer offered Clear filters. The result area didn't explain the state filter. | Put active constraints and recovery beside the result, including when Explorer is closed. |
| Direct task link | At `/run/rig-ui/t-0020` both Run and Inspector showed title, state and findings count. The empty history area had no explanation. At 320 px Run had 72 px inside its padding. | Give the task one heading and one status summary. Let history report its own loading, empty and failure states. |

## Decisions for the next prototype

### 1. Give each task one place in the queue

The draft describes both a queue and a board. Use one **Queue** with a **Group by step** option. Start with **Needs attention** and a visible **All tasks** alternative. Retain the same filters, task links and reason text in both groupings. Keep **Map** secondary. Test these synthetic examples side by side.

```text
Delivery v3                rig-ui ×    Clear filters
Needs attention (2)    All tasks (12)    Group by step

#45  Export retry                              In review
Tests cover abc123. Current revision is def456.
Next step unknown · View test report

#42  SDK upgrade                               In review
Waiting for acceptance from Sam · 6h
View review request
```

- Make the title a real task link. Give supporting links specific names. Keep the queue usable without opening an evidence link.
- Count distinct repo/task pairs. If #45 also needs review, show both reasons on its detail page. Use HQ's primary reason for the row and display “1 more reason”. An Overview total of two must still open two tasks. Label independent, overlapping counts if HQ cannot designate a primary reason.
- Within each priority group, put the oldest confirmed waits first, then unknown waits with a stable repo/ID tie-break. Separate **Waiting since** from **In this step since**. A request made six hours ago can be inside a two-day review.
- On Overview, make the workflow name open its queue and each nonzero count open the matching subset. Include a direct link to the first affected task. Avoid routing a single-task lookup through a workflow picker.

### 2. Tell the truth about responsibility and time

The existing [selectors](../../src/state/selectors.ts) use the last actor or last listed developer for Owner and fall back to the task update timestamp for state entry. [Inspector](../../src/features/inspector/index.tsx) and [Tasks](../../src/features/reports/csv.ts) expose these values. Carrying these labels into the new queue could send someone to the wrong colleague or hide a long wait after a recent comment.

| Available evidence | Safe wording |
| --- | --- |
| Last event actor, or only a developer list | “Last activity by Ada” or “Developers · Ada, Ben”. Keep “Reviewer unknown” when only the role is known. |
| Only the update timestamp | “Updated 12 min ago”. Exclude from oldest-wait calculations. |
| Two open blocking findings | “2 open blocking findings” linked to Findings. Count as one affected task. Reserve “Cannot advance” for an explicit HQ decision. |
| Historical test pass on abc123 | “Passed on abc123”. Show a superseding revision and freshness verdict only when supported. A stale task in Summary is insufficient evidence of an expired check. |
| No returned events after a successful history request | “No recorded events for this task.” Keep current state visible. On failure show “History unavailable” and Retry. |

Make the task header answer the next question with a read-only link such as **View blocking finding**. Show who can act separately from what the viewer can do. When the latest transition and current snapshot disagree, label the last recorded event and refresh the snapshot. Never draw a transition to fill the gap.

### 3. Make returning as easy as opening

Today [Tasks](../../src/features/reports/index.tsx) selects Inspector, while [Events](../../src/features/events/EventRow.tsx) and [search](../../src/features/palette/index.tsx) open Run. Converge these entry points on **Task details** using the existing [Run URL](../../src/shell/routes.ts). Keep the palette available for known IDs and tickets.

- Preserve scope, workflow version, reason, grouping and sort in the queue URL. Restore scroll and focus by task key on Back. Give a direct-link visitor a **View workflow** link when there is no queue history.
- If a selected task resolves, keep it open with “No longer needs attention”. On return, focus the next surviving row or the queue heading. Offer **Show 3 updates** for pending reordering. Refresh safety-relevant status immediately.
- Show a removable chip for every active filter. Call a developer filter **Involving Ada**. Only offer **Waiting on me** with confirmed identity and assignment. Reuse saved views for repeat visits.
- Keep parent and child navigation in the task page. If a parent has ten children and two need attention, link **2 of 10 need attention** to those children when coverage is complete. A parent summary alone must not add another affected task.

### 4. Give zero a precise meaning

| Condition | Result and recovery |
| --- | --- |
| Complete, current, 12 tasks in scope, none affected | “No tasks need attention · View all 12” |
| No tasks match active filters | “No tasks match Ada + In review · Clear filters” |
| Tasks exist but some assessments are missing | “2 confirmed · 4 tasks could not be assessed · Retry” |
| Connection lost after a successful read | “Last confirmed 12:41 · Reconnecting”. Keep the snapshot and selection. |
| No usable first read | “Couldn’t load attention data · Retry”. Keep search and other available views accessible where possible. |

## What can ship on current reads?

1. **Start with a narrow, honest queue.** Use [TaskSummary](../../src/api/types.ts) to filter loaded tasks by open blocking findings, show step and title, and open the relevant findings. Call this “Blocking findings in loaded tasks”. Reuse task links, tracker links and [Run's history handling](../../src/features/run/useRun.ts) for gaps, retries and partial pages. Mock named reviews and evidence verdicts separately.
2. **Check coverage before rolling up.** [Bootstrap](../../src/state/bootstrap.ts) requests pages of 200 up to 5,000 tasks and drops any remaining cursor. The initial browser trace requested tasks and workflows but no task history or summary. The [client](../../src/api/client.ts) supports team Summary, whose typed buckets lack workflow, reviewer and wait start. Do not filter bucket samples into global counts. Keep Overview independent of the full dashboard bootstrap.
3. **Request only the missing facts from HQ.** Verify upstream support first. For Overview, ask for scoped counts by workflow name and version, an affected task link, oldest confirmed wait, snapshot time and coverage. For the matching paged queue, ask for task keys, reasons, responsible role/person when known, state entry and wait start. Fetch revision-specific evidence references and any eligibility explanation on Task. Apply the same filters and snapshot to counts and rows.
4. **Check workflow identity before reuse.** [Flow](../../src/features/flow/index.tsx) matches by name and the shared selectors pool final state names across workflows. Test two definitions where “reviewed” ends one and remains active in the other. If a matching definition is missing, keep the task accessible and say the map is unavailable.

## Walkthrough to run before rollout

Give a reviewer the following prompts without explaining the controls. Record the first click, wrong turns and whether the answer was correct without the map.

1. “Sam is away. Which tasks are waiting on Sam?” Include a task Sam last touched but doesn't own.
2. “Did the latest revision pass?” Include a historical pass and a newer revision with no verdict. Ask the reviewer to open the supporting report.
3. “A note arrived just now. How long has review been waiting?” Verify the wait stays unchanged.
4. “Return to the next item.” Resolve the selected task during reconnect. Check the filter, scroll position and keyboard focus.
5. “Is this queue clear?” Repeat with a hidden-by-filter task, an incomplete page and an unavailable assessment.

Repeat with the proposal's large fixtures, keyboard, reduced motion, 400% desktop zoom and iPhone VoiceOver. These checks and live HQ behaviour remain unverified. A narrow Chromium viewport covers layout only.
