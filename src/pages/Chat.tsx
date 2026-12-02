import { Fragment, useContext, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { RefreshContext } from '../polling.ts'
import { PROFILES_CHANGED } from '../profile-lock.ts'
import { ProfileUnlock } from '../ProfileLock.tsx'
import { encodeFiles } from '../attachments.tsx'
interface Message { id: string; role: string; author?: string; text: string; status: string; createdAt?: string; confirm?: { project: string; answer?: string } }
interface Agent { profile: string; name?: string; title?: string; locked: boolean; group?: string; last?: { text: string; author?: string; status: string; createdAt: string } }
interface Group { slug: string; name: string; running?: string; last?: Agent['last'] }
// Agent colours from the FigCraft "Grok Web" design (Avatar blob fills).
// The team (deploy/team) gets fixed, distinct colours; anyone else falls back to a name hash.
const TEAM: Record<string, string> = { perseus: '#5CC2A6', hephaestus: '#4C8DF6', hydra: '#F06A2E', laufey: '#8B5CF6', athena: '#E46FA6', default: '#7FC45A' }
const COLORS = ['#5CC2A6', '#F2A73B', '#8B5CF6', '#4C8DF6', '#F06A2E', '#E46FA6', '#7FC45A', '#D9B740']
const color = (name: string) => TEAM[name] ?? COLORS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLORS.length]
// Names mix toward the text colour so they stay readable on both themes.
const tint = (name: string): CSSProperties => ({ color: `color-mix(in srgb, ${color(name)} var(--ch-mix), var(--ch-text))` })
const ACRONYMS: Record<string, string> = { qa: 'QA', ui: 'UI', ux: 'UX', pm: 'PM', ai: 'AI', api: 'API' }
const label = (name: string) => name.split(/[-_]/).map(word => ACRONYMS[word] ?? word[0]?.toUpperCase() + word.slice(1)).join(' ').replace('UI UX', 'UI/UX')
function Avatar({ name, small = false, group = false }: { name: string; small?: boolean; group?: boolean }) {
  const [broken, setBroken] = useState(false)
  // Pictures from OpenMausBot live in public/avatars/<profile>.png; no picture = coloured blob.
  if (!group && !broken && name) return <img className={`chat-avatar chat-avatar-img${small ? ' small' : ''}`} src={`/avatars/${name}.png`} alt="" aria-hidden="true" onError={() => setBroken(true)}/>
  if (group) return <span className="chat-avatar group" aria-hidden="true"><b style={{ background: color(name) }}/><b style={{ background: color(`${name}#`) }}/></span>
  return <span className={`chat-avatar${small ? ' small' : ''}`} style={{ background: color(name) }} aria-hidden="true"><i/><i/></span>
}
// Browser dictation (Chrome/Edge/Safari). ponytail: no server speech-to-text; Firefox gets a disabled mic.
type Recognition = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null }
const Speech = (globalThis as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition
const icon = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d}/></svg>
function when(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso), days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000)
  const time = date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  return days <= 0 ? time : days === 1 ? `Kemarin ${time}` : `${date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} ${time}`
}
function Conversation({ agent, enabled, onGroup }: { agent: Agent; enabled: boolean; onGroup: (slug: string) => void }) {
  const url = agent.group ? `/api/groups/${encodeURIComponent(agent.group)}` : `/api/chat/${encodeURIComponent(agent.profile)}`
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [listening, setListening] = useState(false)
  const recognition = useRef<Recognition | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [locked, setLocked] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const mounted = useRef(true)
  const history = useRef<HTMLDivElement>(null)
  // Follow new messages only while the reader is at the bottom; the 2s poll must not yank them back down.
  const stick = useRef(true)
  useEffect(() => {
    mounted.current = true
    let active = true
    const controller = new AbortController()
    const load = async () => {
      try {
        const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal })
        const body = await response.json()
        if (!active) return
        if (!response.ok) { setMessages([]); setLocked(response.status === 423); setError(body.error ?? `HTTP ${response.status}`); return }
        setMessages(body.messages); setLocked(false); setError('')
      } catch { if (active) { setMessages([]); setError('Server chat tidak dapat dijangkau.') } }
      finally { if (active) setLoading(false) }
    }
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 2000)
    return () => { active = false; mounted.current = false; controller.abort(); window.clearInterval(timer) }
  }, [url, refresh])
  useEffect(() => { const box = history.current; if (box && stick.current) box.scrollTop = box.scrollHeight }, [messages])
  // Group chains run on the server; the human may steer mid-chain, so only per-agent chat blocks while pending.
  const busy = sending || (!agent.group && messages.some(message => message.status === 'pending'))
  const answer = async (message: Message, accept: boolean) => {
    setSending(true); setError('')
    try {
      const response = await fetch(`/api/chat/${encodeURIComponent(agent.profile)}/confirm`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ messageId: message.id, accept }) })
      const body = await response.json()
      if (!mounted.current) return
      if (!response.ok) setError(body.error ?? `HTTP ${response.status}`); else { setMessages(body.messages); if (body.group) onGroup(body.group) }
    } catch { if (mounted.current) setError('Jawaban gagal dikirim.') }
    finally { if (mounted.current) setSending(false) }
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if ((!draft.trim() && !files.length) || busy || !enabled) return
    recognition.current?.stop()
    setSending(true); setError('')
    try {
      const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ message: draft, ...(files.length ? { attachments: await encodeFiles(files) } : {}) }) })
      const body = await response.json()
      if (!mounted.current) return
      if (!response.ok) { setError(body.error ?? `HTTP ${response.status}`); if (response.status === 423) { setMessages([]); setLocked(true) }; return }
      setMessages(body.messages); setDraft(''); setFiles([]); stick.current = true; setRefresh(value => value + 1)
    } catch (problem) { if (mounted.current) setError(problem instanceof Error && problem.message.startsWith('Maksimum') ? problem.message : 'Pengiriman gagal. Periksa riwayat sebelum mencoba lagi.') }
    finally { if (mounted.current) setSending(false) }
  }
  const pick = (chosen: File[]) => {
    const next = [...files, ...chosen]
    if (next.length > 5 || next.some(file => file.size > 20 * 1024 * 1024)) { setError('Maksimum 5 file, 20 MB per file.'); return }
    setError(''); setFiles(next)
  }
  const dictate = () => {
    if (listening) { recognition.current?.stop(); return }
    if (!Speech) return
    const speech = new Speech(), start = draft ? `${draft.trimEnd()} ` : ''
    speech.lang = 'id-ID'; speech.interimResults = true; speech.continuous = true
    speech.onresult = event => setDraft(start + Array.from(event.results, result => result[0].transcript).join(''))
    speech.onend = speech.onerror = () => { setListening(false); recognition.current = null }
    recognition.current = speech; setListening(true); speech.start()
  }
  useEffect(() => () => recognition.current?.stop(), [])
  if (locked || agent.locked) return <ProfileUnlock agent={agent.group ? 'perseus' : agent.profile}/>
  return <section className="chat-panel" aria-label={`Chat ${agent.profile}`}>
    <header className="chat-header"><Avatar name={agent.profile} small group={!!agent.group}/><h2>{agent.name ?? label(agent.profile)}</h2>{agent.title && <span className="chat-title">{agent.title}</span>}{agent.group && <span className="chat-pill">Grup proyek · {new Set(messages.map(message => message.author).filter(author => author && author !== 'system')).size} agen + Anda</span>}</header>
    {!enabled && <p className="notice">Aktifkan kode akses di Settings untuk mengirim chat.</p>}
    {loading && <p role="status">Memuat percakapan…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="chat-history" role="log" aria-live="polite" aria-busy={busy} ref={history} onScroll={event => { const box = event.currentTarget; stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80 }}>
      {!loading && !messages.length && <p className="muted">{agent.group ? 'Belum ada percakapan grup. Pesan masuk ke @perseus; tag @agen untuk menyapa agen lain.' : `Belum ada percakapan. Kirim pesan ke ${agent.profile}.`}</p>}
      {messages.map((message, index) => {
        const gap = message.createdAt && (index === 0 || Date.parse(message.createdAt) - Date.parse(messages[index - 1].createdAt ?? '') > 1800000) ? <time className="chat-time">{when(message.createdAt)}</time> : null
        const status = message.status !== 'done' && <small role="status">{message.status === 'pending' ? (agent.group ? `${label(message.author ?? '')} sedang bekerja…` : 'Menunggu Hermes…') : message.status === 'interrupted' ? 'Terputus saat server restart. Kirim ulang bila perlu.' : 'Hermes gagal. Periksa provider/profil.'}</small>
        const bubble = <article className={`chat-bubble chat-${message.role}`}>
          <p>{message.text || (message.status === 'pending' ? '…' : '')}</p>
          {message.confirm && (message.confirm.answer ? <small>{message.confirm.answer === 'yes' ? 'Anda menjawab: Ya, tambahkan' : 'Anda menjawab: Tidak'}</small> : <div className="chat-confirm"><button className="primary-button" type="button" disabled={!enabled || sending} onClick={() => void answer(message, true)}>Ya, tambahkan</button><button type="button" disabled={!enabled || sending} onClick={() => void answer(message, false)}>Tidak</button></div>)}
          {status}
        </article>
        if (message.status === 'pending' && message.role === 'assistant' && !message.text) return <Fragment key={message.id}>{gap}<Working name={message.author && message.author !== 'system' ? message.author : agent.profile} since={message.createdAt}/></Fragment>
        if (!agent.group || message.role !== 'assistant') return <Fragment key={message.id}>{gap}{bubble}</Fragment>
        if (message.author === 'system') return <Fragment key={message.id}>{gap}<p className="chat-note">{message.text}</p></Fragment>
        return <Fragment key={message.id}>{gap}<div className="chat-msg"><Avatar name={message.author ?? ''}/><div className="chat-msg-body"><span className="chat-meta"><span className="chat-author" style={tint(message.author ?? '')}>{label(message.author ?? '')}</span>{message.createdAt && <time>{when(message.createdAt).replace(/^.* (?=\d)/, '')}</time>}</span>{bubble}</div></div></Fragment>
      })}
    </div>
    <form onSubmit={submit} className="chat-compose-wrap">
      {files.length > 0 && <ul className="chat-files" aria-label="Lampiran">{files.map((file, index) => <li key={`${file.name}-${index}`}>{file.name} · {Math.ceil(file.size / 1024)} KB<button type="button" aria-label={`Hapus ${file.name}`} onClick={() => setFiles(files.filter((_, item) => item !== index))}>×</button></li>)}</ul>}
      <div className="chat-compose">
        <input ref={picker} type="file" multiple hidden onChange={event => { pick(Array.from(event.target.files ?? [])); event.target.value = '' }}/>
        <button className="chat-icon" type="button" aria-label="Lampirkan file" title="Lampirkan file (maks. 5, 20 MB/file)" disabled={!enabled || busy} onClick={() => picker.current?.click()}>{icon('M12 5v14M5 12h14')}</button>
        <label htmlFor="chat-message" className="sr-only">Pesan untuk {agent.profile}</label>
        <textarea id="chat-message" placeholder={agent.group ? `Pesan ke grup ${agent.profile} (tag @agen)` : `Pesan ke ${label(agent.profile)}`} value={draft} onInput={event => setDraft(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} maxLength={16000} rows={1} disabled={!enabled || busy}/>
        {draft.length > 15000 && <span className="muted">{draft.length}/16000</span>}
        {(draft.trim() || files.length > 0) && <button className="chat-icon" type="submit" aria-label="Kirim" title="Kirim (Enter)" disabled={!enabled || busy}>{busy ? '…' : icon('M12 19V5M5 12l7-7 7 7')}</button>}
        <button className={`chat-mic${listening ? ' on' : ''}`} type="button" aria-label={listening ? 'Berhenti merekam suara' : 'Input suara'} aria-pressed={listening} title={Speech ? (listening ? 'Berhenti' : 'Input suara') : 'Browser tidak mendukung input suara'} disabled={!enabled || busy || !Speech} onClick={dictate}>{icon('M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3')}</button>
      </div>
    </form>
  </section>
}
/** OpenMausBot-style "Working · 12s" row while a reply is pending. */
function Working({ name, since }: { name: string; since?: string }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  const seconds = Math.max(0, Math.floor((now - (Date.parse(since ?? '') || now)) / 1000))
  return <div className="chat-working" role="status"><Avatar name={name}/><span>{label(name)} working · {seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`}</span></div>
}
export function Chat() {
  const [agents, setAgents] = useState<Agent[]>([])
  const [enabled, setEnabled] = useState(false)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [groups, setGroups] = useState<Group[]>([])
  const tick = useContext(RefreshContext)
  useEffect(() => {
    let active = true
    const loadGroups = () => void fetch('/api/groups', { credentials: 'same-origin' }).then(async response => response.ok ? response.json() : { groups: [] }).then(body => { if (active) setGroups(Array.isArray(body.groups) ? body.groups : []) }).catch(() => undefined)
    const load = () => void fetch('/api/chat', { credentials: 'same-origin' }).then(async response => { if (!response.ok) throw new Error(); return response.json() }).then(body => { if (active) { setAgents(body.agents); setEnabled(body.enabled); setError('') } }).catch(() => { if (active) { setAgents([]); setError('Chat belum tersedia. Periksa server.') } })
    const changed = () => { setAgents([]); setRevision(value => value + 1); load() }
    const both = () => { load(); loadGroups() }
    both(); const timer = window.setInterval(both, 2000)
    window.addEventListener(PROFILES_CHANGED, changed)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener(PROFILES_CHANGED, changed) }
  }, [tick])
  const [query, setQuery] = useState('')
  const pmLocked = agents.find(item => item.profile === 'perseus')?.locked ?? false
  const rooms: Agent[] = groups.map(group => ({ profile: group.slug, group: group.slug, locked: pmLocked, last: group.running ? { text: '', status: 'pending', createdAt: group.last?.createdAt ?? '', author: group.running } : group.last }))
  const agent = rooms.find(item => `#${item.group}` === selected) ?? agents.find(item => item.profile === selected) ?? agents.find(item => item.profile === 'perseus') ?? agents[0]
  const shown = [...rooms, ...agents].filter(item => item.profile.toLowerCase().includes(query.toLowerCase()))
  const key = (item: Agent) => item.group ? `#${item.group}` : item.profile
  return <>
    {error && <p role="alert">{error}</p>}
    <div className="chat-layout">
      <aside className="chat-sidebar" aria-label="Agen chat">
        <input type="search" className="chat-search" placeholder="Cari grup atau agen" aria-label="Cari grup atau agen" value={query} onChange={event => setQuery(event.currentTarget.value)}/>
        <ul role="tablist">{shown.map(item => <li key={key(item)}><button role="tab" aria-selected={agent !== undefined && key(item) === key(agent)} onClick={() => setSelected(key(item))}>
          <Avatar name={item.profile} group={!!item.group}/>
          <span className="chat-row"><span className="chat-row-top"><strong>{item.group ? `# ${item.profile}` : item.name ?? label(item.profile)}</strong><time>{when(item.last?.createdAt)}</time></span>
            {item.title && <span className="chat-title">{item.title}</span>}
            <span className="chat-preview">{item.locked ? 'Terkunci PIN' : item.last?.status === 'pending' ? `${item.group ? `${label(item.last.author ?? '')} ` : ''}Sedang mengetik…` : item.last?.text || 'Belum ada percakapan'}</span></span>
        </button></li>)}</ul>
      </aside>
      {agent ? <Conversation key={`${key(agent)}-${agent.locked}-${tick}-${revision}`} agent={agent} enabled={enabled} onGroup={slug => setSelected(`#${slug}`)}/> : <section className="chat-panel"/>}
    </div>
  </>
}
