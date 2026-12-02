import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import type { Express } from 'express'

// Ruang's own host. Every other <name>.<domain> reaching this container is a project or a 404, never the Ruang UI
// (the Cloudflare wildcard makes unrouted names like bridge/mecha-lab land here).
const OWN = 'virtual-office'
// Names of other services: a project slug can never take them over.
const RESERVED = new Set(['www', 'hermes', '9router', 'bridge', 'mecha-lab', 'traefik'])

/** `<slug>.<domain>` → its project; port comes from the DevOps-written preview.json (4100-4199 only). */
export function publicTarget(host: string | undefined, domain: string, workspaceDir: string) {
  const name = (host ?? '').toLowerCase().replace(/:\d+$/, '')
  if (!name.endsWith(`.${domain}`)) return
  const slug = name.slice(0, -domain.length - 1)
  if (slug === OWN) return
  if (RESERVED.has(slug) || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return { slug, port: undefined }
  try {
    const port = Number(JSON.parse(readFileSync(join(workspaceDir, slug, 'preview.json'), 'utf8')).port)
    return { slug, port: port >= 4100 && port <= 4199 ? port : undefined }
  } catch { return { slug, port: undefined } }
}

export function installPublicPreviews(app: Express, domain = process.env.RUANG_PUBLIC_DOMAIN, workspaceDir = process.env.RUANG_WORKSPACE_DIR || '/opt/data/workspace/projects') {
  if (!domain) return
  app.use((req, res, next) => {
    const target = publicTarget(req.headers.host, domain, workspaceDir)
    if (!target) { next(); return }
    if (!target.port) { res.status(404).type('text').send('Project not deployed'); return }
    // ponytail: plain HTTP proxy, no WebSocket upgrade; add an 'upgrade' handler when a deployed app needs WS.
    const upstream = request({ host: '127.0.0.1', port: target.port, method: req.method, path: req.originalUrl, headers: { ...req.headers, 'x-forwarded-host': req.headers.host } }, (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      reply.pipe(res)
    })
    upstream.on('error', () => { if (res.headersSent) res.end(); else res.status(502).type('text').send('Project is not running') })
    req.pipe(upstream)
  })
}
