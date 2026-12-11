# Stage 3 · What the queue can tell a reviewer

11 December 2026 · [Delivery plan](2026-12-11-attention-first-plan.md)

**Ship the recorded facts first.** A reviewer can inspect findings, see what was reported against a revision and tell when a recorded transition happened. Named requests, current evidence freshness and permission to advance need separate decisions from upstream.

This audit used the local Rig checkout at `1c5e787`, HQ at `4e9f795`, and the Go module versions they pin. It did not query a production deployment.

## Local implementation after the audit

HQ now uses rig-eventlog v0.3.0. After upgrading all writers, run `rig-hq admin reproject` once to recover previously skipped records. No schema migration is required.

- Task summaries and details expose nullable `stateEnteredAt` from accepted creation and transition rows in fold order. The queue uses this timestamp for **Entered**. Older servers retain **Updated** in the list and the guarded history fallback in detail.
- Task detail exposes `task.evals` in log order. The queue combines these with raw records by evaluation ID and preserves event IDs for evidence links. This works even if a history page fails.
- The queue shows the author and time of a recorded `task.claim` and refreshes detail on claim changes. The holder stays out of the display. Reviewer identity, review wait start and evidence freshness still need authoritative inputs.

## Findings at the audited revisions

| Question | Source and conclusion | Queue behaviour |
| --- | --- | --- |
| Who acts next? | HQ `internal/tasksapi/tasksapi.go` exposes contributors. Rig `internal/situation/situation.go` can also inspect a local claim. Neither establishes who was asked to review. Notices are advisory. | Keep contributor names separate. Only a viewer-specific HQ decision can populate **Waiting on me**. |
| When did the task enter this state? | HQ `internal/projection/projection.go` records state changes. The task events route returns raw events in sequence and ID order. A comment can change the update timestamp without a transition. | Show **Entered** from the latest matching transition on a successful, untruncated read with no reported skipped events. A separate review request needs its own start time. |
| Which findings matter? | HQ counts open P1 and P2 findings. Rig checks the workflow's configured blocking severities. HQ's summary additionally excludes stopped and configured final states from its blocked bucket. | Sort open P1 and P2 first. Keep **Blocking findings** distinct from a decision that a task is blocked. Show the recorded path and SHA when supplied. |
| Did the current revision pass? | Rig `docs/workflows.md` and `internal/situation/situation.go` use the branch head, declared stages, verdict rules, criteria, skips and other local facts. HQ exposes a recorded state SHA, which can differ from the current branch head. | Show historical evaluations, including superseded records, with the revision, actor, time and evidence references. Render references as text. Never infer freshness or a permitted transition. |
| Is the task running or stalled? | HQ `internal/orgapi/orgapi.go` uses 72 hours without an update for stale work and three rounds for its round flag. Each bucket returns at most 50 examples. The team summary cannot reliably classify every filtered task. | No inferred worker status or stale-check badges. Keep Overview dependent on a scoped aggregate read. |

**Version mismatch matters.** Rig pins `rig-eventlog v0.3.0`, which knows evaluation and claim events. The audited HQ revision pins `v0.2.0`, which skips these kinds during folding. Its ingest path can store unknown kinds, and task history returns raw records. An evaluation can therefore be visible in history while the folded task reports skipped events. The UI warns about this, retains the record and suppresses uncertain state age. Upgrading the dependency alone would still leave branch-head freshness and human assignment unresolved.

## Proposed read for discussion with HQ

The [prototype](../../src/features/queue/attention.ts) accepts an optional versioned `attention` object on a task summary and detail. This is a mock contract, absent in the audited HQ. No additional HTTP route, permission or write is required to exercise it.

```json
{
  "attention": {
    "v": 1,
    "state": "reviewed",
    "status": "waiting",
    "reason": "Acceptance requested",
    "waitingOn": "Sam",
    "waitingOnViewer": true,
    "waitingSince": "2026-12-11T08:30:00Z",
    "head": "abc123",
    "next": "Record acceptance for abc123",
    "evidenceEventId": "event-test"
  }
}
```

- HQ owns the primary status, reason and viewer match. The UI groups `waiting` and `blocked` into **Needs attention**. A task may also appear in **Waiting on me**. Each filter counts the task once.
- `waitingOn`, `waitingSince`, `head`, `next` and `evidenceEventId` are optional. The evidence ID selects an event within the same repo and task. No match means unavailable. The UI never picks an unrelated report.
- Missing, invalid and state-mismatched decisions remain unknown. A team with partial coverage sees the number of unassessed tasks. Current HQ keeps the existing two queue choices on normal entry.
- Before production, agree on the source of a review assignment and cancellation, who reports the authoritative head and evaluated decision, and when that decision expires. Bind it to the task revision and workflow version. Return the assessment time, coverage and a stable snapshot identifier for paged results. Keep viewer-specific responses scoped to the authenticated caller, including caches.
- Reuse Rig's evaluation logic where the necessary facts exist. HQ should report an unavailable assessment when it lacks a current source. Avoid sending a complete local situation document, process identity or arbitrary private evidence to the browser.

## Reproducible checks

The [browser tests](../../e2e/attention.spec.ts) supply synthetic responses through Playwright with the repository's mock stack. Run `npm run test:e2e -- e2e/attention.spec.ts` after building the UI and server. They cover a recent comment, severity ordering, skipped events, new evaluation delivery, a named reviewer, a superseded pass, healthy work, missing coverage and keyboard focus on evidence. [Unit tests](../../src/features/queue/attention.test.ts) exercise malformed data, routing and overlapping categories.

The enhanced queue is a prototype. Its categories depend on the proposed data. Saved filters and navigation work locally. The live deployment, large-scale assessment pagination, reconnect behaviour against an authoritative assessment service and device accessibility still need validation.
