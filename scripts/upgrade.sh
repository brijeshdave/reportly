#!/usr/bin/env bash
# Author: Brijesh Dave <https://github.com/brijeshdave>
# Upgrade a running production install: take a database backup, rebuild, migrate,
# restart, reconcile the permission catalogue, and verify. Stops at the first failure with the rollback command it
# would take to undo the step that failed.
#
# Usage:
#   scripts/upgrade.sh              # pull the latest code, then upgrade
#   scripts/upgrade.sh --no-pull    # upgrade the working tree as it stands
set -euo pipefail

cd "$(dirname "$0")/.."

# Which stack to drive: the operator's own compose.yaml when they keep one, else
# the shipped reference. See scripts/compose-file.sh.
. "$(dirname "$0")/compose-file.sh"
COMPOSE_FILE="$(resolve_compose_file)"
mapfile -t COMPOSE_FILE_ARGS < <(compose_file_args "$COMPOSE_FILE")

PULL=1
[ "${1:-}" = "--no-pull" ] && PULL=0

die() { echo "ERROR: $*" >&2; exit 1; }

[ -f .env ] || die "No .env here. This looks like a fresh machine — run scripts/install-ubuntu.sh."

# The tls profile is only active if a hostname was configured; ask .env rather
# than guessing, or an upgrade quietly drops the TLS terminator.
PROFILE_ARGS=()
if grep -qE '^PUBLIC_HOSTNAME=.+' .env; then
  PROFILE_ARGS=(--profile tls)
fi

compose() { docker compose "${COMPOSE_FILE_ARGS[@]}" "${PROFILE_ARGS[@]}" "$@"; }

for file in "${COMPOSE_FILE_ARGS[@]}"; do
  [ "$file" = "-f" ] && continue
  [ -f "$file" ] || die "Compose file not found: $file (set COMPOSE_FILE in .env to the one you use)."
done
echo "==> Using $COMPOSE_FILE"

PREVIOUS="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"

echo "==> Backing up the database first"
# Through the app, so the dump lands in the same store as every scheduled backup
# and is visible (and restorable) from the Backups screen.
if compose exec -T api node dist/cli/index.js backup:database; then
  echo "    backup taken"
else
  echo "    WARNING: backup failed. Continuing would upgrade an unbacked-up database." >&2
  read -r -p "    Type 'continue' to proceed anyway: " answer
  [ "$answer" = "continue" ] || die "Stopped. Fix backups first: docker compose -f $COMPOSE_FILE exec api node dist/cli/index.js doctor"
fi

if [ "$PULL" = "1" ]; then
  echo "==> Pulling the latest code"
  git pull --ff-only || die "git pull failed. Resolve it by hand, or re-run with --no-pull."
fi

echo "==> Rebuilding images"
compose build || die "Build failed. Nothing has changed yet; roll back with: git checkout $PREVIOUS"

echo "==> Migrating and restarting"
# `up -d` runs the migrate gate first, then replaces api and web. Migrations are
# idempotent, so a re-run after a partial upgrade is safe.
compose up -d || die "Start failed. Roll back with: git checkout $PREVIOUS && scripts/upgrade.sh --no-pull"

echo "==> Waiting for readiness"
for attempt in $(seq 1 30); do
  if compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/v1/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "    ready after ${attempt}s"
    break
  fi
  [ "$attempt" = "30" ] && die "Not ready after 30s. Check: compose logs api — roll back with: git checkout $PREVIOUS && scripts/upgrade.sh --no-pull"
  sleep 1
done

# The catalogue of permissions, system roles and their grants is defined in code
# and written by `seed` — which until now ran only when a site was installed. An
# upgrade migrated the schema and left that catalogue where it was, so a feature
# shipped after the install arrived with its permissions missing: they could be
# ticked in a role and never saved, because the row they reference did not exist.
#
# It is idempotent by design (see core/db/seed): fixed ids, insert-on-conflict, and
# it does not touch passwords — `reset-superadmin` is its own command. It does
# reconcile *system* role grants to the definitions in code, which is the point of
# running it; roles an administrator cloned are left alone. Companies, sites, departments
# and vocabularies are only ever written to an empty database.
echo "==> Reconciling permissions and system roles"
compose exec -T api node dist/cli/index.js seed || die "Seed failed. The app is up and serving; re-run with: docker compose -f $COMPOSE_FILE exec api node dist/cli/index.js seed"

echo "==> Checking the install"
compose exec -T api node dist/cli/index.js doctor

echo "==> Pruning superseded images"
docker image prune -f >/dev/null

echo
echo "Upgraded $PREVIOUS -> $(git rev-parse --short HEAD 2>/dev/null || echo unknown)."
echo "Roll back with: git checkout $PREVIOUS && scripts/upgrade.sh --no-pull"
