# Attention-first rollout decision · 12 December 2026

**Keep the dashboard at home.** Offer [Overview](https://rig-ui.local/overview)
as an opt-in entry point. The automated checks below support a pilot. We have
no developer, lead or iPhone VoiceOver observations yet. Keep Rig task
`t-gwqj` open until those results are recorded and the decision is revisited.

## What we exercised

| Scenario | Evidence |
| --- | --- |
| First read | A generated set of 600 tasks across five repositories, two workflow versions and two contributors returned 40 rows initially. No task history was requested before opening a task. |
| Ownership and evidence | One explicit request named Sam. Other tasks listed Sam as a contributor. Only the request showed a wait. A recent note left the two-hour wait intact. The UI flagged the changed branch and keyboard navigation reached the recorded pass and report reference for the older revision with the map closed. |
| Reconnect | A simulated online event refreshed an open task after its blocker and review request cleared. The first run exposed a missing status message. The fix keeps detail open and announces the change when a complete check confirms it. Back restores the row. Applying updates focuses the next surviving row on the refreshed page, or the results heading if none survives. |
| Reflow | The same sequence ran with reduced motion at 320 CSS pixels and in Chrome for Testing with 400% browser zoom. The latter measured 1280 outer pixels, 320 inner CSS pixels and a device pixel ratio of four. The list and evidence view fit horizontally. The evidence check observed no active animations. |
| Coverage | Missing assessments have a separate link. An empty scope offers filter recovery. Existing tests also cover ten children and returning to a later page. The earlier HQ PostgreSQL test read task 5,001 after the dashboard limit. |

Run the [rollout tests](../../e2e/rollout.spec.ts) after `npm run build`.
Set `E2E_ZOOM_CHROME` to a full Chrome for Testing executable to include
the zoom case. The zoom test uses a disposable profile. Without that variable
the test is skipped. These are scripted checks with mock data. Reading a
report reference does not establish that the referenced file is accessible.

## Moderated walkthrough still required

Use the [audit prompts](2026-12-11-attention-first-audit.md#walkthrough-to-run-before-rollout)
without demonstrating the controls. Run separately with a developer and a
lead. Start from the [rig-ui scope](https://rig-ui.local/overview?repo=github.com%2FAindriuB%2Frig-ui).
Use a controlled test project for scenarios absent from live data, especially
the superseded pass and a task resolving during reconnect. Avoid changing
real review assignments for a demo.

On an iPhone in Safari with VoiceOver enabled, navigate by headings and
links, then swipe through a row. Check that the selected scope, workflow
version, count, blocked move and explicit reviewer are understandable.
Open evidence, return, and apply updates. Record what VoiceOver speaks
and where focus lands. A desktop accessibility tree cannot confirm this.

| Session | First action and wrong turns | Correct blocker, person or unknown, next action and revision without map | Evidence opened and return focus | Outcome |
| --- | --- | --- | --- | --- |
| Developer | Pending | Pending | Pending | Pending |
| Lead | Pending | Pending | Pending | Pending |
| iPhone Safari + VoiceOver, record iOS version | Pending | Pending | Pending | Pending |

Record whether an empty filtered view or incomplete assessment was mistaken
for a clear queue. Revisit home only after the walkthrough supports the
change and any accessibility blockers have been resolved.

## Homelab pilot update · t-58dp

Andrew chose to try Overview as the starting page on homelab. Build the
homelab UI with `--build-arg VITE_OVERVIEW_HOME=1`. A fresh visit to
`/` opens Overview. The dashboard remains available at `/dashboard` and
the Dashboard link. Existing root URLs with filters still open the dashboard.
Queue, report and task links keep their routes.

Other builds retain the dashboard at home. Rebuild without the argument
to end the pilot. The human walkthrough and iPhone checks above remain open.
