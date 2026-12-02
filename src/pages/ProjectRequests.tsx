import { useState, type FormEvent } from 'react'
import { usePolling } from '../polling.ts'
import { formatDateTime } from '../format.ts'

import { FilePicker, encodeFiles, type UploadedFile } from '../attachments.tsx'

interface Job { id: string; projectId: string; title: string; request: string; status: string; createdAt: string; response: string; attachments?: UploadedFile[] }
export function ProjectRequests() {
  const history = usePolling<{ enabled: boolean; jobs: Job[] }>('/api/projects', 3000)
  const [files, setFiles] = useState<File[]>([])
  const [title, setTitle] = useState('')
  const [request, setRequest] = useState('')
  const [projectId, setProjectId] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const data = history.status === 'ready' ? history.data : undefined
  const busy = sending || data?.jobs.some((job) => ['queued', 'running'].includes(job.status))
  async function submit(event: FormEvent) {
    event.preventDefault(); setSending(true); setMessage('')
    try {
      const response = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ title, request, attachments: await encodeFiles(files), ...(projectId ? { projectId } : {}) }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Permintaan gagal.')
      setRequest(''); setFiles([]); setMessage('Permintaan diterima. Menunggu respons PM.'); history.refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Permintaan gagal.') }
    finally { setSending(false) }
  }
  return <section className="task-section" aria-labelledby="project-requests-title">
    <h2 id="project-requests-title">Permintaan proyek</h2>
    <p className="muted">PM menyiapkan rencana dan tugas Kanban. Implementasi menunggu persetujuan Anda; deployment membutuhkan persetujuan tersendiri. Pilih proyek sebelumnya untuk tindak lanjut atau persetujuan rencana. Jangan kirim kata sandi atau API key.</p>
    {!data?.enabled ? <p className="file-notice">{history.status === 'failed' ? 'Riwayat proyek tidak tersedia.' : history.status === 'pending' ? 'Memuat…' : 'Aktifkan access code di pengaturan sebelum mengirim proyek.'}</p> : <>
      <form className="project-form" onSubmit={(event) => { void submit(event) }}>
        <div className="project-form-row">
          <label className="select-label">Proyek <select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">Proyek baru</option>{[...new Map(data.jobs.map((job) => [job.projectId, job])).values()].map((job) => <option key={job.projectId} value={job.projectId}>{job.title} · {job.projectId.slice(0, 8)}</option>)}</select></label>
          <label className="select-label">Judul <input required maxLength={200} value={title} placeholder="Nama proyek, mis. Landing page Adelia" onChange={(event) => setTitle(event.target.value)}/></label>
        </div>
        <label className="select-label">Permintaan / persetujuan <textarea required maxLength={16000} rows={8} value={request} onChange={(event) => setRequest(event.target.value)} placeholder="Jelaskan aplikasi yang Anda butuhkan, pengguna, dan tujuan…"/></label>
        <FilePicker files={files} onChange={setFiles} disabled={busy}/>
        <button className="refresh-button" type="submit" disabled={busy || !title.trim() || !request.trim()}>{busy ? 'PM sedang bekerja…' : 'Kirim ke PM'}</button>
      </form>
      <p role="status">{message}</p>
      {data.jobs.map((job) => <details className="task-section" key={job.id}><summary>{job.title} · <span className="badge">{job.status === 'done' ? 'Respons PM selesai' : job.status}</span> · {formatDateTime(job.createdAt)}</summary><p className="muted">Proyek {job.projectId}</p><pre className="task-text">{job.request}</pre>{job.attachments?.map((file, index) => <p key={index}><a href={`/api/projects/${job.id}/attachments/${index}`}>{file.name}</a> · {Math.ceil(file.size / 1024)} KB</p>)}<p className="eyebrow">RESPONS PM</p><pre className="task-text">{job.response || 'Menunggu respons…'}</pre><button className="refresh-button" type="button" onClick={() => { setProjectId(job.projectId); setTitle(job.title) }}>Tindak lanjut / persetujuan</button></details>)}
    </>}
  </section>
}
