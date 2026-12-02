import { spawn, type ChildProcess } from 'node:child_process'
import { persistentChat } from './persistent-chat.js'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AccessError, AccessStore, accessConfigDir, cookieValue, tokenValid } from './access.js'
import { saveAttachments } from './attachments.js'
import { syncReview } from './review-sync.js'
import express, { type Express, type Request, type Response } from 'express'
import { hermesRoot, listProfileNames } from './folders.js'
import { isHidden, type Privacy } from './profile-lock.js'
import { BOARD_SLUG, getTaskBoard, getActivity, redactLogLine } from './mission-control.js'
const clean = (text: string) => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').split('\n').map(line => redactLogLine(line, 64000)).join('\n') // eslint-disable-line no-control-regex
// ponytail: chat UI renders plain text, so markdown bold/headings show as raw asterisks; style is prompt-enforced only.
export const REPLY_STYLE = 'Reply style for a non-technical Product Owner: plain text in clear, natural Indonesian; no markdown bold, headings or tables (the chat shows raw asterisks). Start with one short status sentence. Then use plain labels with a colon, only when they have content: "Yang dikerjakan:", "Artefak:", "Hasil verifikasi:", "Catatan:", "Kegagalan:", "Urutan berikutnya:". Short "-" bullets, complete sentences, explain the impact. Avoid English jargon and internal slang (PM turn, handoff, idempoten, gate pack, FR/AN IDs); use backticks only for file paths, commands and URLs.'
export function chatPolicy(agent: string) { return `You are ${agent}. Only perseus creates projects or boards. Other agents must ask perseus. New project: create a new board. Existing project: add NEW cards; preserve all old cards and history, never clear/reset/overwrite a board. Human Product Owner must explicitly approve a presented plan before implementation, project commands, Git pushes or infrastructure changes. Initial build requests are not plan approval. After QA passes publish static public output automatically: from the direct project workspace run python3 /app/deploy/publish.py site (or dist), then verify the returned public_url with curl. Return that HTTPS URL, never localhost. Publication is part of approved deployment; no extra gate. Never publish workspace/source/secrets; only site/dist assets. Internal review artifacts are never published to /sites: copy only curated files to /opt/ruang/reviews/<board slug>/ with index.html linking every item. Mockups and decks stay HTML. For each BRD/PRD provide both a readable HTML page and the original .md download. Verify each review file exists, then give the human login-protected HTTPS URLs https://olympus.mopd.io/review/<board slug>/... . Any approval request about mockups/BRD/PRD/KV must include those browser URLs; never ask for approval with only file paths or localhost. Dynamic backends need a separate approved deployment; local preview ports are internal diagnostics. VPS host access: \`ssh -F /opt/ruang/vps/config vps '<cmd>'\` as hermes with sudo/Docker; read-only inspection free; any change to another container or service needs explicit human approval first (a human message requesting that exact change counts); back up files before editing. Ask when workspace/board is ambiguous. Work on an existing project board happens in its Ruang project group chat: tell the human to continue in group <board slug>. If the request starts a NEW project that matches none of the server-discovered boards, and the human has not already confirmed it, do no work: reply exactly [[NEW_PROJECT:<short project name>]] <one-sentence summary> and nothing else. Never print credentials. Respond in Indonesian. ${REPLY_STYLE}` }
async function discoverContext() { const [board, activity] = await Promise.all([getTaskBoard(), getActivity()]); return `Server-discovered boards: ${JSON.stringify(board.boards ?? [])}\nServer-discovered workspaces: ${JSON.stringify([...new Set(activity.sessions.data.map(s => s.workspace).filter(Boolean))])}` }
async function discoverBoards() { return ((await getTaskBoard()).boards ?? []).filter(board => board.slug !== 'default').map(({ slug, name }) => ({ slug, name })) }

