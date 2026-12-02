import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { afterEach, expect, test } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { AccessStore, installAccess } from './access.js'
import { ProjectStore, installProjects } from './projects.js'

const dirs: string[] = []
afterEach(() => { dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })) })
function store() {
  const dir = mkdtempSync(join(tmpdir(), 'ruang-project-')); dirs.push(dir)
  return new ProjectStore(dir, join(dir, 'work'), () => spawn(process.execPath, ['-e', 'setTimeout(() => console.log("PM selesai"), 100)']))
}
test('passes uploaded reference paths to PM and persists their metadata', async () => {
  const base = store(); let prompt = ''
  const jobs = new ProjectStore(base.dir, base.workspaceDir, (text) => { prompt = text; return spawn(process.execPath, ['-e', 'console.log("OK")']) })
  jobs.submit({ title: 'Reference', request: 'Use reference', attachments: [{ name: 'brief.txt', data: 'aGk=' }] })
  await expect.poll(() => jobs.list()[0]?.status).toBe('done')
  expect(jobs.list()[0].attachments?.[0].name).toBe('brief.txt')
  expect(prompt).toContain(JSON.stringify(jobs.list()[0].attachments![0].path))
  expect(readFileSync(jobs.list()[0].attachments![0].path, 'utf8')).toBe('hi')
  expect(prompt).toContain('never replace, delete or reset old cards')
  expect(prompt).toContain('existing board and workspace')

})
test('validates requests before accepting work', () => {
  const jobs = store()
  for (const body of [null, {}, { title: 'x', request: '' }, { title: 'x', request: 'x'.repeat(16001) }, { title: 'x', request: 'ok', projectId: '../escape' }]) expect(() => jobs.submit(body)).toThrow()
  expect(jobs.list()).toEqual([])
})
test('rejects concurrent work, persists response and reuses workspace for follow-up', async () => {
  const jobs = store()
  const first = jobs.submit({ title: 'Aplikasi', request: 'Buat rencana' })
  expect(first.status).toBe('queued')
  expect(() => jobs.submit({ title: 'Other', request: 'Other' })).toThrow('already running')
  await expect.poll(() => jobs.list()[0]?.status).toBe('done')
  expect(jobs.list()[0].response).toContain('PM selesai')
  expect(readFileSync(join(jobs.dir, `${first.id}.log`), 'utf8')).toContain('PM selesai')
  const next = jobs.submit({ title: 'Persetujuan', request: 'Saya menyetujui rencana', projectId: first.projectId })
  expect(next.projectId).toBe(first.projectId)
  await expect.poll(() => jobs.list()[0]?.status).toBe('done')
})
test('requires enabled access, a session and same-origin header', async () => {
  const jobs = store(), access = new AccessStore(join(jobs.dir, 'access'))
  const app = express(); installAccess(app, access); installProjects(app, access, jobs)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = (cookie = '', header = true) => fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...(header ? { 'x-ruang-request': '1' } : {}) }, body: JSON.stringify({ title: 'Test', request: 'Rencana' }) })
  try {
    expect((await post()).status).toBe(403)
    await access.set('correct-horse-battery')
    expect((await post()).status).toBe(401)
    const unlock = await fetch(`${base}/api/access/unlock`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ code: 'correct-horse-battery' }) })
    const cookie = unlock.headers.get('set-cookie')!.split(';')[0]
    expect((await post(cookie, false)).status).toBe(403)
    expect((await post(cookie)).status).toBe(202)
    expect((await post(cookie)).status).toBe(409)
    await expect.poll(() => jobs.list()[0]?.status).toBe('done')
    const history = await fetch(`${base}/api/projects`, { headers: { cookie } })
    const body = await history.json() as { jobs: { response: string }[] }
    expect(body.jobs[0].response).toContain('PM selesai')
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())) }
})
test('redacts secrets split across process chunks before persisting logs', async () => {
  const base = store()
  const jobs = new ProjectStore(base.dir, base.workspaceDir, () => spawn(process.execPath, ['-e', 'process.stdout.write("api_key=super"); setTimeout(() => { process.stdout.write("secretvalue\\n"); process.exitCode = 1 }, 20)']))
  const job = jobs.submit({ title: 'Secret', request: 'Check logs' })
  await expect.poll(() => jobs.list()[0]?.status).toBe('failed')
  expect(jobs.list()[0].response).toContain('[redacted]')
  expect(readFileSync(join(jobs.dir, `${job.id}.log`), 'utf8')).not.toContain('supersecretvalue')
})
test('marks unfinished requests interrupted on restart without rerunning', () => {
  const jobs = store()
  writeFileSync(join(jobs.dir, 'jobs.json'), JSON.stringify([{ id: 'old', projectId: 'old', title: 'old', request: 'old', status: 'running', response: '', createdAt: '' }]))
  const restarted = new ProjectStore(jobs.dir, jobs.workspaceDir, () => { throw new Error('Must not rerun') })
  expect(restarted.list()[0].status).toBe('interrupted')
})

