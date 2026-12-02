import { spawn } from 'node:child_process'
import { expect, test } from 'vitest'
import { PersistentChat } from './persistent-chat.js'
const fixture = `const rl=require('readline').createInterface({input:process.stdin});rl.on('line',l=>{const q=JSON.parse(l);if(q.input==='crash')process.exit(2);if(q.input==='hang')return;console.log(JSON.stringify({type:'result',text:String(process.pid),session_id:q.sessionId||'fixture',exit_code:0}))})`
const launch = () => spawn(process.execPath, ['-e', fixture])
test('reuses child per profile, isolates profiles, closes idle children', async () => {
  const pool = new PersistentChat(launch, 50)
  try {
    const a = await pool.turn('athena', 'one', undefined, 1000)
    expect((await pool.turn('athena', 'two', a.session_id, 1000)).text).toBe(a.text)
    expect((await pool.turn('hydra', 'one', undefined, 1000)).text).not.toBe(a.text)
    await new Promise(resolve => setTimeout(resolve, 120))
    expect((await pool.turn('athena', 'three', a.session_id, 1000)).text).not.toBe(a.text)
  } finally { pool.close() }
})
test('crash and timeout reject once without replay; next request starts cleanly', async () => {
  let launches = 0
  const pool = new PersistentChat(() => { launches++; return launch() }, 10000)
  try {
    await expect(pool.turn('athena', 'crash', undefined, 1000)).rejects.toThrow()
    expect(launches).toBe(1)
    await expect(pool.turn('athena', 'hang', undefined, 50)).rejects.toThrow('time')
    expect(launches).toBe(2)
    expect((await pool.turn('athena', 'ok', undefined, 1000)).exit_code).toBe(0)
    expect(launches).toBe(3)
    pool.close()
    await expect(pool.turn('athena', 'ok', undefined, 1000)).rejects.toThrow('closed')
  } finally { pool.close() }
})