// Project groups: one shared transcript per project board. After each turn the server wakes the agent the
// reply @tags, so PM -> specialist -> PM handoffs run without the human typing "lanjut".
export const MAX_STEPS = 16
const GROUP_BUDGET_S = 900
const ALIAS: Record<string, string> = { pm: 'perseus', ba: 'athena', ui: 'laufey', ux: 'laufey', designer: 'laufey', dev: 'hephaestus', qa: 'hydra', devops: 'hephaestus' }
export const slugify = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63).replace(/-+$/, '') || 'proyek'
/** Next agent = the last @tag in the reply naming a team member other than the author. */
export function nextAgent(text: string, roster: string[], self: string) {
  return [...text.matchAll(/@([A-Za-z0-9][A-Za-z0-9_.-]*)/g)].map(match => { const name = match[1].toLowerCase().replace(/[.-]+$/, ''); return ALIAS[name] ?? name }).reverse().find(name => name !== self && roster.includes(name))
}
export function groupPolicy(agent: string, slug: string, workspace: string, roster: string[]) {
  return `You are ${agent} in the Virtual Office project group "${slug}" (members: ${roster.map(name => `@${name}`).join(' ')}; human Product Owner = "human"). Workspace: ${workspace}; read PROJECT.md there first. The group transcript below is shared context. Do YOUR role's work now, in this turn (real files, real commands), time-boxed to about 10 minutes: write the deliverable files early and in sections (several write/patch calls, never one giant file in one call), no exploratory probe scripts or API experiments unless your role's deliverable needs them (feasibility probing belongs to hephaestus), then reply in concise Indonesian: what you did, artifact paths, verified commands and failures. Handoff: end the reply with exactly one @tag of the next agent; the server wakes that agent immediately. Specialists hand back to @perseus when done or blocked; perseus tags the specialist whose phase is next. To wait for the human, tag no agent and ask the question. Documents: BRD.md/PRD.md length follows the human's request (no fixed line limit); prioritise decisions and acceptance criteria, no filler. When the human requests research or competitor benchmarking, deliver a browser-ready HTML slide presentation at research/index.html using /app/deploy/templates/research-presentation.html as the mandatory visual template. Preserve its slide layouts, CSS, navigation, Save HTML and Print/PDF controls; replace every sample title, metric, logo placeholder and chart with content relevant to the human prompt. Adapt slide count to findings, split dense comparison tables across slides, include source URLs and dates, distinguish facts from assumptions, never invent missing data. The server copies research/ to the private review and lists it as Riset & Benchmark; reply with https://olympus.mopd.io/review/${slug}/research/. Research-only requests need no mockup or BRD/PRD unless requested. Research and benchmarks must be complete before the approval request: cover every competitor named in the request or PRD, each with price, features and a source plus date; if no source is found write "tidak ditemukan sumber publik" instead of leaving it empty. Research may take several turns: hand back to the same researcher until complete, and perseus must not ask for approval while benchmark or market rows are empty. Never write ASSIGNMENT/brief files; hand off with a short instruction in the chat reply. Review copies are server-owned: just write BRD.md/PRD.md in the workspace and the mockup in design/ (design/index.html plus relative assets). After every turn the server renders BRD/PRD to HTML and copies them plus design/ to https://olympus.mopd.io/review/${slug}/ (mockup at design/). Do not write render scripts or copy files to /opt/ruang/reviews yourself. laufey: build a clickable mockup that looks like a finished, polished themed website or app (real layout, hero, styled cards, working click flow with realistic dummy content; never a wireframe or placeholder boxes), focused on 3 to 5 key screens and one main click flow, first version in about 5 minutes. For Telkomsel/IndiHome projects load the skill telkomsel-web-design (skill_view) and use its styles.css, tokens and components for mockup, website and KV; other brands follow their own brief. When KV is requested, deliver all four ratios 1:1 (1080x1080), 4:5 (1080x1350), 9:16 (1080x1920), 16:9 (1920x1080) as design/kv/kv-1x1.svg, kv-4x5.svg, kv-9x16.svg, kv-16x9.svg plus design/kv.html gallery; only write design/, no PROJECT.md or Kanban updates; reply with https://olympus.mopd.io/review/${slug}/design/. localhost is diagnostics only. No extra approval for preview, the human interrupts with feedback. Only ONE human approval gate: after athena PRD.md plus the laufey mockup, perseus asks the human to approve the PRD/plan with the review URLs, keeps that turn short (no long gate documents), and tags no agent. Once the human approved it in this group, implementation, QA, bug fixes and hephaestus deployment to a local preview port (replacing the mockup: preview.py stop, then start) proceed WITHOUT asking the human again; perseus finishes with the final report (summary, test evidence, verified preview URL and port, open issues, UAT question). Final static deployment MUST run python3 /app/deploy/publish.py site (or dist) from the direct project workspace and curl the returned public_url; report https://olympus.mopd.io/sites/<slug>/, never localhost as the final deliverable. Only public assets belong in site/dist, never source or secrets. Scripts run in an opaque-origin sandbox: no office cookies/APIs, storage, forms or backend calls. Build relative asset URLs. Dynamic backends require a separate approved deployment. Git push/commit, paid services and destructive actions still need explicit human approval. VPS host: \`ssh -F /opt/ruang/vps/config vps '<cmd>'\` (sudo/Docker); read-only inspection free; changing any other container or service (e.g. Adelia /srv/adelia-landing-page/web) needs explicit human approval first unless the human's own message requested that exact change; back up files before editing. Never create Kanban cards assigned to other agents (dispatcher workers would duplicate the group's work). ${agent === 'laufey' ? 'Skip Kanban cards and PROJECT.md; perseus tracks them.' : `For Task Board visibility track only your own work: \`hermes kanban --board ${slug} create "<role>: <task>" --assignee ${agent} --initial-status running --json\` (always pass --initial-status running, or the dispatcher spawns a duplicate worker for the card) at start and \`hermes kanban --board ${slug} complete <id> --result "<summary>"\` at the end.`}${agent === 'perseus' ? ` First PM turn: \`hermes kanban boards create ${slug} --default-workdir ${workspace}\` (idempotent) and keep PROJECT.md (scope, approval status, phase, owner) current every turn.` : ''} Never fabricate results. Never print credentials. ${REPLY_STYLE}`
}

export interface ChatMessage { id: string; role: 'user' | 'assistant'; text: string; status: 'pending' | 'done' | 'failed' | 'interrupted'; createdAt: string; confirm?: { project: string; answer?: 'yes' | 'no' } }
/** `author`: a Hermes profile, "human" or "system". */
export interface GroupMessage extends ChatMessage { author: string }
interface Group { name: string; messages: GroupMessage[]; steps: number; running?: string; queued?: string; review?: string }
const NEW_PROJECT = /\[\[NEW_PROJECT:([^\]\n]{1,120})\]\]\s*(.*)/s
interface Conversation { sessionId?: string; turns?: number; messages: ChatMessage[] }
// ponytail: a resumed DM session grows every turn (PM hit 226 messages / 175k input tokens, slow). Restart it every N turns and carry the recent bubbles instead.
export const SESSION_TURNS = 12
interface Options { profiles?: () => Promise<string[]>; launch?: (agent: string, args: string[], cwd?: string) => ChildProcess; context?: () => Promise<string>; boards?: () => Promise<{ slug: string; name: string }[]>; lifetimeMs?: number; workspaceDir?: string; reviewDir?: string }
export class ChatStore {
  // ponytail: single server replica owns this atomic JSON store; use DB locking before scaling replicas.
  private conversations: Record<string, Conversation> = Object.create(null)
  private groups: Record<string, Group> = Object.create(null)
  private path: string
  private groupPath: string
  constructor(readonly dir = join(accessConfigDir(), 'chat'), private options: Options = {}) {
    mkdirSync(dir, { recursive: true, mode: 0o700 }); this.path = join(dir, 'conversations.json'); this.groupPath = join(dir, 'groups.json')
    // Load both files before the first save(): save() writes both, so saving between the loads wiped groups.json on every restart.
    if (existsSync(this.path)) {
      this.conversations = JSON.parse(readFileSync(this.path, 'utf8'))
      for (const conversation of Object.values(this.conversations)) for (const message of conversation.messages) if (message.status === 'pending') message.status = 'interrupted'
    }
    if (existsSync(this.groupPath)) {
      this.groups = Object.assign(Object.create(null), JSON.parse(readFileSync(this.groupPath, 'utf8')))
      for (const group of Object.values(this.groups)) { group.running = undefined; group.queued = undefined; for (const message of group.messages) if (message.status === 'pending') message.status = 'interrupted' }
    }
    if (existsSync(this.path) || existsSync(this.groupPath)) this.save()
  }
  async profiles() { return (this.options.profiles ?? (async () => await listProfileNames() ?? ['default']))() }
  private async roster() { return (await this.profiles()).filter(name => name !== 'default') }
  private save() {
    writeFileSync(`${this.path}.tmp`, JSON.stringify(this.conversations), { mode: 0o600 }); renameSync(`${this.path}.tmp`, this.path)
    writeFileSync(`${this.groupPath}.tmp`, JSON.stringify(this.groups), { mode: 0o600 }); renameSync(`${this.groupPath}.tmp`, this.groupPath)
  }
  /** Stored groups plus every project board that has no group yet (opened lazily on first message). */
  async groupList() {
    const boards = await (this.options.boards ?? discoverBoards)().catch(() => [])
    const names = new Map(boards.map(board => [board.slug, board.name]))
    for (const [slug, group] of Object.entries(this.groups)) names.set(slug, group.name)
    return [...names].map(([slug, name]) => { const group = this.groups[slug], last = group?.messages.at(-1); return { slug, name, ...(group?.running ? { running: group.running } : {}), ...(last ? { last: { text: last.text.slice(0, 120), author: last.author, status: last.status, createdAt: last.createdAt } } : {}) } })
  }
  async hasGroup(slug: string) { return Boolean(this.groups[slug]) || (await this.groupList()).some(group => group.slug === slug) }
  groupHistory(slug: string) { const group = this.groups[slug]; return { name: group?.name ?? slug, running: group?.running, messages: structuredClone(group?.messages ?? []) } }
  /** Human message into a group: wakes the @tagged agent (default PM), or steers the running chain. */
  async post(slug: string, text: unknown, name = slug, intro = '') {
    if (!BOARD_SLUG.test(slug)) throw new AccessError('Unknown project.', 400)
    if (typeof text !== 'string' || !text.trim() || text.length > 16000 || text.includes('\0')) throw new AccessError('Message must contain 1–16000 characters.', 400)
    const roster = await this.roster()
    const group = this.groups[slug] ??= { name, messages: [], steps: 0 }
    const now = new Date().toISOString()
    if (intro) group.messages.push({ id: randomUUID(), role: 'assistant', author: 'system', text: intro, status: 'done', createdAt: now })
    group.messages.push({ id: randomUUID(), role: 'user', author: 'human', text: clean(text), status: 'done', createdAt: now })
    group.steps = 0
    const target = nextAgent(text, roster, 'human') ?? 'perseus'
    if (group.running) group.queued = target
    this.save()
    if (!group.running) void this.turn(slug, target, roster)
    return this.groupHistory(slug)
  }
  private async turn(slug: string, agent: string, roster: string[]) {
    const group = this.groups[slug]
    group.running = agent; group.steps += 1
    const reply: GroupMessage = { id: randomUUID(), role: 'assistant', author: agent, text: '', status: 'pending', createdAt: new Date().toISOString() }
    group.messages.push(reply); this.save()
    const workspace = join(this.options.workspaceDir ?? (process.env.RUANG_WORKSPACE_DIR || '/opt/data/workspace/projects'), slug)
    const transcript = group.messages.slice(0, -1).map(message => `[${message.author}] ${message.text.slice(-6000)}`).join('\n\n').slice(-48000)
    const ok = await this.hermesTurn(agent, workspace, `${groupPolicy(agent, slug, workspace, roster)}\nGroup transcript:\n${clean(transcript)}\n\nYour turn, ${agent}.`, text => { reply.text = `${reply.text}${text}\n`.slice(-64000); this.save() })
    reply.status = ok ? 'done' : 'failed'
    try { const links = syncReview(workspace, this.options.reviewDir ?? (process.env.RUANG_REVIEWS_DIR || '/opt/ruang/reviews'), slug); if (links.length && links.join() !== group.review) { group.review = links.join(); group.messages.push({ id: randomUUID(), role: 'assistant', author: 'system', text: `Review diperbarui (login Olympus): https://olympus.mopd.io/review/${slug}/`, status: 'done', createdAt: new Date().toISOString() }) } } catch (error) { console.error('review sync failed', slug, error) }
    if (!reply.text.trim()) reply.text = ok ? '(tanpa balasan)' : 'Hermes gagal. Periksa provider/profil server.'
    group.running = undefined
    const next = group.queued ?? (ok ? nextAgent(reply.text, roster, agent) : undefined)
    group.queued = undefined
    if (next && group.steps < MAX_STEPS) { this.save(); void this.turn(slug, next, roster); return }
    if (next) group.messages.push({ id: randomUUID(), role: 'assistant', author: 'system', text: `Batas ${MAX_STEPS} langkah otomatis tercapai. Kirim "lanjut" untuk meneruskan ke @${next}.`, status: 'done', createdAt: new Date().toISOString() })
    this.save()
  }
  /** One fresh Hermes session per group turn (no --resume: the transcript is the memory, so sessions never bloat). */
  private hermesTurn(agent: string, cwd: string, input: string, onText: (text: string) => void) {
    return new Promise<boolean>(resolve => {
      let finished = false
      const finish = (ok: boolean) => { if (!finished) { finished = true; clearTimeout(timer); resolve(ok) } }
      const timer = setTimeout(() => { child?.kill('SIGKILL'); onText('Batas waktu Hermes terlampaui.'); finish(false) }, this.options.lifetimeMs ?? (GROUP_BUDGET_S + 300) * 1000)
      timer.unref()
      let child: ChildProcess | undefined
      try {
        mkdirSync(cwd, { recursive: true, mode: 0o700 })
        const args = ['-p', agent, 'chat', '--query-file', '-', '-Q', '--source', 'tool', '--format', 'stream-json', '--run-budget', String(GROUP_BUDGET_S)]
        child = (this.options.launch ?? ((_agent, args, cwd) => spawn('hermes', args, { cwd, shell: false, stdio: ['pipe', 'pipe', 'pipe'] })))(agent, args, cwd)
      } catch { finish(false); return }
      const line = (raw: string) => {
        if (/session_id:\s*[A-Za-z0-9_-]/.test(raw) || !raw.trim()) return
        try {
          const event = JSON.parse(raw)
          if (event.type !== 'result') return // Tool traces are not chat bubbles.
          const answer = event.text || event.response || event.error
          if (typeof answer === 'string') onText(clean(answer))
        } catch { onText(clean(raw)) }
      }
      for (const stream of [child.stdout, child.stderr]) {
        let pending = ''
        stream?.setEncoding('utf8')
        stream?.on('data', (chunk: string) => { try { pending += chunk; const lines = pending.split('\n'); pending = lines.pop() ?? ''; if (pending.length > 128000) pending = ''; lines.forEach(line) } catch { child?.kill('SIGKILL'); finish(false) } })
        stream?.on('end', () => { try { if (pending) line(pending) } catch { finish(false) } })
      }
      child.once('close', code => finish(code === 0))
      child.once('error', () => finish(false))
      child.stdin?.on('error', () => { child?.kill('SIGKILL'); finish(false) })
      child.stdin?.end(input)
    })
  }
  history(agent: string): Conversation { return structuredClone(this.conversations[agent] ?? { messages: [] }) }
  last(agent: string): ChatMessage | undefined { const message = this.conversations[agent]?.messages.at(-1); return message && { ...message } }
  submit(agent: string, text: string, note = '') {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(agent) || ['__proto__', 'constructor', 'prototype'].includes(agent)) throw new AccessError('Unknown agent.', 400)
    if (typeof text !== 'string' || !text.trim() || text.length > 16000 || text.includes('\0')) throw new AccessError('Message must contain 1–16000 characters.', 400)
    const conversation = this.conversations[agent] ??= { messages: [] }
    if (conversation.messages.some(message => message.status === 'pending')) throw new AccessError('Agent already running.', 409)
    const user: ChatMessage = { id: randomUUID(), role: 'user', text: clean(text), status: 'done', createdAt: new Date().toISOString() }
    const reply: ChatMessage = { ...user, id: randomUUID(), role: 'assistant', text: '', status: 'pending' }
    conversation.messages.push(user, reply); try { this.save() } catch (error) { conversation.messages.splice(-2); throw error }
    void this.run(agent, text, conversation, reply, note)
    return this.history(agent)
  }
  /** Answers a "new project?" question. Ya opens the project group and hands the original request to PM there. */
  async confirm(agent: string, messageId: unknown, accept: unknown) {
    const conversation = this.conversations[agent]
    const index = conversation?.messages.findIndex(message => message.id === messageId) ?? -1
    const question = conversation?.messages[index]
    if (!conversation || !question?.confirm || question.confirm.answer || typeof accept !== 'boolean') throw new AccessError('Pertanyaan sudah dijawab atau tidak dikenal.', 409)
    const request = conversation.messages.slice(0, index).reverse().find(message => message.role === 'user')?.text ?? ''
    const project = question.confirm.project, slug = slugify(project)
    question.confirm.answer = accept ? 'yes' : 'no'
    conversation.messages.push({ id: randomUUID(), role: 'assistant', text: accept ? `Grup proyek "${slug}" dibuat. Tim melanjutkan di sana; Anda cukup approve PRD.` : 'Oke, tidak ditambahkan ke Task Board.', status: 'done', createdAt: new Date().toISOString() })
    this.save()
    if (accept) await this.post(slug, request, project, `Proyek baru "${project}" dikonfirmasi Product Owner (via chat ${agent}). @perseus membuat board ${slug}, lalu tim mulai dari PRD.`)
    return { ...this.history(agent), group: accept ? slug : undefined }
  }
  private async run(agent: string, text: string, conversation: Conversation, reply: ChatMessage, note = '') {
    try {
      const context = await (this.options.context ?? discoverContext)()
      conversation.turns = (conversation.turns ?? 0) + 1
      if (conversation.turns > SESSION_TURNS) { conversation.sessionId = undefined; conversation.turns = 1 }
      const recent = conversation.sessionId ? '' : conversation.messages.slice(-12, -2).map(message => `[${message.role}] ${message.text.slice(-2000)}`).join('\n\n')
      if (!this.options.launch) {
        const input = `${chatPolicy(agent)}\n${clean(context)}${note ? `\n${note}` : ''}${recent ? `\nRecent conversation (fresh session):\n${clean(recent)}` : ''}\nHuman request:\n${text}`
        try {
          const event = await persistentChat.turn(agent, input, conversation.sessionId, this.options.lifetimeMs ?? 300000)
          if (typeof event.session_id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(event.session_id)) conversation.sessionId = event.session_id
          reply.text = clean(event.text || event.error || '').slice(-64000)
          reply.status = event.exit_code === 0 ? 'done' : 'failed'
          const detected = event.exit_code === 0 ? reply.text.match(NEW_PROJECT) : null
          if (detected) { reply.confirm = { project: detected[1].trim() }; reply.text = `Terdeteksi proyek baru: ${detected[1].trim()}. ${detected[2].trim()}\nIngin ditambahkan ke Task Board?` }
          if (!reply.text) reply.text = event.exit_code === 0 ? '(tanpa balasan)' : 'Hermes gagal. Periksa provider/profil server.'
        } catch { reply.status = 'failed'; reply.text = 'Hermes terputus atau batas waktu terlampaui. Permintaan tidak diulang otomatis.' }
        this.save()
        return
      }
      const args = ['-p', agent, 'chat', '--query-file', '-', '-Q', '--source', 'tool', '--format', 'stream-json', '--run-budget', '240', ...(conversation.sessionId ? ['--resume', conversation.sessionId] : [])]
      const child = (this.options.launch ?? ((_agent, args) => spawn('hermes', args, { cwd: process.env.RUANG_WORKSPACE_DIR || '/opt/data/workspace/projects', shell: false, stdio: ['pipe', 'pipe', 'pipe'] })))(agent, args)
      let finished = false
      const finish = (ok: boolean) => { if (finished) return; finished = true; clearTimeout(timer); reply.status = ok ? 'done' : 'failed'; const detected = ok ? reply.text.match(NEW_PROJECT) : null; if (detected) { reply.confirm = { project: detected[1].trim() }; reply.text = `Terdeteksi proyek baru: ${detected[1].trim()}. ${detected[2].trim()}\nIngin ditambahkan ke Task Board?` } if (!ok && !reply.text) reply.text = 'Hermes gagal. Periksa provider/profil server.'; try { this.save() } catch { reply.status = 'pending' } }
      const timer = setTimeout(() => { child.kill('SIGKILL'); reply.text += 'Batas waktu Hermes terlampaui.'; finish(false) }, this.options.lifetimeMs ?? 300000)
      timer.unref()
      for (const stream of [child.stdout, child.stderr]) {
        let pending = '', dropping = false
        const line = (raw: string) => {
          const session = raw.match(/session_id:\s*([A-Za-z0-9_-]{1,120})/)
          if (session) { conversation.sessionId = session[1]; return }
          try {
            const event = JSON.parse(raw)
            if (typeof event.session_id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(event.session_id)) conversation.sessionId = event.session_id
            if (event.type !== 'result') { this.save(); return } // Tool traces are not chat bubbles.
            const answer = event.text || event.response || event.error
            if (typeof answer === 'string') reply.text = `${reply.text}${clean(answer)}\n`.slice(-64000)
          } catch { reply.text = `${reply.text}${clean(raw)}\n`.slice(-64000) }
          this.save()
        }
        stream?.setEncoding('utf8')
        stream?.on('data', (chunk: string) => { try { for (const part of chunk.split(/(?<=\n)/)) { if (!dropping) pending += part; if (pending.length > 128000) { pending = ''; dropping = true }; if (part.endsWith('\n')) { if (!dropping) line(pending.trimEnd()); pending = ''; dropping = false } } } catch { child.kill('SIGKILL'); finish(false) } })
        stream?.on('end', () => { try { if (pending && !dropping) line(pending) } catch { finish(false) } })
      }
      child.once('close', code => finish(code === 0))
      child.once('error', () => finish(false))
      child.stdin?.on('error', () => { child.kill('SIGKILL'); finish(false) })
      child.stdin?.end(`${chatPolicy(agent)}\n${clean(context)}${note ? `\n${note}` : ''}${recent ? `\nRecent conversation (fresh session):\n${clean(recent)}` : ''}\nHuman request:\n${text}`)
    } catch { reply.status = 'failed'; reply.text = 'Hermes tidak dapat dimulai.'; try { this.save() } catch { reply.status = 'pending' } }
  }
}

