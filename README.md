# rig-ui

A web dashboard for a team's [rig](https://github.com/AindriuB/rig) workflow. It
reads [rig-hq](https://github.com/AindriuB/rig-hq)'s read-only REST API and live
event stream and shows work moving through the workflow, per-task run graphs,
metrics and an audit feed.

**Status:** early; the server and web app run as a Docker image (see below).

The agreed product shape and a layout mockup are in [docs/design/](docs/design/).
The planned structure is in [docs/architecture.md](docs/architecture.md).

## Run with Docker

```sh
docker run -p 8080:8080 \
  -e OIDC_ISSUER=https://auth.example.com/realms/rig-hq \
  -e OIDC_CLIENT_ID=rig-ui \
  -e PUBLIC_URL=https://rig-ui.example.com \
  -e RIGHQ_URL=http://righq:8080 \
  ghcr.io/aindriub/rig-ui:<version>
```

Required:

- `OIDC_ISSUER`: the identity provider's issuer URL.
- `OIDC_CLIENT_ID`: the OIDC client id registered for rig-ui.
- `PUBLIC_URL`: the URL users reach rig-ui at, without a trailing slash.
- `RIGHQ_URL`: the base URL of rig-hq's API.

Optional, with defaults:

- `OIDC_CLIENT_SECRET`: client secret, for a confidential client (default: none).
- `OIDC_SCOPES`: default `openid profile offline_access rig.read`.
- `COOKIE_SECURE`: default `true`; set `false` only for plain-http local use.
- `OIDC_ALLOW_INSECURE`: default `false`; for tests only.
- `PORT`: default `8080`.
- `SESSION_IDLE_TTL_SECONDS`: default `2592000` (30 days).
- `LOGIN_FLOW_MAX`: default `1000`, the cap on concurrent logins in progress.

Register `${PUBLIC_URL}/auth/callback` as the redirect URI with the identity
provider. `GET /healthz` reports the running version. Sessions are held in
memory, so a restart signs everyone out.

## Token costs

A task's page says what its recorded tokens would cost at API prices, with a
table per agent behind it. It needs a rig-hq with the cost routes, and a login
with the `rig.cost:read` permission (or rig-hq admin rights). Anyone else sees
no cost. rig-ui does not ask for that permission by default. To turn costs on,
in this order:

1. Add `rig.cost:read` to the rig-ui client in the login server. Asking for a
   scope the login server does not know can break sign-in.
2. Add it to `OIDC_SCOPES`, for example
   `openid profile offline_access rig.read rig.cost:read`.
3. Sign out and in again.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
