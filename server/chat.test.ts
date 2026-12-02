import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { afterEach, expect, test } from 'vitest'
import { ChatStore, MAX_STEPS, SESSION_TURNS, chatPolicy, groupPolicy, installChat, nextAgent, slugify, withAttachments } from './chat.js'
import express from 'express'
import { AccessStore, issueToken } from './access.js'
import { OPEN } from './profile-lock.js'
import type { AddressInfo } from 'node:net'
import { readFileSync, writeFileSync } from 'node:fs'
const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })))
function directory() { const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'ruang-chat-')); dirs.push(dir); return dir }
test('persists conversation and resumes the actual Hermes session through stdin', async () => {
  const dir = directory(), calls: string[][] = []
  const store = new ChatStore(dir, { launch: (_agent, args) => {
    calls.push(args)
    return spawn(process.execPath, ['-e', 'process.stdin.resume(); process.stdin.on("end", () => { console.log(JSON.stringify({type:"result",session_id:"20261014_test",response:"Halo"})) })'])
  }, context: async () => 'Board existing; workspace /srv/projects/a' })
  store.submit('perseus', 'Rencana')
  await expect.poll(() => store.history('perseus').messages.at(-1)?.status).toBe('done')
  expect(store.history('perseus').messages.at(-1)?.text).toBe('Halo\n')
  const restarted = new ChatStore(dir, { launch: (_agent, args) => { calls.push(args); return spawn(process.execPath, ['-e', 'process.stdin.resume(); process.stdin.on("end",()=>console.log("Selesai"))']) }, context: async () => '' })
  restarted.submit('perseus', 'Lanjut')
  await expect.poll(() => restarted.history('perseus').messages.at(-1)?.status).toBe('done')
  expect(calls[0]).toEqual(expect.arrayContaining(['--query-file', '-', '-Q', '--source', 'tool']))
  expect(calls[1]).toEqual(expect.arrayContaining(['--resume', '20261014_test']))
  expect(restarted.history('perseus').messages).toHaveLength(4)
})
test('validates input and conflicts only for the busy agent', async () => {
  const store = new ChatStore(directory(), { context: async () => '', launch: () => spawn(process.execPath, ['-e', 'setTimeout(()=>console.log("ok"),100)']) })
  for (const text of ['', 'x'.repeat(16001), '\0']) expect(() => store.submit('hephaestus', text)).toThrow()
  expect(() => store.submit('../escape', 'ok')).toThrow()
  store.submit('hephaestus', 'ok')
  expect(() => store.submit('hephaestus', 'again')).toThrow('running')
  expect(() => store.submit('hydra', 'ok')).not.toThrow()
  await expect.poll(() => store.history('hephaestus').messages.at(-1)?.status).toBe('done')
  await expect.poll(() => store.history('hydra').messages.at(-1)?.status).toBe('done')
})
test('redacts split secrets, recovers interrupted requests and bounds child lifetime', async () => {
  const dir = directory()
  const store = new ChatStore(dir, { context: async () => '', launch: () => spawn(process.execPath, ['-e', 'process.stdout.write("api_key=super"); setTimeout(()=>{process.stdout.write("secretvalue\\n");process.exitCode=1},20)']) })
  store.submit('hephaestus', 'api_key=privatevalue')
  await expect.poll(() => store.history('hephaestus').messages.at(-1)?.status).toBe('failed')
  expect(readFileSync(join(dir, 'conversations.json'), 'utf8')).not.toMatch(/supersecretvalue|privatevalue/)
  const data = JSON.parse(readFileSync(join(dir, 'conversations.json'), 'utf8'))
  data.hephaestus.messages.at(-1).status = 'pending'
  writeFileSync(join(dir, 'conversations.json'), JSON.stringify(data))
  expect(new ChatStore(dir).history('hephaestus').messages.at(-1)?.status).toBe('interrupted')
  const bounded = new ChatStore(directory(), { lifetimeMs: 100, context: async () => '', launch: () => spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)']) })
  bounded.submit('hephaestus', 'ok')
  await expect.poll(() => bounded.history('hephaestus').messages.at(-1)?.status).toBe('failed')
})
test('routes enforce access sessions, origin header, roster and PIN privacy', async () => {
  const dir = directory(), access = new AccessStore(join(dir, 'access'))
  const store = new ChatStore(dir, { profiles: async () => ['perseus', 'hephaestus'], context: async () => '', launch: () => spawn(process.execPath, ['-e', 'console.log("ok")']) })
  let locked = false
  const app = express(); installChat(app, async () => locked ? { ...OPEN, hidden: new Set(['hephaestus']) } : OPEN, store, access)
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`
  const post = (agent = 'hephaestus', cookie = '', header = true) => fetch(`${base}/${agent}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...(header ? { 'x-ruang-request': '1' } : {}) }, body: JSON.stringify({ message: 'Halo' }) })
  try {
    expect((await post()).status).toBe(403)
    const file = await access.set('correct-horse-battery'), cookie = `ruang_session=${issueToken(file, false)}`
    expect((await post()).status).toBe(401)
    expect((await post('hephaestus', cookie, false)).status).toBe(403)
    expect((await post('unknown', cookie)).status).toBe(404)
    locked = true
    expect((await post('hephaestus', cookie)).status).toBe(423)
    expect((await fetch(`${base}/hephaestus`)).status).toBe(423)
    const roster = await (await fetch(base)).json() as { agents: unknown[] }
    expect(roster.agents).toContainEqual({ profile: 'hephaestus', locked: true })
    locked = false
    expect((await post('hephaestus', cookie)).status).toBe(202)
    await expect.poll(() => store.history('hephaestus').messages.at(-1)?.status).toBe('done')
    expect((await (await fetch(`${base}/hephaestus`)).json() as { messages: unknown[] }).messages).toHaveLength(2)
  } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
})
test('captures init session IDs and reports provider errors without tool traces', async () => {
  const store = new ChatStore(directory(), { context: async () => '', launch: () => spawn(process.execPath, ['-e', 'console.log(JSON.stringify({type:"system",session_id:"20261014_init"})); console.log(JSON.stringify({type:"tool_result",output:"private tool trace"})); console.log(JSON.stringify({type:"result",text:"",error:"Unknown provider",exit_code:1})); process.exitCode=1']) })
  store.submit('zeus', 'Halo')
  await expect.poll(() => store.history('zeus').messages.at(-1)?.status).toBe('failed')
  expect(store.history('zeus').sessionId).toBe('20261014_init')
  expect(store.history('zeus').messages.at(-1)?.text).toContain('Unknown provider')
  expect(store.history('zeus').messages.at(-1)?.text).not.toContain('private tool trace')
})
test('asks before adding a detected new project, then opens a project group only after Ya', async () => {
  const prompts: Record<string, string> = {}
  const store = new ChatStore(directory(), { profiles: async () => ['default', 'perseus', 'hephaestus'], boards: async () => [], workspaceDir: directory(), context: async () => '', launch: (agent) => {
    const child = spawn(process.execPath, ['-e', `let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>console.log(JSON.stringify({type:'result',response:${JSON.stringify(agent)}==='hephaestus'?'[[NEW_PROJECT:Toko Kopi]] Aplikasi kasir':'PRD siap, mohon approve.'})))`])
    let input = ''; const write = child.stdin!.end.bind(child.stdin!)
    child.stdin!.end = ((chunk: string) => { input = chunk; prompts[agent] = input; return write(chunk) }) as never
    return child
  } })
  store.submit('hephaestus', 'Buatkan aplikasi kasir toko kopi')
  await expect.poll(() => store.history('hephaestus').messages.at(-1)?.status).toBe('done')
  const question = store.history('hephaestus').messages.at(-1)!
  expect(question.confirm).toEqual({ project: 'Toko Kopi' })
  expect(question.text).toContain('Terdeteksi proyek baru')
  expect(prompts['perseus']).toBeUndefined()
  expect((await store.confirm('hephaestus', question.id, true)).group).toBe('toko-kopi')
  await expect(store.confirm('hephaestus', question.id, true)).rejects.toThrow()
  await expect.poll(() => store.groupHistory('toko-kopi').messages.at(-1)?.status).toBe('done')
  expect(prompts['perseus']).toContain('Buatkan aplikasi kasir toko kopi')
  expect(prompts['perseus']).toContain('project group "toko-kopi"')
  expect(store.groupHistory('toko-kopi').messages.map(message => message.author)).toEqual(['system', 'human', 'perseus'])
  expect((await store.groupList()).map(group => group.slug)).toEqual(['toko-kopi'])
})
test('group chains agents by @tag without human "lanjut", and stops at the step cap', async () => {
  const order: string[] = []
  const replies: Record<string, string> = { perseus: 'PRD disetujui, giliran @hephaestus', hephaestus: 'Build lulus. @perseus', hydra: 'x' }
  const store = new ChatStore(directory(), { profiles: async () => ['perseus', 'hephaestus', 'hydra'], boards: async () => [{ slug: 'adelia', name: 'Adelia' }], workspaceDir: directory(), launch: (agent) => { order.push(agent); return spawn(process.execPath, ['-e', `console.log(JSON.stringify({type:'result',text:${JSON.stringify(replies[agent])}}))`]) } })
  expect(await store.hasGroup('adelia')).toBe(true)
  await store.post('adelia', 'Approve PRD')
  await expect.poll(() => store.groupHistory('adelia').messages.at(-1)?.author, { timeout: 15000 }).toBe('system')
  expect(order.length).toBe(MAX_STEPS)
  expect(order.slice(0, 3)).toEqual(['perseus', 'hephaestus', 'perseus'])
  expect(store.groupHistory('adelia').messages.at(-1)?.text).toContain('lanjut')
  order.length = 0
  await store.post('adelia', 'cek @qa ya')
  await expect.poll(() => store.groupHistory('adelia').running, { timeout: 5000 }).toBeUndefined()
  expect(order).toEqual(['hydra'])
}, 20000)
test('nextAgent picks the last tag naming another team member', () => {
  const roster = ['perseus', 'hephaestus', 'hydra']
  expect(nextAgent('@hephaestus selesai, lanjut @qa.', roster, 'hephaestus')).toBe('hydra')
  expect(nextAgent('email a@hephaestus.com @pm', roster, 'hephaestus')).toBe('perseus')
  expect(nextAgent('menunggu approval human', roster, 'perseus')).toBeUndefined()
  expect(nextAgent('saya @perseus', roster, 'perseus')).toBeUndefined()
  expect(slugify('Toko Kopi Ñ!')).toBe('toko-kopi-n')
})
test('lists the last message of each agent for the sidebar', async () => {
  const store = new ChatStore(directory(), { profiles: async () => ['hephaestus', 'hydra'], context: async () => '', launch: () => spawn(process.execPath, ['-e', 'console.log("halo dev")']) })
  store.submit('hephaestus', 'Hai')
  await expect.poll(() => store.history('hephaestus').messages.at(-1)?.status).toBe('done')
  expect(store.last('hephaestus')?.text).toContain('halo dev')
  expect(store.last('hydra')).toBeUndefined()
})
test('injects board preservation, PM ownership and approval rules', () => {
  expect(chatPolicy('hephaestus')).toContain('Only perseus')
  expect(chatPolicy('perseus')).toContain('NEW cards')
  expect(chatPolicy('perseus')).toContain('python3 /app/deploy/publish.py')
  expect(groupPolicy('hephaestus', 'toko', '/w/toko', [])).toContain('https://olympus.mopd.io/sites/<slug>/')
  expect(groupPolicy('hephaestus', 'toko', '/w/toko', [])).not.toContain('nexava.id')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('finished, polished themed website')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('Skip Kanban cards and PROJECT.md')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('4:5 (1080x1350)')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('telkomsel-web-design')
  expect(groupPolicy('perseus', 'toko', '/w/toko', [])).toContain('must not ask for approval while benchmark')
  expect(groupPolicy('athena', 'toko', '/w/toko', [])).toContain('--initial-status running')
  expect(groupPolicy('athena', 'toko', '/w/toko', [])).toContain('no fixed line limit')
  expect(groupPolicy('hephaestus', 'toko', '/w/toko', [])).toContain('needs explicit human approval first')
  expect(groupPolicy('athena', 'toko', '/w/toko', [])).toContain('time-boxed to about 10 minutes')
  expect(chatPolicy('hephaestus')).toContain('/opt/ruang/vps/config')
  expect(chatPolicy('perseus')).toContain('olympus.mopd.io/review/<board slug>')
  expect(chatPolicy('perseus')).toContain('original .md download')
  expect(chatPolicy('perseus')).toContain('no markdown bold')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('https://olympus.mopd.io/review/toko/')
  expect(groupPolicy('laufey', 'toko', '/w/toko', [])).toContain('"Hasil verifikasi:"')
})

