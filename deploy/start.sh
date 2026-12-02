#!/usr/bin/env bash
set -euo pipefail
# Kanban workers remain inside this container; no host Docker socket or host credentials.
hermes kanban init >/dev/null
# Deployed projects come back after a restart/redeploy (public <slug> subdomains point at these ports).
python3 /app/deploy/preview.py restore >> /opt/ruang/preview-restore.log 2>&1 &
node bin/ruang.js &
web=$!
trap 'kill "$web" 2>/dev/null || true; exit 0' TERM INT
while kill -0 "$web" 2>/dev/null; do
  # dispatch only reads the current board; walk all project boards.
  for board in $(hermes kanban boards list --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{for(const b of JSON.parse(s))console.log(b.slug)}catch{console.log("default")}})'); do
    hermes kanban --board "$board" dispatch --max 2 >> /opt/ruang/dispatcher.log 2>&1 || true
  done
  sleep 15 & wait $! || true
done
wait "$web"
