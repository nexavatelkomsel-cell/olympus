import express from 'express'
import { expect, test } from 'vitest'
import type { AddressInfo } from 'node:net'
import { installTaskAttachments } from './task-attachments.js'
import { AccessStore, installAccess } from './access.js'
import { OPEN } from './profile-lock.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('lists attachments only for an unlocked assignee and protects writes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'attachment-api-'))
  const access = new AccessStore(dir); await access.set('correct-horse-battery')
  let hidden = false
  const run = async (args: string[]) => args.includes('show') ? JSON.stringify({ task: { assignee: 'developer' } }) : JSON.stringify([{ id: 1, filename: 'brief.pdf', size: 3 }])
  const app = express(); installAccess(app, access)
  installTaskAttachments(app, async () => hidden ? { ...OPEN, hidden: new Set(['developer']) } : OPEN, access, run)
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    const unlock = await fetch(`${base}/api/access/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ code: 'correct-horse-battery' }) })
    const cookie = unlock.headers.get('set-cookie')!.split(';')[0]
    const url = `${base}/api/tasks/t_123/attachments?board=adelia-landing`
    expect((await fetch(url)).status).toBe(401)
    expect(await (await fetch(url, { headers: { cookie } })).json()).toEqual({ files: [{ id: 1, name: 'brief.pdf', size: 3 }] })
    hidden = true
    expect((await fetch(url, { headers: { cookie } })).status).toBe(423)
    hidden = false
    expect((await fetch(url, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(403)
  } finally { await new Promise<void>(r => server.close(() => r())); rmSync(dir, { recursive: true, force: true }) }
})
test('rejects invalid task identifiers before invoking Hermes', async () => {
  const app = express(); installTaskAttachments(app, async () => ({ all: false, hidden: new Set<string>() } as never))
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/tasks/--help/attachments`)
    expect(response.status).toBe(400)
  } finally { server.close() }
})
