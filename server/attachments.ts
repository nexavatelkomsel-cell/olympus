import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AccessError } from './access.js'

export interface Attachment { name: string; path: string; size: number }
export const MAX_FILE_BYTES = 20 * 1024 * 1024
export function saveAttachments(value: unknown, dir: string): Attachment[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 5) throw new AccessError('Maximum 5 attachments per request.', 400)
  const decoded = value.map((file: unknown) => {
    const item = file as Record<string, unknown> | null
    if (typeof item?.name !== 'string' || !item.name.trim() || item.name.length > 180 || /[\\/\x00-\x1f]/.test(item.name) || item.name === '.' || item.name === '..') throw new AccessError('Invalid attachment filename.', 400) // eslint-disable-line no-control-regex
    if (typeof item.data !== 'string' || item.data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.data)) throw new AccessError('Invalid file data or file exceeds 20 MB.', 400)
    const bytes = Buffer.from(item.data, 'base64')
    if (bytes.length > MAX_FILE_BYTES) throw new AccessError('File exceeds 20 MB.', 413)
    return { name: item.name.trim(), bytes }
  })
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return decoded.map(({ name, bytes }) => {
    const path = join(dir, `${randomUUID()}-${name.replace(/[^A-Za-z0-9._-]/g, '_')}`)
    writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
    return { name, path, size: bytes.length }
  })
}
