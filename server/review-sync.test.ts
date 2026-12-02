import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { renderMarkdown, syncReview } from './review-sync.js'

test('publishes a standalone research deck without a mockup', () => {
  const root = mkdtempSync(join(tmpdir(), 'deck-review-')); const ws = join(root, 'ws'); const reviews = join(root, 'reviews')
  mkdirSync(join(ws, 'research'), { recursive: true })
  writeFileSync(join(ws, 'research', 'index.html'), '<h1>Benchmark</h1>')
  expect(syncReview(ws, reviews, 'p')).toEqual(['research/'])
  expect(readFileSync(join(reviews, 'p', 'research', 'index.html'), 'utf8')).toContain('Benchmark')
  expect(readFileSync(join(reviews, 'p', 'index.html'), 'utf8')).toContain('Riset &amp; Benchmark')
})

test('renders markdown safely', () => {
  const html = renderMarkdown('# Judul\n- **a** `b`\n\n| x | y |\n|---|---|\n| 1 | 2 |\n<script>alert(1)</script>')
  expect(html).toContain('<h1>Judul</h1>')
  expect(html).toContain('<li><strong>a</strong> <code>b</code></li>')
  expect(html).toContain('<td>1</td>')
  expect(html).not.toContain('<script>')
})

test('syncs docs and curated design into the review folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'review-sync-')); const ws = join(root, 'ws'); const reviews = join(root, 'reviews')
  mkdirSync(join(ws, 'design', 'assets'), { recursive: true })
  writeFileSync(join(ws, 'PRD.md'), '# PRD'); writeFileSync(join(ws, 'design', 'index.html'), '<h1>m</h1>'); writeFileSync(join(ws, 'design', 'kv.html'), 'kv')
  writeFileSync(join(ws, 'design', 'assets', 'app.js'), ''); writeFileSync(join(ws, 'design', 'check.py'), ''); writeFileSync(join(ws, 'design', '.env'), 'x')
  expect(syncReview(ws, reviews, 'p')).toEqual(['design/', 'design/kv.html', 'PRD.html', 'PRD.md'])
  const out = join(reviews, 'p')
  expect(readFileSync(join(out, 'PRD.html'), 'utf8')).toContain('<h1>PRD</h1>')
  expect(existsSync(join(out, 'design', 'assets', 'app.js'))).toBe(true)
  expect(existsSync(join(out, 'design', 'check.py'))).toBe(false)
  expect(existsSync(join(out, 'design', '.env'))).toBe(false)
  expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('href="design/"')
  expect(syncReview(join(root, 'empty'), reviews, 'q')).toEqual([])
})
