import { useState } from 'react'
import { usePolling } from './polling.ts'
export interface UploadedFile { name: string; size: number; id?: number }
export async function encodeFiles(files: File[]) {
  if (files.length > 5 || files.some(file => file.size > 20 * 1024 * 1024)) throw new Error('Maksimum 5 file, 20 MB per file.')
  return Promise.all(files.map(file => new Promise<{ name: string; data: string }>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Gagal membaca ${file.name}`))
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] })
    reader.readAsDataURL(file)
  })))
}
export function FilePicker({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
  const [error, setError] = useState('')
  return <div><label className="select-label">Lampiran (maks. 5 file, 20 MB/file)<input key={files.length ? 'selected' : 'empty'} type="file" multiple disabled={disabled} onChange={event => {
    const next = Array.from(event.target.files ?? [])
    if (next.length > 5 || next.some(file => file.size > 20 * 1024 * 1024)) { setError('Maksimum 5 file, 20 MB per file.'); event.target.value = ''; onChange([]); return }
    setError(''); onChange(next)
  }}/></label>{files.map((file, index) => <p key={index}>{file.name} · {Math.ceil(file.size / 1024)} KB</p>)}{files.length > 0 && <button type="button" disabled={disabled} onClick={() => onChange([])}>Hapus pilihan</button>}<p role="alert">{error}</p></div>
}
export function TaskAttachments({ taskId, board }: { taskId: string; board?: string }) {
  const base = `/api/tasks/${encodeURIComponent(taskId)}/attachments`
  const query = board ? `?board=${encodeURIComponent(board)}` : ''
  const history = usePolling<{ files: UploadedFile[] }>(base + query, 30000)
  const [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false), [message, setMessage] = useState('')
  async function upload() {
    setBusy(true); setMessage('')
    try {
      const response = await fetch(base + query, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ruang-request': '1' }, body: JSON.stringify({ attachments: await encodeFiles(files) }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Upload gagal.')
      setFiles([]); history.refresh(); setMessage('Lampiran tersimpan. Kartu lama tidak berubah.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Upload gagal.') }
    finally { setBusy(false) }
  }
  return <section className="task-section"><h3>Lampiran</h3>{history.status === 'ready' ? history.data.files.map(file => <p key={file.id}><a href={`${base}/${file.id}${query}`}>{file.name}</a> · {Math.ceil(file.size / 1024)} KB</p>) : <p className="muted">{history.status === 'failed' ? 'Lampiran tidak tersedia.' : 'Memuat lampiran…'}</p>}<FilePicker files={files} onChange={setFiles} disabled={busy}/><button className="refresh-button" type="button" disabled={busy || !files.length} onClick={() => { void upload() }}>{busy ? 'Mengunggah…' : 'Attach ke kartu'}</button><p role="status">{message}</p></section>
}
