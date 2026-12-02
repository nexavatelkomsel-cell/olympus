import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpathSync, rmSync } from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import express, { type Express, type Request, type Response } from 'express'
import { AccessError, AccessStore, accessConfigDir } from './access.js'
import { saveAttachments } from './attachments.js'
import { hermesRoot } from './folders.js'
import { BOARD_SLUG, TASK_ID } from './mission-control.js'
import { isHidden, type Privacy } from './profile-lock.js'
const exec = promisify(execFile)
type Run = (args: string[]) => Promise<string>
const runHermes: Run = async args => (await exec('hermes', ['kanban', ...args], { timeout: 20000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })).stdout
interface FileRecord { id: number; filename: string; size: number; stored_path: string }
export function installTaskAttachments(app: Express, privacyOf: (request: Request) => Promise<Privacy>, access = new AccessStore(), run: Run = runHermes) {
  const base = '/api/tasks/:id/attachments'
  const route = (handler: (request: Request, response: Response, args: string[]) => Promise<void>) => async (request: Request, response: Response) => {
    try {
      const id = String(request.params.id), board = request.query.board ?? 'default'
      if (!TASK_ID.test(id) || typeof board !== 'string' || !BOARD_SLUG.test(board)) throw new AccessError('Invalid task or board.', 400)
      if (!(await access.state()).enabled) throw new AccessError('Enable and unlock an access code first.', 403)
      if (request.method === 'POST' && request.get('x-ruang-request') !== '1') throw new AccessError('Missing request header.', 403)
      const args = ['--board', board]
      const detail = JSON.parse(await run([...args, 'show', id, '--json'])) as { task?: { assignee?: string } }
      if (!detail.task) throw new AccessError('Unknown task.', 404)
      if (isHidden(await privacyOf(request), detail.task.assignee)) throw new AccessError('Unlock the assigned agent first.', 423)
      await handler(request, response, args)
    } catch (error) { response.status(error instanceof AccessError ? error.status : 503).json({ error: error instanceof AccessError ? error.message : 'Hermes attachments unavailable. Retry later.' }) }
  }
  app.get(base, route(async (request, response, args) => {
    const files = JSON.parse(await run([...args, 'attachments', String(request.params.id), '--json'])) as FileRecord[]
    response.json({ files: files.map(file => ({ id: file.id, name: file.filename, size: file.size })) })
  }))
  app.get(`${base}/:attachmentId`, route(async (request, response, args) => {
    const files = JSON.parse(await run([...args, 'attachments', String(request.params.id), '--json'])) as FileRecord[]
    const file = files.find(file => String(file.id) === request.params.attachmentId)
    if (!file) throw new AccessError('Unknown attachment.', 404)
    const path = realpathSync(file.stored_path), root = realpathSync(join(hermesRoot(), 'kanban'))
    const rel = relative(root, path)
    if (rel.startsWith('..') || isAbsolute(rel)) throw new AccessError('Attachment path unavailable.', 403)
    response.set('X-Content-Type-Options', 'nosniff').download(path, file.filename)
  }))
  app.post(base, express.json({ limit: '141mb' }), route(async (request, response, args) => {
    const files = saveAttachments(request.body?.attachments, join(accessConfigDir(), 'uploads'))
    if (!files.length) throw new AccessError('Choose at least one file.', 400)
    let attached = 0
    try {
      for (const file of files) {
        // Unique stored names preserve older attachments with the same original filename.
        await run([...args, 'attach', String(request.params.id), file.path, '--name', file.path.split(/[\\/]/).pop()!, '--author', 'user'])
        attached++
      }
      response.status(201).json({ attached })
    } catch { throw new AccessError(`${attached} file(s) attached; remaining upload failed. Retry only unattached files.`, 503) }
    finally { for (const file of files) rmSync(file.path, { force: true }) }
  }))
}
