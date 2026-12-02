import type { Express } from 'express'
import { realpathSync } from 'node:fs'
import { join, extname, sep } from 'node:path'
import { AccessStore, COOKIE, REVIEW_COOKIE, cookieValue, sessionValid } from './access.js'
import { SANDBOX_HEADERS } from './publication.js'

const ASSET = new Set(['.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.md', '.zip'])
const DOWNLOAD = new Set(['.md', '.zip'])
// Same sandbox as public /sites, plus downloads so reviewers can save assets from the gallery.
const REVIEW_HEADERS = { ...SANDBOX_HEADERS, 'Content-Security-Policy': SANDBOX_HEADERS['Content-Security-Policy'].replace(/^sandbox allow-scripts;/, 'sandbox allow-scripts allow-downloads;') }
export function installReviews(app: Express, store: AccessStore, root = process.env.RUANG_REVIEWS_DIR || '/opt/ruang/reviews') {
  // Curated snapshots for signed-in reviewers only; never mount workspaces. Needs the access code on (fails closed without it).
  app.use('/review', async (req, res) => {
    res.set(REVIEW_HEADERS)
    try {
      if (!['GET', 'HEAD'].includes(req.method)) { res.sendStatus(405); return }
      if (!(await store.state()).enabled) { res.sendStatus(403); return }
      const session = cookieValue(req, COOKIE)
      if (await sessionValid(store, session)) res.append('Set-Cookie', `${REVIEW_COOKIE}=${session}; Path=/review/; HttpOnly; Secure; SameSite=None`)
      else if (!(await sessionValid(store, cookieValue(req, REVIEW_COOKIE)))) { res.redirect(302, '/'); return }
      const parts = decodeURIComponent(req.path).split('/').slice(1)
      const slug = parts.shift() || ''
      if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) || parts.some(p => p.startsWith('.') || p.includes('\\'))) throw Error('path')
      if (!parts.length) { res.redirect(308, `/review/${slug}/`); return }
      if (parts.at(-1) === '') parts[parts.length - 1] = 'index.html'
      const extension = extname(parts.at(-1) || '').toLowerCase()
      if (!ASSET.has(extension)) throw Error('asset')
      const reviews = realpathSync(root)
      const directory = realpathSync(join(reviews, slug))
      if (!directory.startsWith(reviews + sep)) throw Error('path')
      const file = realpathSync(join(directory, ...parts))
      if (!file.startsWith(directory + sep)) throw Error('path')
      if (DOWNLOAD.has(extension) || req.query.download === '1') res.attachment(parts.at(-1))
      res.sendFile(file, error => { if (error && !res.headersSent) res.sendStatus(404) })
    } catch { res.sendStatus(404) }
  })
}
