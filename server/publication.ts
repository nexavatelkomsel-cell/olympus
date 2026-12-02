import type { Express } from 'express'
import { readFileSync, realpathSync } from 'node:fs'
import { join, extname, sep } from 'node:path'

const ASSET = new Set(['.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.mp3', '.mp4', '.ogg', '.wav'])
export const SANDBOX_HEADERS = { 'Content-Security-Policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' https: http:; style-src 'unsafe-inline' https: http:; img-src data: https: http:; font-src data: https: http:; media-src https: http:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'", 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' }
export function installPublications(app: Express, root = process.env.RUANG_PUBLICATIONS_DIR || '/opt/ruang/publications') {
  // Explicit snapshots only; never mount workspaces. CSP opaque origin isolates project scripts from office cookies/APIs.
  app.use('/sites', (req, res) => {
    res.set(SANDBOX_HEADERS)
    try {
      if (!['GET', 'HEAD'].includes(req.method)) { res.sendStatus(405); return }
      const parts = decodeURIComponent(req.path).split('/').slice(1)
      const slug = parts.shift() || ''
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) || parts.some(p => p.startsWith('.') || p.includes('\\'))) throw Error('path')
      if (!parts.length) { res.redirect(308, `/sites/${slug}/`); return }
      if (parts.at(-1) === '') parts[parts.length - 1] = 'index.html'
      if (!ASSET.has(extname(parts.at(-1) || '').toLowerCase())) throw Error('asset')
      const { revision } = JSON.parse(readFileSync(join(root, `${slug}.json`), 'utf8'))
      if (!/^[a-f0-9-]+$/.test(revision)) throw Error('revision')
      const directory = realpathSync(join(root, 'revisions', revision))
      const file = realpathSync(join(directory, ...parts))
      if (!file.startsWith(directory + sep)) throw Error('path')
      res.sendFile(file, error => { if (error && !res.headersSent) res.sendStatus(404) })
    } catch { res.sendStatus(404) }
  })
}
