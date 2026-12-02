import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AccessStore, installAccess } from './access.js'
import { installReviews } from './review.js'

const CODE = 'correct-horse-battery'
let dir: string
let base: string
let close: () => void
let store: AccessStore

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ruang-review-'))
  const reviews = join(dir, 'reviews')
  await mkdir(join(reviews, 'demo', 'img'), { recursive: true })
  await mkdir(join(dir, 'workspace'), { recursive: true })
  await writeFile(join(reviews, 'demo', 'index.html'), '<h1>Review demo</h1><img src="img/logo.svg">')
  await writeFile(join(reviews, 'demo', 'img', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><image href="mark.png"/></svg>')
  await writeFile(join(reviews, 'demo', 'img', 'mark.png'), 'PNGDATA')
  await writeFile(join(reviews, 'demo', 'NOTES.md'), '# Notes')
  await writeFile(join(reviews, 'demo', 'bundle.zip'), 'PK')
  await writeFile(join(reviews, 'demo', '.env'), 'SECRET')
  await writeFile(join(reviews, 'demo', 'source.ts'), 'SECRET')
  await writeFile(join(dir, 'workspace', 'secret.html'), 'WORKSPACE SECRET')
  await symlink(join(dir, 'workspace'), join(reviews, 'demo', 'escape'), 'junction')
  await symlink(join(dir, 'workspace'), join(reviews, 'linked'), 'junction')

  store = new AccessStore(join(dir, 'config'))
  const app = express()
  installAccess(app, store)
  installReviews(app, store, reviews)
  app.use((_request, response) => { response.status(418).send('spa') })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  close = () => server.close()
})
afterEach(async () => { close(); await rm(dir, { recursive: true, force: true }) })

const get = (path: string, cookie = '') => fetch(`${base}${path}`, { redirect: 'manual', headers: cookie ? { cookie } : {} })
const login = async () => {
  await store.set(CODE)
  const response = await fetch(`${base}/api/access/unlock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ code: CODE }) })
  return response.headers.get('set-cookie')!.split(';')[0]
}

describe('review previews', () => {
  it('fails closed while the access code is off', async () => {
    const response = await get('/review/demo/')
    expect(response.status).toBe(403)
    expect(await response.text()).not.toContain('Review demo')
  })

  it('redirects a browser without a session to the login page without sending the artifact', async () => {
    await store.set(CODE)
    for (const path of ['/review/demo/', '/review/demo/img/logo.svg', '/review/demo/NOTES.md', '/review/missing/']) {
      const response = await get(path, 'ruang_session=v1.99999999999999.0.forged-forged-forged-forged-forged-forged-forg')
      expect(response.status).toBe(302)
      expect(response.headers.get('location')).toBe('/')
      expect(await response.text()).not.toMatch(/Review demo|svg|Notes/)
    }
  })

  it('serves the snapshot sandboxed to a signed-in browser, including relative assets loaded from the sandbox', async () => {
    const session = await login()
    const page = await get('/review/demo/', session)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Review demo')
    expect(page.headers.get('content-security-policy')).toContain('sandbox allow-scripts')
    expect(page.headers.get('content-security-policy')).not.toContain('allow-same-origin')
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    expect(page.headers.get('cache-control')).toBe('no-store')
    // The sandboxed page has an opaque origin, so its asset requests only carry the review cookie.
    const review = page.headers.get('set-cookie')!
    expect(review).toMatch(/^ruang_review=[^;]+; Path=\/review\/; HttpOnly; Secure; SameSite=None/)
    const reviewCookie = review.split(';')[0]
    const svg = await get('/review/demo/img/logo.svg', reviewCookie)
    expect(svg.status).toBe(200)
    expect(svg.headers.get('content-type')).toContain('image/svg+xml')
    expect(svg.headers.get('content-security-policy')).toContain('sandbox allow-scripts')
    expect(await (await get('/review/demo/img/mark.png', reviewCookie)).text()).toBe('PNGDATA')
    expect((await get('/review/demo', session)).headers.get('location')).toBe('/review/demo/')
  })

  it('offers markdown and zip files as downloads', async () => {
    const session = await login()
    const notes = await get('/review/demo/NOTES.md', session)
    expect(notes.status).toBe(200)
    expect(notes.headers.get('content-disposition')).toMatch(/^attachment; filename="NOTES.md"/)
    expect(await notes.text()).toBe('# Notes')
    expect((await get('/review/demo/bundle.zip', session)).headers.get('content-disposition')).toMatch(/^attachment/)
  })

  it('lets the sandboxed page download, and offers any allowed asset as a download on ?download=1', async () => {
    const session = await login()
    expect((await get('/review/demo/', session)).headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts allow-downloads;/)
    const inline = await get('/review/demo/img/logo.svg', session)
    expect(inline.headers.get('content-disposition')).toBeNull()
    const svg = await get('/review/demo/img/logo.svg?download=1', session)
    expect(svg.status).toBe(200)
    expect(svg.headers.get('content-disposition')).toMatch(/^attachment; filename="logo.svg"/)
    expect(svg.headers.get('content-security-policy')).toContain('sandbox allow-scripts allow-downloads')
    expect(await svg.text()).toContain('<svg')
    for (const path of ['demo/source.ts?download=1', 'demo/.env?download=1', 'demo/escape/secret.html?download=1']) {
      const response = await get(`/review/${path}`, session)
      expect(response.status, path).toBe(404)
      expect(await response.text()).not.toMatch(/SECRET/)
    }
    await store.set('another-long-code')
    expect((await get('/review/demo/img/logo.svg?download=1', session)).status).toBe(302)
  })

  it('rejects hidden files, other file types, traversal and symlinks out of the snapshot', async () => {
    const session = await login()
    for (const path of ['demo/.env', 'demo/source.ts', 'demo/%2e%2e%2fdemo%2findex.html','demo/..%2f..%2fworkspace/secret.html', 'demo/escape/secret.html', 'linked/secret.html', 'Demo/', 'missing/']) {
      const response = await get(`/review/${path}`, session)
      expect(response.status, path).toBe(404)
      expect(await response.text()).not.toMatch(/SECRET/)
    }
  })

  it('stops accepting the review cookie once the code changes, and clears it on lock', async () => {
    const session = await login()
    const reviewCookie = (await get('/review/demo/', session)).headers.get('set-cookie')!.split(';')[0]
    const lock = await fetch(`${base}/api/access/lock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ruang-request': '1', cookie: session }, body: '{}' })
    expect(lock.headers.get('set-cookie')).toMatch(/ruang_review=; Path=\/review\/;.*Max-Age=0/)
    await store.set('another-long-code')
    expect((await get('/review/demo/', reviewCookie)).status).toBe(302)
  })
})
