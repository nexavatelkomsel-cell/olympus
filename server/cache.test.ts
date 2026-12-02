import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { listProfileNames } from './folders.js'
import { cachedSource } from './mission-control.js'

it('serves stale cache instantly and refreshes once in the background', async () => {
  let calls = 0
  const source = cachedSource(async () => ++calls, 1_000)
  const t0 = Date.now()
  expect(await source(t0)).toBe(1)
  expect(await source(t0 + 500)).toBe(1) // fresh hit
  expect(await source(t0 + 1_500)).toBe(1) // stale: old value now, refresh kicked off
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(calls).toBe(2)
  expect(await source(Date.now() + 500)).toBe(2)
  expect(await source(Date.now() + 3_600_000)).toBe(2) // hours stale: still instant
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(calls).toBe(3)
})

it('keeps the last good value when a refresh fails, and retries it', async () => {
  const values = [1, -1, -1, 2]
  const source = cachedSource(async () => values.shift()!, 1_000, (value) => value > 0)
  const t0 = Date.now()
  expect(await source(t0)).toBe(1)
  expect(await source(t0 + 1_500)).toBe(1) // stale: refresh reads -1 in the background
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(await source(t0 + 1_500)).toBe(1) // bad read discarded, still expired: retries (-1)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(await source(t0 + 1_500)).toBe(1) // retries again, reads 2
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(await source(t0 + 1_500)).toBe(2)
  expect(values).toEqual([])
})

it('lists profile names from the profiles folder, default first', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ruang-profiles-'))
  expect(await listProfileNames(root)).toBeUndefined()
  for (const name of ['zeus', 'coder', '.deleted', 'default']) mkdirSync(path.join(root, 'profiles', name), { recursive: true })
  writeFileSync(path.join(root, 'profiles', 'notes.txt'), '')
  expect(await listProfileNames(root)).toEqual(['default', 'coder', 'zeus'])
  rmSync(root, { recursive: true, force: true })
})
