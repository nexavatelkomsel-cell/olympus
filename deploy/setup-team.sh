#!/usr/bin/env bash
set -euo pipefail
# Olympus profiles are provisioned independently; never clone or overwrite their SOUL files.
for role in zeus hermes-bo athena apollo odysseus laufey perseus hydra plutus aegis hephaestus; do
  test -s "$HERMES_HOME/profiles/$role/SOUL.md" || { printf 'Missing Olympus profile: %s\n' "$role" >&2; exit 1; }
done
mkdir -p /opt/data/workspace/projects
cp /app/deploy/OLYMPUS-AGENTS.md /opt/data/workspace/projects/AGENTS.md
hermes kanban init
