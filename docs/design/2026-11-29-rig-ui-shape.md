# rig-ui: agreed product shape

Date: 2026-11-29. Source: a design conversation with Andrew. Decisions marked
"(Andrew)" were made by him in that conversation. This document is the input to
`/plan rig-ui v1`; the planner has not seen the chat.

Background: rig is a CLI that tracks an AI-assisted dev loop as task events per
repo. rig-hq (github.com/AindriuB/rig-hq, v0.2.0) is a read-only Go REST API on
Postgres that collects those events from developers through rig-relay. Its
contract is `rig-hq/docs/openapi.json`. The homelab runs it at https://rig.local
behind Caddy, with sign-in through the homelab OIDC server auth.local (realm
`rig-hq`).

## Product split

rig-ui is the team dashboard and is built now (Andrew). It reads rig-hq's REST
API and its live event stream (SSE) only, and never writes.

A desktop developer app is a separate, later product (Andrew): local rig store,
offline use, notifications, possibly wrapping rig-ui with Tauri or Wails. It is
out of scope here.

## Audience and success

The audience is leads and the team (Andrew). Success means a lead opens
rig.local, sees work moving through the workflow live, clicks into any task, and
can answer "what changed, who changed it, when".

## Portal: option (c)

The portal opens on team flow (Andrew): the workflow's states as nodes with
count and oldest wait, edges weighted by traffic, fix loops drawn dashed, and
tokens animating along edges as events arrive.

Clicking a task zooms into a CI-style run graph of that task: one box per stay
in a state, with duration, round and fix-loop connectors, and the current stage
glowing. Build team flow first, then the run graph.

## Workflow graph source: option (b)

Add a new rig-hq endpoint, `GET /v1/workflows`, in rig-hq 0.3.0 (Andrew). It is
computed server-side from the existing `task_transitions` table, plus the
`final_states` config. Per workflow it returns the observed states, the edges
with traffic counts, which states are final, and the current count per state.

Limitation: states and edges that no task has used are missing.

Later upgrade, option (c): rig-relay ships the declared workflow definition so
unused edges appear, with no change to the endpoint's shape.

This endpoint is rig-hq work, so it is tracked in rig-hq's plan, not here.

## Auth: option (b), a backend-for-frontend

The rig-ui container runs a small TypeScript (Node) server alongside the built
app (Andrew). It:

- does the OIDC authorization-code + PKCE login with auth.local server-side,
  because auth.local's token endpoint sends no CORS headers (checked 2026-11-29);
- keeps tokens server-side and gives the browser only an httpOnly session cookie;
- proxies `/api/*` to rig-hq, adding the bearer token;
- refreshes tokens with auth.local's rotating 30-day refresh tokens.

This also lets native `EventSource` work, since rig-hq only reads
`Authorization: Bearer` and never a query string or cookie.

Suggested library: openid-client. auth.local needs a new public or confidential
web client for rig-ui.

## Hosting

Same origin behind Caddy at rig.local (Andrew), so rig-hq needs no CORS.

## Stack: option (a)

TypeScript, React and Vite (Andrew), with:

- Dockview for the IDE-style docking panes (tabs, splits, drag-to-dock,
  persisted layout);
- React Flow (xyflow) for the workflow graph, with ELK auto-layout;
- a light SVG/canvas token layer for the animation, upgradable to canvas later;
- a small chart library for metrics.

## Layout

IDE-like, with the animated flowchart in a central portal and events in their
own division (Andrew). From the mockup `docs/design/mockups/2026-11-29-layout.html`:

- a title bar with realm/scope breadcrumb, a ⌘K "go to task, repo or developer"
  box and the user;
- an activity bar: Flow, Metrics, Tasks, Audit, Reports;
- an explorer: teams then repos with open counts, saved views, and
  click-to-filter;
- the central portal with tabs: Flow, Metrics, Run;
- an inspector on the right: a selected state's tasks sorted by longest wait, or
  a selected task's details;
- a bottom events pane with tabs Events, Audit and Findings, colour-coded by
  kind, where clicking a row opens that task's run;
- a status bar with stream state, cursor and server version.

Dark-first, with a light theme. Respect prefers-reduced-motion. The mockup is a
throwaway HTML prototype on simulated data, not code to keep.

The look and feel is approved (Andrew, 2026-11-29: "looks fantastic"): a
dark-first IDE shell with a light theme, as in the mockup. The restyled version (see Visual style below) is commit 923fad5.

## Visual style (Andrew: match rig-site)

rig-ui takes its visual identity from rig-site (github.com/AindriuB/rig-site).
Its token source is `site-src/theme/assets/tokens.css`.

