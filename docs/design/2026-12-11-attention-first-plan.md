# Attention-first delivery plan

Follow the [audit](2026-12-11-attention-first-audit.md) and keep the dashboard as the default until the new journey has been tested with users.

| Stage | Deliverable | Exit check |
| --- | --- | --- |
| 1 · Read-only queue | Opt-in Queue with blocking findings and all matching tasks. Carry dashboard filters, link directly to task findings and recorded transitions, restore focus on return. | At 320 and 1280 px, open a task with two blocking findings, identify its step, inspect evidence and return by keyboard. Distinguish no matches, no blockers and unavailable reads. |
| 2 · Workflow | Group by step within a workflow name and version. Add queue filter controls, saved views, parent links and a map drill-down. | Two definitions sharing a state name stay separate. A ten-child parent can be explored without losing queue position. |
| 3 · HQ decisions | Verify upstream contracts. Add mock cases for named reviewers, unknown responsibility, superseded evidence and unavailable assessments. Agree on a scoped paged read with reasons, wait start, revision and coverage before using live verdicts. | A comment does not reset a wait. No one mistakes a prior contributor for a reviewer or a prior pass for a current one. |
| 4 · Overview | Use HQ aggregates and cursor pages independently of dashboard bootstrap. Link each count to its exact queue. Handle reconnects and defer reordering while someone reads. | Counts reconcile across workflows and repos. Initial load fetches neither all tasks nor their histories. |
| 5 · Rollout | Run the audit walkthrough with developers and leads. Test large fixtures, keyboard, reduced motion, 400% zoom and iPhone VoiceOver. | Reviewers can identify the reason, next person when known and supporting evidence without the map. Only then consider changing home. |

Stage 1 uses the existing loaded task set and a manual refresh for finding counts. It cannot establish gate eligibility or organisation-wide completeness. Keep acknowledgement and other writes separate.

## Stage 1 handoff

Open **Queue** in the header or visit `/queue`. The default count is the number of matching tasks with at least one open blocking finding. **All tasks** includes completed work. Filter in the dashboard before opening Queue, or clear the inherited scope from the list. Use **Refresh** on the list to reread task summaries. Refresh on a task reloads that task and its history only.

The [queue browser tests](../../e2e/queue.spec.ts) supply two synthetic findings because the default mock has no open blockers. Run them with `npm run test:e2e -- e2e/queue.spec.ts` after building the app and server. The first implementation covers recorded transitions and task findings. Revision-specific check verdicts, a named next actor and reliable wait durations remain outside this slice.

## Stage 2 handoff

In **Queue**, select a workflow version or leave **All workflows** selected. Choose **Group by → Step** to split the list by workflow, version and step. Use **Filters and saved views** to narrow by team, repo, contributor or step. Multiple choices within one filter match any of those choices. Different filters apply together. Remove individual choices beside the list or clear the scope.

Saved views share the existing browser storage with Reports. Queue views retain the blocking/all choice, workflow, grouping and filters. Reports applies the same restrictions to counts and CSV exports. Applying an older dashboard view from the queue opens all tasks matching its filters. Use Reports to rename or delete views.

On a task, use the parent or child links to explore related work. **Task queue** returns to the originating list row. Browser Back follows each visited task individually. Child counts describe the children returned by the task detail read. A tracker inherited from a loaded parent is labelled “via parent task”.

**Open workflow map** requires a definition matching both the task's workflow name and version. The map uses the original graph layout with the current step outlined and recorded transitions highlighted. Arrival counts exclude creation and never imply permission to advance. Missing or partial history limits the highlighted path. Close the map or press Escape to return to the task. The original dashboard Flow view keeps its existing aggregate behaviour.

The [browser scenarios](../../e2e/queue.spec.ts) cover same-name workflow versions, saved view reload, missing definitions, mobile map focus and a ten-child parent. Named review assignments, check freshness and server-side roll-ups remain for stages 3 and 4.

## Stage 3 handoff

The [Rig and HQ audit](2026-12-11-attention-hq-audit.md) records the current read capabilities and the missing upstream decisions. Task details now prioritise open findings and show recorded state entry, reasons, revisions and historical evaluations where supported. The proposed reviewer, wait and freshness decisions are covered by mock scenarios only. The next dependency is agreement on the read contract and its authoritative inputs before building the organisation-wide roll-up.

## Stage 3 follow-up · 12 December

