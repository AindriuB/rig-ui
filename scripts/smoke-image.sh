#!/usr/bin/env bash
# Usage: scripts/smoke-image.sh <image> <expected-version>
# Starts the image and checks /healthz and / answer. Never requests /auth/* or
# /api/*: OIDC discovery is lazy (getOidc() in server/src/app.ts runs only from
# the /auth/* routes, never at startup), so an unresolvable .invalid issuer
# (RFC 6761) suffices and proves startup does not contact it.
set -euo pipefail

image=${1:?usage: smoke-image.sh <image> <expected-version>}
version=${2:?usage: smoke-image.sh <image> <expected-version>}

cid=
dir=
cleanup() {
  [ -z "$dir" ] || rm -rf "$dir"
  [ -z "$cid" ] || docker rm -f "$cid" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() {
  echo "SMOKE FAIL: $1" >&2
  if [ -n "$cid" ]; then
    echo "--- container logs ---" >&2
    docker logs "$cid" >&2 || true
  fi
  exit 1
}

cid=$(docker create --label rig-ui-smoke -p 127.0.0.1::8080 \
  -e OIDC_ISSUER=https://issuer.invalid \
  -e OIDC_CLIENT_ID=smoke \
  -e PUBLIC_URL=http://localhost:8080 \
  -e RIGHQ_URL=http://righq.invalid \
  "$image") || fail "docker create failed"
docker start "$cid" >/dev/null || fail "container did not start"

portline=$(docker port "$cid" 8080/tcp) || fail "no published port for 8080/tcp (container exited?)"
port=$(printf '%s\n' "$portline" | head -n1 | sed 's/.*://')
[ -n "$port" ] || fail "no published port for 8080/tcp"
base=http://127.0.0.1:$port
dir=$(mktemp -d)

deadline=$((SECONDS + 30))
until curl -s -o "$dir/health" -w '%{http_code}' --max-time 2 "$base/healthz" >"$dir/code" 2>/dev/null \
  && [ "$(cat "$dir/code")" = 200 ]; do
  [ "$SECONDS" -lt "$deadline" ] || fail "/healthz did not return 200 within 30 s"
  sleep 1
done

grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"' "$dir/health" || fail "/healthz status is not ok: $(cat "$dir/health")"
grep -Eq "\"version\"[[:space:]]*:[[:space:]]*\"$version\"" "$dir/health" || fail "/healthz version is not $version: $(cat "$dir/health")"

code=$(curl -s -o "$dir/root" -D "$dir/hdr" -w '%{http_code}' --max-time 5 "$base/") || fail "GET / failed"
[ "$code" = 200 ] || fail "GET / returned $code"
grep -iq '^content-type:[[:space:]]*text/html' "$dir/hdr" || fail "GET / content-type is not text/html"
grep -Fq '<div id="root">' "$dir/root" || fail "GET / body lacks <div id=\"root\">"

echo "smoke ok: $image version=$version"
