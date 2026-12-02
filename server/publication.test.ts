import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type Server } from 'node:http'
import express from 'express'
import { expect, it } from 'vitest'
import { installPublications } from './publication.js'

it('serves only explicit snapshots, sandboxed; persists across server recreation; rejects traversal and secrets', async () => {
  const root = mkdtempSync(join(tmpdir(), 'publication-'))
  const servers: Server[] = []
  try {
    mkdirSync(join(root, 'revisions', 'abc'), { recursive: true })
    writeFileSync(join(root, 'birthday.json'), JSON.stringify({ revision: 'abc' }))
    writeFileSync(join(root, 'revisions', 'abc', 'index.html'), '<h1>Birthday</h1>')
    writeFileSync(join(root, 'revisions', 'abc', '.env'), 'SECRET')
    writeFileSync(join(root, 'revisions', 'abc', 'source.ts'), 'SECRET')
    for (let i = 0; i < 2; i++) {
      const app = express(); installPublications(app, root)
      app.use((_req, res) => { res.status(418).send('private app') })
      const server = createServer(app); servers.push(server)
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
      const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`
      const response = await fetch(`${base}/sites/birthday/`)
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('Birthday')
      expect(response.headers.get('content-security-policy')).toContain('sandbox allow-scripts')
      expect(response.headers.get('content-security-policy')).not.toContain('allow-same-origin')
      for (const path of ['birthday/.env', 'birthday/source.ts', 'missing/', 'birthday/%2e%2e%2f.env', 'birthday/preview.json']) {
        expect((await fetch(`${base}/sites/${path}`)).status).toBe(404)
      }
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  } finally { servers.forEach(server => server.close()); rmSync(root, { recursive: true, force: true }) }
})
