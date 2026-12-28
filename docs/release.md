# Release runbook

<!-- Read by /ship. Keep it under 30 lines: commands and checks, no prose. -->
## Version bump
- None: no file carries the version (`package.json` stays 0.0.0). The tag becomes image build-arg `VERSION`, then `APP_VERSION`, then `/healthz`.
- Start state: `main` clean, equal to `origin/main`, `ci.yml` green on its head.

## Tag
- `git tag -a v<version> -m "rig-ui <version>"` on `origin/main`'s head, then `git push origin v<version>` (the tag push is not blocked by main's PR rule).

## Publish targets
| Target | Triggered by | Workflow | Secret it needs |
|---|---|---|---|
| ghcr.io/aindriub/rig-ui:`<version>`, `:<major>.<minor>`, `:latest` (cosign-signed) | tag push | `release.yml` (`image` job) | none (`GITHUB_TOKEN`, OIDC) |
| GitHub release (draft) | tag push | `release.yml` (`release` job) | none (`GITHUB_TOKEN`) |
| GitHub release published | Andrew, by hand | — | — |
| [rig-skill](https://github.com/AindriuB/rig-skill) updated, on every release | by hand once the GitHub release is published: its README "Maintain" steps, by PR; done when `KNOWN_UI` in `skills/rig/scripts/lib.sh` on its `main` is `<version>` | — | — |
- A tag whose commit fails `ci.yml` publishes nothing (the `test` job gates `image` and `release`).
- One time, by hand, after the first tag's `image` job: in the ghcr.io/aindriub/rig-ui package settings set visibility to Public and connect the package to AindriuB/rig-ui if not linked. Check: `docker manifest inspect ghcr.io/aindriub/rig-ui:<version>` succeeds with no registry login.

## Verify the published state
- `docker manifest inspect ghcr.io/aindriub/rig-ui:<version>` shows linux/amd64 and linux/arm64; `:latest` and `:<major>.<minor>` resolve to the same digest.
- `cosign verify --certificate-identity-regexp '^https://github.com/AindriuB/rig-ui/.github/workflows/release.yml@refs/tags/v' --certificate-oidc-issuer https://token.actions.githubusercontent.com ghcr.io/aindriub/rig-ui:<version>` (cosign via `docker run ghcr.io/sigstore/cosign/cosign:v2.5.2`).
- `scripts/smoke-image.sh ghcr.io/aindriub/rig-ui:<version> <version>` passes (`/healthz` reports the version, `/` serves the SPA).

## After
- `/aar <version>` once the release is published (x.y.0 only).
- Bump `RIGUI_VERSION` in the homelab righq stack, then pull and restart it.

## If a step fails
- Do not delete or move a pushed tag. Re-run the failed job, or fix forward with `<version+patch>`.
