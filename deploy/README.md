# Virtual Office — VPS

Runtime: `/srv/virtual-office`, Docker Compose project/container `virtual-office`, Ubuntu `187.77.119.39`. Existing 9router, Hermes, Traefik untouched. Traefik handles HTTPS by Docker labels. DNS: add A `virtual-office.nexava.id` → `187.77.119.39` at authoritative Cloudflare, DNS only. Certificate issuance requires public DNS resolution.

Temporary access from Windows:

    ssh -N -L 13001:127.0.0.1:3001 root@187.77.119.39

Open http://127.0.0.1:13001. Access code backup: `C:\Users\fadhl\AppData\Local\Temp\virtual-office-access.txt`; server backup `/srv/virtual-office/access-code.txt` mode 0600. Do not commit or print it. Use Settings to rotate it.

Task Board → Permintaan proyek → describe project → PM plans → choose same project for follow-up approval. Human Product Owner retains strategy, priority, approval and final acceptance. Profiles: project-manager, business-analyst, ui-ux-designer, developer, qa-engineer, devops. Approval gates are agent instructions, not a hardened permission sandbox. Agent execution can access its own container files; no host Docker socket or host credentials mounted.

Kanban dispatcher runs every 15 seconds over every board, max 2 workers per board per pass. PM responses are one-shot; `Respons PM selesai` means the response finished, NOT the entire project. Ask PM for progress/review using follow-up on the same project. Kanban tasks run asynchronously and survive in SQLite. On restart in-flight PM responses become interrupted; follow up manually. No automatic final push notification configured.

Model uses existing 9router custom connection and zCombo. Provider secrets remain only in persistent Hermes `.env`; model.key_env names the secret variable. No messaging bot tokens/history copied. Seven visible profiles include default runtime plus six team roles.

Projects live in container `/opt/data/workspace/projects/` (host `/docker/hermes-agent-5zem/data/workspace/projects/`), shared by Ruang PM requests and all agent profiles. Each project = one folder + one Kanban board (folder name = board slug). After QA passes, DevOps deploys automatically: `/app/deploy/preview.py start PORT -- COMMAND ...` on a free port 4100–4199 (app binds 0.0.0.0) writes `preview.json` when healthy. Traefik sends every `*.nexava.id` host without its own router to Ruang (`vo-projects`, priority 1), and Ruang proxies `<slug>.nexava.id` to that project's port (`server/public-preview.ts`, `RUANG_PUBLIC_DOMAIN`). `start.sh` runs `preview.py restore` on every container start, so deploys survive redeploys.

Design first: ui-ux-designer publishes a clickable static mockup (`design/index.html`) on the same `https://<slug>.nexava.id` before development, without an approval step (the human interrupts with feedback). DevOps later replaces it: `preview.py stop`, then `start` with the real app.

One-time setup: Cloudflare DNS `*` A → `187.77.119.39` (proxied); SSL mode Full (origin uses the Traefik default cert for these hosts). Debug a port directly through a tunnel:

    ssh -N -L 4101:127.0.0.1:4101 root@187.77.119.39

Reserved hosts never proxied to a project (404): www, hermes, 9router, bridge, mecha-lab, traefik. Only virtual-office.nexava.id serves the Ruang UI; any other unrouted `*.nexava.id` gets 404.

Operations:

    cd /srv/virtual-office
    docker compose build && docker compose up -d
    docker compose ps
    docker logs --tail 80 virtual-office

Data survives rebuilds via ./data bind mounts. Never overwrite/delete data. Build context excludes credentials/data; do not archive data into source uploads.

Verified: authenticated submission and real PM response through 9router; BA Kanban worker t_d34f5f86 completed `BA WORKER OK`; HTTP preview on container+VPS port 4100 returned 200; Traefik routing returned 200 with forced host (certificate pending DNS); Linux tests 134/134, lint/build passed. Windows full tests fail existing POSIX permission checks; use Linux container for authoritative verification. Browser visual QA blocked: Camofox unavailable.