test('rotates a long DM session and carries recent bubbles into the fresh one', async () => {
  const calls: string[][] = [], inputs: string[] = []
  const store = new ChatStore(directory(), { context: async () => '', launch: (_agent, args) => {
    calls.push(args)
    const child = spawn(process.execPath, ['-e', 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{console.log(JSON.stringify({type:"result",session_id:"s1",response:"ok"}));console.error(JSON.stringify({type:"echo",input:s}))})'])
    child.stderr?.on('data', (d: Buffer) => inputs.push(String(d)))
    return child
  } })
  for (let turn = 1; turn <= SESSION_TURNS + 1; turn++) {
    store.submit('perseus', `pesan ${turn}`)
    await expect.poll(() => store.history('perseus').messages.at(-1)?.status).toBe('done')
  }
  expect(calls[1]).toContain('--resume')
  expect(calls[SESSION_TURNS - 1]).toContain('--resume')
  expect(calls[SESSION_TURNS]).not.toContain('--resume')
  expect(inputs.join('')).toContain('Recent conversation (fresh session)')
})
test('group history survives a server restart when DM conversations also exist', async () => {
  const dir = directory(), options = { profiles: async () => ['perseus'], boards: async () => [], workspaceDir: directory(), context: async () => '', launch: () => spawn(process.execPath, ['-e', 'console.log(JSON.stringify({type:"result",response:"ok"}))']) }
  const store = new ChatStore(dir, options)
  store.submit('perseus', 'halo')
  await store.post('toko', 'buat toko')
  await expect.poll(() => store.groupHistory('toko').messages.at(-1)?.status).toBe('done')
  const restarted = new ChatStore(dir, options)
  expect(restarted.groupHistory('toko').messages.some(message => message.text === 'buat toko')).toBe(true)
})
test('composer attachments are saved and their paths appended to the message', () => {
  const dir = directory()
  expect(withAttachments({ message: 'Halo' }, dir)).toBe('Halo')
  const text = withAttachments({ message: '', attachments: [{ name: 'brief.txt', data: Buffer.from('isi').toString('base64') }] }, dir) as string
  expect(text).toMatch(/^Lihat lampiran\.\n\nLampiran:\n- brief\.txt: .*brief\.txt$/)
  expect(readFileSync(text.split(': ').at(-1)!, 'utf8')).toBe('isi')
  expect(() => withAttachments({ message: 'x', attachments: [{ name: '../a', data: 'aXNp' }] }, dir)).toThrow('Invalid attachment filename.')
})
