# Architecture

Status: planned, not built. Nothing here exists as code yet. Source of truth for
the decisions: `docs/design/2026-11-29-rig-ui-shape.md`.

## Components

| Component | Role | Owns |
|---|---|---|
| Browser SPA | TypeScript, React, Vite. Dockview panes, React Flow graph | All presentation; client-side filtering, saved views, CSV export |
| BFF | Small Node server in the same container, also serving the static build | OIDC login, session cookie, token storage and refresh, `/api/*` proxy |
| rig-hq | Go REST API on Postgres, v0.2.0 (separate repo) | The data; read-only contract in its `docs/openapi.json` |
| auth.local | Homelab OIDC server, realm `rig-hq` | Identity and tokens; needs a new web client for rig-ui |
| Caddy | Reverse proxy at https://rig.local | TLS and same-origin routing to rig-ui and rig-hq |

## Repository topology

Single repository. rig-hq (github.com/AindriuB/rig-hq) and rig
(github.com/AindriuB/rig) are separate repositories and not tracked here.
`.claude/`, `CLAUDE.md`, `docs/workflow.md` and `docs/plan/` are local and
gitignored.

## How they talk

The browser talks only to the BFF, same origin at rig.local. Login: browser to
BFF, BFF runs authorization-code + PKCE against auth.local, and the browser gets
an httpOnly session cookie only. Data: the browser calls `/api/*`, the BFF adds
the bearer token and proxies to rig-hq. Live events: native `EventSource` on the
proxied `/v1/events/stream`; the BFF refreshes tokens (rotating 30-day refresh
tokens) and the client resumes with `Last-Event-ID`. Direction is always
browser to BFF to rig-hq.
The Flow page's stream instead reconnects with no cursor, so missed events are not replayed, and re-reads `/v1/flow` once it reopens.

## Boundaries that must not be crossed

- rig-ui never writes to rig-hq; it uses GET only.
- Tokens never reach the browser.
- rig-hq's workflow graph comes from `GET /v1/workflows`, which is rig-hq work
  (0.3.0), not computed in rig-ui.

## Decisions worth knowing

- 2026-11-29: BFF rather than a browser-only SPA, because auth.local's token
  endpoint sends no CORS headers and rig-hq reads only the Authorization header,
  which native EventSource cannot set.
- 2026-11-29: same origin behind Caddy, so rig-hq needs no CORS.
- 2026-11-29: workflow graph derived from observed transitions; declared
  workflow definitions from rig-relay are a later upgrade.