The first production source for **Needs attention** and **Waiting on me** is an explicit, revision-specific review request. Workflows opt in with a string field named `reviewRequest`. See the rig-hq README and `scripts/request-review` for the CLI and rollout. The reviewer is an HQ subject visible in the task log. Only HQ decides whether it matches the caller.

When requests are the only available assessments, the queue limits attention counts to requests and keeps **Blocking findings** separate. The task shows time since the request, the requested SHA, and the reported stage results with links to the recorded evidence. A subsequent evaluation invalidates the check summary. Re-request to capture new results. Cancellation, reassignment and step changes clear the earlier assignment.

The request records Rig's judgement at the time it was made. A live branch feed and authoritative workflow-wide blocking decisions are still outstanding. The other assessment types in the original proposal remain mock scenarios.

## Homelab pilot · t-memn

On 12 December, homelab was running build `review-7da646ee-0b0b2802` with HQ schema 15. The rig-ui relay targets `https://rig.local` and the repo is mapped to team `homelab`. The UI is at [the rig-ui queue](https://rig-ui.local/queue?repo=github.com%2FAindriuB%2Frig-ui&queue=all).

For a pilot with shared kit-loop v6, run the sibling HQ helper from this checkout. Replace HQ_SUBJECT with the intended reviewer's exact, shareable HQ subject. The identifier is visible in task history even after cancellation.

    ../rig-hq/scripts/request-review --with-review-field t-memn HQ_SUBJECT
    ../rig-hq/scripts/request-review --with-review-field t-memn --cancel

The helper temporarily adds a string field to the effective workflow for one invocation. It reads the configured task branch, here `task/review-request-rollout`. Confirm the SHA with `rig task situation t-memn --offline --json` before requesting review. A new request replaces an earlier one. The UI shows the requested revision and the reported checks as of that request.

## Branch freshness · t-jbss

For revision-specific requests the queue and task detail show whether the requested SHA matches the local task branch tip reported by the requesting relay. A changed branch keeps the reviewer and the original evidence visible. The match describes the revision only. A matching tip does not grant permission to advance.

HQ migration 0016 and a relay running with `--review-heads` are required for live observations. Reproject older requests after upgrading HQ so their field event IDs are available. With a two-second relay loop, allow approximately 30 seconds for a sample and another 20 seconds for a visible review to refresh. No task history fetch is needed for these polls. Reports expire after 90 seconds. Missing or inconsistent reports and older HQ versions show **Branch freshness unknown**.

The integration test `TestReviewBranchMove` in rig-hq exercises two Git commits and a single request through Rig, the relay and PostgreSQL. The browser test in `e2e/attention.spec.ts` advances the clock through a changed tip and expiry while keeping the original result reachable.

### Workflow guidance (t-ha5a)

With HQ migration 0017 and `rig-relay run --workflow-checks`, the queue
shows the current workflow action and the role Rig expects to act. **Needs
attention** includes human steps and tasks with blocked moves alongside
explicit requests. **Waiting on me** still requires an explicit viewer match.

**Blocked steps** counts tasks with at least one blocked move. A task may
still have a way back to changes. The row names the first blocked destination,
reason and suggested action. Open the task for all reported blockers.
**Blocking findings** is an independent count of tasks with open blocking
findings.

An agent step describes the workflow. It cannot confirm that an agent is
running. Unchecked gates remain partial. Checks expire after 90 seconds or
on a new task event. The queue refreshes observations every 30 seconds when
it has seen guidance, and the task view polls every 20 seconds. Refresh the
queue once after enabling the first relay.

## Stage 4 · Overview (t-mwq5)

Open **Overview** from the dashboard or queue, or visit `/overview`. The
dashboard remains the home page. Team, repository, contributor, step and
workflow scope travel with the link. Each count opens a filtered page.
Workflows are grouped by name and version. The first affected task and oldest
explicit request are shown when available. Counts overlap, so a task with both
a review request and a blocked move appears once in **Needs attention**.

HQ reads counts and a page in one repeatable-read transaction. The first
request loads 40 summaries and the workflow counts. **Load more** follows
the cursor without the dashboard's 5,000-task ceiling. Opening a task fetches
its evidence and workflow definition on demand. Go back to return to the
same row. A reconnect or a 30-second check can surface **Show updates**.
Applying updates restarts paging so results from different revisions stay
separate. Expired guidance is marked unavailable until a fresh read.
