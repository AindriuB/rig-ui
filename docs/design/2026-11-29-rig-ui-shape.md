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
- There is no endpoint for `final_states`; `GET /v1/workflows` above would
  supply it.

## Open questions for /plan

- The exact chart library.
- Whether the BFF also serves the static build (assumed yes, one container).
- CI and image publishing to ghcr, like rig-hq.
- The testing approach (Vitest plus Playwright).
- The design session's remaining look and feel.
