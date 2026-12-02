import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

// Server-owned review snapshot: agents only write BRD.md/PRD.md and design/; the office copies them after each group turn.
const DOCS = ['BRD.md', 'PRD.md']
const ASSET = /\.(html|css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf)$/i
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const inline = (s: string) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')

/** Minimal Markdown (headings, lists, tables, code fences, quotes, paragraphs). ponytail: no nested lists/links; add a parser if docs need them. */
export function renderMarkdown(md: string) {
  const out: string[] = []; let list = ''; let table = false
  const close = () => { if (list) out.push(`</${list}>`); if (table) out.push('</table>'); list = ''; table = false }
  const lines = md.replace(/\r/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]; let m: RegExpMatchArray | null
    if (line.startsWith('```')) { close(); const code: string[] = []; while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]); out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`) }
    else if ((m = line.match(/^(#{1,6})\s+(.*)/))) { close(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`) }
    else if (/^\s*\|.*\|\s*$/.test(line)) {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue
      if (!table) { close(); table = true; out.push('<table>') }
      out.push(`<tr>${line.trim().slice(1, -1).split('|').map(c => `<td>${inline(c.trim())}</td>`).join('')}</tr>`)
    } else if ((m = line.match(/^\s*([-*]|\d+\.)\s+(.*)/))) {
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul'
      if (list !== kind) { close(); list = kind; out.push(`<${kind}>`) }
      out.push(`<li>${inline(m[2])}</li>`)
    } else if ((m = line.match(/^>\s?(.*)/))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`) }
    else if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) { close(); out.push('<hr>') }
    else if (line.trim()) { close(); out.push(`<p>${inline(line)}</p>`) }
    else close()
  }
  close(); return out.join('\n')
}

const page = (title: string, body: string) => `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1d2433}table{border-collapse:collapse;width:100%;margin:1rem 0}td{border:1px solid #d6dbe4;padding:.4rem .6rem;vertical-align:top}tr:first-child td{font-weight:600;background:#f3f5f8}code{background:#f3f5f8;padding:0 .25rem;border-radius:4px}pre{background:#f3f5f8;padding:1rem;overflow:auto}blockquote{border-left:4px solid #d6dbe4;margin:0;padding-left:1rem;color:#555}a{color:#0b63c5}</style></head><body>${body}</body></html>`

/** Rebuild /review/<slug>/ from the workspace. Returns the files a reviewer can open. */
export function syncReview(workspace: string, reviewRoot: string, slug: string) {
  const target = join(reviewRoot, slug); const links: string[] = []
  const docs = DOCS.filter(name => existsSync(join(workspace, name)))
  const design = join(workspace, 'design')
  const hasDesign = existsSync(join(design, 'index.html'))
  const research = join(workspace, 'research')
  const hasResearch = existsSync(join(research, 'index.html'))
  if (!docs.length && !hasDesign && !hasResearch) return links
  mkdirSync(target, { recursive: true })
  for (const name of docs) {
    const md = readFileSync(join(workspace, name), 'utf8'); const base = name.replace(/\.md$/, '')
    writeFileSync(join(target, name), md)
    writeFileSync(join(target, `${base}.html`), page(base, `<p><a href="./">← Review</a> · <a href="${name}">Download ${name}</a></p>${renderMarkdown(md)}`))
    links.push(`${base}.html`, name)
  }
  rmSync(join(target, 'design'), { recursive: true, force: true })
  if (hasDesign) {
    cpSync(design, join(target, 'design'), { recursive: true, filter: src => { const name = src.split(/[\\/]/).at(-1) || ''; return !name.startsWith('.') && (src === design || !extname(name) || ASSET.test(name)) } })
    if (existsSync(join(design, 'kv.html'))) links.unshift('design/kv.html')
    links.unshift('design/')
  }
  if (hasResearch) {
    cpSync(research, join(target, 'research'), { recursive: true, filter: src => { const name = src.split(/[\\/]/).at(-1) || ''; return !name.startsWith('.') && (src === research || !extname(name) || ASSET.test(name)) } })
    links.push('research/')
  }
  const label = (link: string) => link === 'research/' ? 'Riset &amp; Benchmark (presentasi)' : link === 'design/' ? 'Mockup (klik untuk mencoba)' : link === 'design/kv.html' ? 'Key Visual (1:1, 4:5, 9:16, 16:9)' : link.endsWith('.md') ? `Download ${link}` : `Baca ${link.replace('.html', '')}`
  writeFileSync(join(target, 'index.html'), page(`Review ${slug}`, `<h1>Review ${esc(slug)}</h1><ul>${links.map(link => `<li><a href="${link}">${label(link)}</a></li>`).join('')}</ul>`))
  return links
}
