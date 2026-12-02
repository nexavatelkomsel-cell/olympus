import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { afterEach, expect, it } from 'vitest'
import { installPublicPreviews, publicTarget } from './public-preview.js'

const dirs: string[] = [], servers: Server[] = []
afterEach(() => { dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })); servers.splice(0).forEach(server => server.close()) })
const workspace = (port: number) => { const dir = mkdtempSync(join(tmpdir(), 'ws-')); dirs.push(dir); mkdirSync(join(dir, 'toko-kopi')); writeFileSync(join(dir, 'toko-kopi', 'preview.json'), JSON.stringify({ port })); return dir }
const listen = (server: Server, port = 0) => new Promise<number>(resolve => { servers.push(server); server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)) })

it('maps only safe project subdomains to their recorded preview port', () => {
  const dir = workspace(4142)
  expect(publicTarget('toko-kopi.nexava.id', 'nexava.id', dir)).toEqual({ slug: 'toko-kopi', port: 4142 })
  expect(publicTarget('TOKO-KOPI.nexava.id:443', 'nexava.id', dir)?.port).toBe(4142)
  expect(publicTarget('lain.nexava.id', 'nexava.id', dir)).toEqual({ slug: 'lain', port: undefined })
  for (const host of ['virtual-office.nexava.id', 'nexava.id', 'evilnexava.id', undefined]) expect(publicTarget(host, 'nexava.id', dir)).toBeUndefined()
  for (const host of ['bridge.nexava.id', 'mecha-lab.nexava.id', 'a.b.nexava.id', '..nexava.id']) expect(publicTarget(host, 'nexava.id', dir)?.port).toBeUndefined()
  expect(publicTarget('toko-kopi.nexava.id', 'nexava.id', workspace(3001))?.port).toBeUndefined()
})

it('proxies the project host and leaves Ruang hosts alone', async () => {
  const upstreamPort = 4199
  await listen(createServer((req, res) => res.end(`app ${req.url}`)), upstreamPort)
  const app = express()
  installPublicPreviews(app, 'nexava.id', workspace(upstreamPort))
  app.get('/', (_req, res) => { res.send('ruang') })
  const port = await listen(createServer(app))
  // fetch() drops a custom Host header; use node:http.
  const get = (host: string, path = '/x?y=1') => new Promise<[number, string]>((resolve, reject) => request({ host: '127.0.0.1', port, path, headers: { host } }, res => { let body = ''; res.on('data', d => { body += d }).on('end', () => resolve([res.statusCode!, body])) }).on('error', reject).end())
  expect(await get('toko-kopi.nexava.id')).toEqual([200, 'app /x?y=1'])
  expect(await get('lain.nexava.id')).toEqual([404, 'Project not deployed'])
  expect(await get('bridge.nexava.id', '/')).toEqual([404, 'Project not deployed'])
  expect(await get('virtual-office.nexava.id', '/')).toEqual([200, 'ruang'])
})
