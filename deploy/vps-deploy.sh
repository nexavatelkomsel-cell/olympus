#!/usr/bin/env bash
# Forced-command target for the GitHub Actions deploy key (installed on the VPS as /usr/local/sbin/virtual-office-deploy).
# Reads a `git archive` tar on stdin, copies it over /srv/virtual-office (data/ and access-code.txt are never in the archive), rebuilds, health-checks.
set -euo pipefail
exec 9>/run/virtual-office-deploy.lock
flock 9
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tar -x -C "$tmp"
test -f "$tmp/compose.yaml" && test -f "$tmp/Dockerfile"
# ponytail: files deleted from the repo stay on the VPS; prune by hand if it ever matters.
cp -a "$tmp/." /srv/virtual-office/
cd /srv/virtual-office
docker compose build
docker compose up -d
for _ in $(seq 60); do curl -fsS -o /dev/null http://127.0.0.1:3001/api/health 2>/dev/null && break; sleep 2; done
curl -fsS -o /dev/null http://127.0.0.1:3001/api/health
# setup-team.sh is NOT run here: it overwrites the shared Hermes SOUL.md. Run it by hand when profiles change.
echo "deployed $(date -u +%FT%TZ)"
