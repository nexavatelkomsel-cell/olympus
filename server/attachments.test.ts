import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { MAX_FILE_BYTES, saveAttachments } from './attachments.js'
const dirs: string[] = []
it('rejects traversal, malformed data and oversized uploads', () => {
  const dir = mkdtempSync(join(tmpdir(), 'uploads-')); dirs.push(dir)
  for (const file of [{ name: '../x', data: 'aGk=' }, { name: 'x', data: '!!!' }, { name: 'x', data: Buffer.alloc(MAX_FILE_BYTES + 1).toString('base64') }]) expect(() => saveAttachments([file], dir)).toThrow()
})

afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })))
it('stores arbitrary bytes under unique names without overwriting previous files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'uploads-')); dirs.push(dir)
  const files = saveAttachments([{ name: 'reference.pdf', data: 'AAEC/w==' }, { name: 'reference.pdf', data: 'aGk=' }], dir)
  expect(files[0].path).not.toBe(files[1].path)
  expect(readFileSync(files[0].path)).toEqual(Buffer.from([0, 1, 2, 255]))
})