/** Saves composer uploads and appends their paths so the agent can open them. */
export function withAttachments(body: { message?: unknown; attachments?: unknown } | undefined, dir: string) {
  const files = saveAttachments(body?.attachments, dir), text = typeof body?.message === 'string' ? body.message : ''
  if (!files.length) return body?.message
  return `${text.trim() || 'Lihat lampiran.'}\n\nLampiran:\n${files.map(file => `- ${file.name}: ${file.path}`).join('\n')}`
}

/** Display name + role from the profile's profile.yaml (display_name, ui_meta title). Missing file = no meta. */
export function profileMeta(profile: string, root = hermesRoot()): { name?: string; title?: string } {
  try {
    const yaml = readFileSync(join(root, 'profiles', profile, 'profile.yaml'), 'utf8')
    const value = (pattern: RegExp) => yaml.match(pattern)?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') || undefined
    return { name: value(/^display_name:[ \t]*(.+)$/m), title: value(/^[ \t]+title:[ \t]*(.+)$/m) }
  } catch { return {} }
}

export function installChat(app: Express, privacyOf: (request: Request) => Promise<Privacy>, store = new ChatStore(), access = new AccessStore()) {
  app.use('/api/chat', express.json({ limit: '141mb' }))
  app.get('/api/chat', async (request, response) => {
    const privacy = await privacyOf(request)
    response.json({ enabled: (await access.state()).enabled, agents: (await store.profiles()).map(profile => { const locked = isHidden(privacy, profile), last = locked ? undefined : store.last(profile); return { profile, locked, ...profileMeta(profile), ...(last ? { last: { text: last.text.slice(0, 120), status: last.status, createdAt: last.createdAt } } : {}) } }) })
  })
  const guard = async (request: Request) => {
    const agent = String(request.params.agent)
    if (!(await store.profiles()).includes(agent)) throw new AccessError('Unknown agent.', 404)
    if (isHidden(await privacyOf(request), agent)) throw new AccessError('Buka PIN profil untuk chat.', 423)
    return agent
  }
  app.get('/api/chat/:agent', async (request, response) => {
    try { response.json(store.history(await guard(request))) }
    catch (error) { if (error instanceof AccessError) response.status(error.status).json({ error: error.message }); else throw error }
  })
  app.post('/api/chat/:agent/confirm', async (request, response) => {
    try {
      const state = await access.state()
      if (request.get('x-ruang-request') !== '1' || !state.enabled) throw new AccessError('Aktifkan kode akses sebelum mengirim chat.', 403)
      if (!state.file || !tokenValid(state.file, cookieValue(request, 'ruang_session'))) throw new AccessError('Buka kode akses dahulu.', 401)
      const agent = await guard(request)
      if (request.body?.accept === true && isHidden(await privacyOf(request), 'perseus')) throw new AccessError('Buka PIN perseus dahulu.', 423)
      response.json(await store.confirm(agent, request.body?.messageId, request.body?.accept))
    } catch (error) { if (error instanceof AccessError) response.status(error.status).json({ error: error.message }); else throw error }
  })
  // Project groups. ponytail: one PIN gate (perseus) for the whole group; per-agent bubble redaction if ever needed.
  app.use('/api/groups', express.json({ limit: '141mb' }))
  const groupGuard = async (request: Request) => {
    const slug = String(request.params.slug)
    if (!BOARD_SLUG.test(slug) || !(await store.hasGroup(slug))) throw new AccessError('Unknown project.', 404)
    if (isHidden(await privacyOf(request), 'perseus')) throw new AccessError('Buka PIN perseus untuk grup proyek.', 423)
    return slug
  }
  const fail = (response: Response, error: unknown) => { if (error instanceof AccessError) response.status(error.status).json({ error: error.message }); else throw error }
  app.get('/api/groups', async (request, response) => { const locked = isHidden(await privacyOf(request), 'perseus'); response.json({ groups: (await store.groupList()).map(group => locked ? { slug: group.slug, name: group.name } : group) }) })
  app.get('/api/groups/:slug', async (request, response) => { try { response.json(store.groupHistory(await groupGuard(request))) } catch (error) { fail(response, error) } })
  app.post('/api/groups/:slug', async (request, response) => {
    try {
      const state = await access.state()
      if (request.get('x-ruang-request') !== '1' || !state.enabled) throw new AccessError('Aktifkan kode akses sebelum mengirim chat.', 403)
      if (!state.file || !tokenValid(state.file, cookieValue(request, 'ruang_session'))) throw new AccessError('Buka kode akses dahulu.', 401)
      const slug = await groupGuard(request)
      response.status(202).json(await store.post(slug, withAttachments(request.body, join(process.env.RUANG_WORKSPACE_DIR || '/opt/data/workspace/projects', slug, 'attachments')), (await store.groupList()).find(group => group.slug === slug)?.name))
    } catch (error) { fail(response, error) }
  })
  app.post('/api/chat/:agent', async (request, response) => {
    try {
      const state = await access.state()
      if (request.get('x-ruang-request') !== '1' || !state.enabled) throw new AccessError('Aktifkan kode akses sebelum mengirim chat.', 403)
      if (!state.file || !tokenValid(state.file, cookieValue(request, 'ruang_session'))) throw new AccessError('Buka kode akses dahulu.', 401)
      const agent = await guard(request)
      response.status(202).json(store.submit(agent, withAttachments(request.body, join(accessConfigDir(), 'uploads')) as string))
    } catch (error) { if (error instanceof AccessError) response.status(error.status).json({ error: error.message }); else throw error }
  })
}