- Dark-first, with a light theme.
- Colours are charcoal backgrounds and surfaces. Dark: bg #15171b, surface
  #1e2127, border #667080, text #e8eaed, muted #a4abb6. Light: bg #f7f6f3,
  surface #ffffff, border #858b95, text #1b1e23, muted #4a515b. There is one
  amber accent (#f5a623 dark, #8f5800 light), a link gold (#ffc765 dark,
  #8a5300 light), and a code and terminal background (#101216 dark, #eceae5
  light).
- The red/amber/green signal dots are the signature (dark #ff6b5e, #f5a623,
  #3ecf8e; light #c9372c, #8f5800, #177a4c). They appear in the mark, in the
  terminal-style events pane header, and as the stream state.
- Type is IBM Plex Sans (400, 400 italic, 600) and IBM Plex Mono (400, 600),
  self-hosted as woff2 like rig-site. The Google Fonts link in the mockup is
  only for the prototype.
- Shape language is flat: 1px hairline borders, 8px radius on cards and 6px on
  buttons, no shadows, gradients or glows. The focus ring is 2px accent with a
  2px offset.
- The mark is the three-dot line from rig-site's `theme/assets/brand/favicon.svg`,
  with a "rig-ui" wordmark beside it.
- The events pane is styled after rig-site's terminal panel: code background,
  three-dot tab, and a `$ rig-hq events --follow █` prompt with a block cursor
  in the accent colour.
- Workflow state colours are derived to sit with that palette. In dark: planned
  grey, implementing amber, reviewed violet, verified cyan, merged signal
  green. Developer colours are a separate fixed palette for both themes.
- Open question for /plan: how rig-ui shares tokens with rig-site, by copying
  tokens.css or through a shared tokens package. Recommend copying for v1 and
  recording the source commit.

## Multi-developer view

The Flow tab has a Combined / By developer switch (Andrew).

- Combined: tokens take the developer's colour and initial, ringed in the target
  state's colour. Each state node shows avatars of the developers with tasks
  there.
- By developer: one swimlane per developer, states as columns, tasks as chips
  showing ticket, PR and time in state. Chips glide between columns on each
  event (FLIP animation).
- The explorer gets a Developers section with presence (active within 5 minutes,
  derived from that developer's latest event time), WIP count and
  click-to-filter. This filter combines with the repo filter.
- Events rows and inspector rows show the developer's avatar. The status bar
  shows the number of active developers.
- Each developer gets a stable colour from a fixed palette, designed for both
  themes.

## Tracker and PR links

(Andrew)

- The inspector and run view show a tracker-ticket chip and a PR chip that open
  in a new tab.
- The events pane shows a `tracker` kind for ticket links and opened PRs.
- Lane chips show the ticket key. ⌘K also finds tickets.
- Data source: TaskSummary `external` (for example `jira:PROJ-123`, a nullable
  string, `rig-hq/docs/openapi.json:1736`) and `pr` (`:1742`, untyped in the
  contract), plus rig's tracker events.
- rig-ui needs a config map from tracker name to web URL template (for example
  jira to `https://<host>/browse/{key}`), and a PR URL template per repo or
  host.

## Version 1 scope

- Overview and flow.
- Metrics: cycle, lead, time in state, throughput, with the window, group and
  bucket controls rig-hq already has.
- Task drill-down and run graph.
- Audit: event feed filtered by developer, repo and time, built on `/v1/events`.
- Small reports: saved views and CSV export, client-side. Server-side reports
  wait for cost endpoints.

## Known rig-hq gaps (recon 2026-11-29)

Candidate rig-hq follow-ups; none blocks v1. Paths are in
`rig-hq/docs/openapi.json`.

- The stream (`/v1/events/stream`, line 1141) has no repo or team filter, only
  `kind`. Filter client-side at homelab scale.
- `/v1/tasks` (line 569) has no free-text search and no multi-state filter.
- `/v1/teams` (line 1057), `/v1/developers` (line 55) and `/v1/repos` (line 380)
  are unpaginated.
- The task detail's `findings` and `notes` (around line 1805) are arrays of
  untyped items; counters are untyped in the contract too.
- There is no per-developer last-seen field on `/v1/developers` (line 55).
  Presence is computed client-side from the stream, plus the latest event per
  developer on load. A `lastEventAt` on `/v1/developers` would be a cheap rig-hq
  addition.
- There is no endpoint for `final_states`; `GET /v1/workflows` above would
  supply it.

## Open questions for /plan

- The exact chart library.
- Whether the BFF also serves the static build (assumed yes, one container).
- CI and image publishing to ghcr, like rig-hq.
- The testing approach (Vitest plus Playwright).
