import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { profileMeta } from './chat.js'

test('profileMeta reads display name and role title from profile.yaml', () => {
  const root = mkdtempSync(join(tmpdir(), 'meta-'))
  mkdirSync(join(root, 'profiles', 'plutus'), { recursive: true })
  writeFileSync(join(root, 'profiles', 'plutus', 'profile.yaml'), 'description: x\ndisplay_name: Plutus\nui_meta:\n  hermes-bots:\n    title: Financial Performance\n    description: Olympus\n')
  expect(profileMeta('plutus', root)).toEqual({ name: 'Plutus', title: 'Financial Performance' })
  expect(profileMeta('missing', root)).toEqual({})
})
