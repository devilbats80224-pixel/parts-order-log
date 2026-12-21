#!/bin/sh
set -eu
image=postgres:16-alpine
docker image inspect "$image" >/dev/null
cid=$(docker run --pull=never -d --label parts-orders=isolated-ci-fixture --memory 192m --pids-limit 64 --tmpfs /var/lib/postgresql/data:rw,size=96m -p 127.0.0.1::5432 -e POSTGRES_DB=parts_ci -e POSTGRES_PASSWORD=fixture-admin-only "$image")
cleanup() { docker stop -t 2 "$cid" >/dev/null 2>&1 || true; docker rm "$cid" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
port=$(docker port "$cid" 5432/tcp | sed 's/^127\.0\.0\.1://')
n=0
until docker exec "$cid" pg_isready -h 127.0.0.1 -d parts_ci -U postgres >/dev/null 2>&1; do
 n=$((n+1)); [ "$n" -lt 20 ] || exit 1; sleep 1
done
PARTS_TEST_ADMIN_URL="postgresql://postgres:fixture-admin-only@127.0.0.1:${port}/parts_ci" node integration/postgres.mjs
