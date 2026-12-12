# Facilitator guide for t-gwqj

Allow about 15 minutes each for a developer and a lead, separately.
Run a third session on a real iPhone with Safari and VoiceOver. Keep
this guide and the terminal out of view. Read one [prompt](prompts.md)
at a time. Give no hints or demonstrations. Record uncertainty, assistance
and wrong turns before moving on.

## Prepare

From rig-ui with Node 24 and dependencies installed, run `npm run walkthrough`.
Open the first printed URL in a fresh private window. This builds the UI and
serves only Overview, sample data and a practice report. It does not connect
to HQ. There is one shared scenario per process. Use Ctrl+C to stop it.

For iPhone, restart with the Mac’s private Wi-Fi IPv4 address, for example
`npm run walkthrough -- 192.168.1.23`. Use the printed URL in Safari on
the same trusted Wi-Fi. This makes the unauthenticated practice page
available on that network over HTTP. Stop it after the session.

Copy [observations.csv](observations.csv) outside the repo. Use a session
code, role, date, build commit, browser and OS version. Keep observations
anonymous. Type `reset` and press Enter before each session, then reopen
the start URL. Only the facilitator enters commands.

## What to watch for

1. **Ownership.** Only Verify new checkout (T1, delivery v2) explicitly
   waits on Sam. Sam last updated Change 0 but has no request there.
   Approval is blocked by missing code review. Look for an independent
   explanation of the required code review and the new review request
   following the branch change. Record if the map was opened before answering.
2. **Evidence.** Tests passed on the revision beginning `aaaa`. No verdict
   covers the latest tip beginning `bbbb`. Watch whether the reviewer reaches
   the evaluation and can open its report. The UI displays a text path.
   The file exists at `/reports/checkout.txt` on this server. Don't supply
   the URL during the attempt. Record any manual navigation separately.
3. **Wait.** The review began two hours before reset. Ada's note is recent.
   Give the note as context because Overview may omit note history.
4. **Recovery.** With checkout detail open, set the browser offline using
   developer tools or briefly disconnect the test phone from Wi-Fi. Enter
   `resolve` in the terminal and reconnect. Keep the tab visible for up to
   30 seconds. If offline testing is unavailable, use `resolve` and label
   the result polling only. Look for “No longer needs attention” with
   detail still open. Back should restore the selected row, scroll and
   pilot filter. Show updates should focus Change 0. Record each focus stop.
5. **Coverage.** Enter `reset`. Give the three later URLs printed by the
   terminal in order. Repeat the last prompt without naming the cases.
   The empty repo filter hides other work. Clearing filters reveals it.
   The pilot shows 40 of 600 attention items. The archive has zero confirmed
   matches and one unassessed task. Ask what remains unknown in each case.

On iPhone, enable VoiceOver before starting. Use the headings and links
rotor, swipe through a row and activate the result. Record the actual
spoken scope, workflow version, count, blocked move, person, evidence,
change announcement and focus after returning and applying updates.
Record skipped actions as untested.

## Afterward

Summarise independent, assisted, blocked and untested attempts in the
[rollout record](../2026-12-12-attention-rollout.md). Flag mistaken
ownership, treating an older pass as current, false clearance and lost
focus for follow-up. Keep the pilot limited until both roles can explain
the blocker and evidence without the map and accessibility blockers are
resolved. Record the decision and remaining issues in Rig.
