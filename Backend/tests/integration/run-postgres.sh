#!/bin/sh
set -eu

engine=${CONTAINER_ENGINE:-}
if [ -z "$engine" ]; then
  if command -v podman >/dev/null 2>&1; then
    engine=podman
  elif command -v docker >/dev/null 2>&1; then
    engine=docker
  else
    echo 'Install Podman or Docker to run PostgreSQL integration tests.' >&2
    exit 1
  fi
fi

run_id=$(node -p 'require("node:crypto").randomBytes(8).toString("hex")')
password=$(node -p 'require("node:crypto").randomBytes(24).toString("hex")')
container="foundry-integration-$run_id"
database="foundry_integration_$run_id"

trap '"$engine" rm -fv "$container" >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"$engine" run --detach --rm --name "$container" \
  --publish 127.0.0.1::5432 \
  --env "POSTGRES_USER=foundry" --env "POSTGRES_PASSWORD=$password" \
  --env "POSTGRES_DB=$database" docker.io/library/postgres:16 >/dev/null

attempt=0
until "$engine" exec "$container" pg_isready -h 127.0.0.1 -U foundry -d "$database" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 45 ]; then
    echo 'Integration PostgreSQL did not become ready.' >&2
    "$engine" logs "$container" >&2 || true
    exit 1
  fi
  sleep 1
done

address=$("$engine" port "$container" 5432/tcp)
case "$address" in
  127.0.0.1:*) port=${address#127.0.0.1:} ;;
  *) echo 'Expected PostgreSQL to publish a loopback port.' >&2; exit 1 ;;
esac

export NODE_ENV=test
export DATABASE_URL="postgresql://foundry:$password@127.0.0.1:$port/$database?schema=campus"
export DIRECT_URL="$DATABASE_URL"
JWT_SECRET=$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')
export JWT_SECRET
export EMAIL_ENCRYPTION_KEY=$(openssl rand -hex 32)

npm run db:generate
npm run db:migrate
# Keep rate limits and worker queues local to each suite.
for suite in lost-requests auth-email uploads matching-activity classification admin; do
  suite_db="foundry_integration_$(openssl rand -hex 8)"
  "$engine" exec "$container" createdb -U foundry -T "$database" "$suite_db"
  suite_url="postgresql://foundry:$password@127.0.0.1:$port/$suite_db?schema=campus"
  DATABASE_URL="$suite_url" DIRECT_URL="$suite_url" node --test "tests/integration/$suite.js"
done
