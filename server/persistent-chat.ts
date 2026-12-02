import { spawn, type ChildProcess } from 'node:child_process'
interface Result { type: string; session_id?: string; text?: string; error?: string; exit_code: number }
interface Worker { child: ChildProcess; busy: boolean; sessionId?: string; idle?: NodeJS.Timeout; accept?: (event: Result) => void; fail?: (error: Error) => void }
/** Private stdio only. One serialized worker per profile; failures never replay prompts. */
export class PersistentChat {
  private workers = new Map<string, Worker>()
  private closed = false
  constructor(private launch = (agent: string) => spawn('/opt/hermes/.venv/bin/python', ['/app/deploy/hermes-chat-worker.py', agent], { cwd: process.env.RUANG_WORKSPACE_DIR || '/opt/data/workspace/projects', shell: false, stdio: ['pipe', 'pipe', 'pipe'] }), private idleMs = 10 * 60 * 1000) {}
  private stop(agent: string, worker: Worker) {
    clearTimeout(worker.idle)
    if (this.workers.get(agent) === worker) this.workers.delete(agent)
    worker.child.kill('SIGTERM')
    const kill = setTimeout(() => worker.child.kill('SIGKILL'), 2000); kill.unref()
    worker.child.once('close', () => clearTimeout(kill))
  }
  close() { this.closed = true; for (const [agent, worker] of this.workers) { worker.fail?.(new Error('Transport closed')); this.stop(agent, worker) } }
  turn(agent: string, input: string, sessionId: string | undefined, timeoutMs: number): Promise<Result> {
    if (this.closed) return Promise.reject(new Error('Transport closed'))
    let worker = this.workers.get(agent)
    if (worker?.busy) return Promise.reject(new Error('Profile already running'))
    if (worker && worker.sessionId !== sessionId) { this.stop(agent, worker); worker = undefined }
    if (!worker) {
      const child = this.launch(agent)
      worker = { child, busy: false }; this.workers.set(agent, worker)
      const current = worker
      let pending = ''
      child.stdout?.setEncoding('utf8')
      child.stdout?.on('data', (chunk: string) => {
        pending += chunk
        if (pending.length > 256000) { current.fail?.(new Error('Oversized transport response')); this.stop(agent, current); return }
        const lines = pending.split('\n'); pending = lines.pop() ?? ''
        for (const line of lines) {
          try { const event = JSON.parse(line); if (event.type === 'result') current.accept?.(event) }
          catch { current.fail?.(new Error('Invalid transport response')); this.stop(agent, current) }
        }
      })
      // Diagnostics/tools are never bubbles. Always drain stderr, never retain secrets.
      child.stderr?.resume()
      const failed = () => { current.fail?.(new Error('Hermes worker exited')); this.stop(agent, current) }
      child.once('error', failed); child.once('close', failed); child.stdin?.on('error', failed)
    }
    const current = worker
    current.busy = true; clearTimeout(current.idle)
    return new Promise((resolve, reject) => {
      const finish = (error?: Error, result?: Result) => {
        clearTimeout(timer); current.accept = undefined; current.fail = undefined; current.busy = false
        if (error) { this.stop(agent, current); reject(error) }
        else { current.idle = setTimeout(() => this.stop(agent, current), this.idleMs); current.idle.unref(); resolve(result!) }
      }
      const timer = setTimeout(() => finish(new Error('Hermes time limit exceeded')), timeoutMs); timer.unref()
      current.accept = result => { current.sessionId = result.session_id; finish(undefined, result) }; current.fail = error => finish(error)
      current.child.stdin?.write(`${JSON.stringify({ input, sessionId })}\n`)
    })
  }
}
export const persistentChat = new PersistentChat()
process.once('exit', () => persistentChat.close())
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => { persistentChat.close(); process.exit(0) })
