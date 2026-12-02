// @ts-expect-error jsdom ships no types in this dependency set.
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'
import { Chat } from './Chat.tsx'
test('chat UI loads bubbles and sends with same-origin header', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' })
  const prior = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const calls: RequestInit[] = []
  globalThis.fetch = async (url, init) => {
    if (init?.method === 'POST') calls.push(init)
    return new Response(JSON.stringify(String(url) === '/api/chat' ? { enabled: true, agents: [{ profile: 'developer', locked: false }] } : { messages: [{ id: '1', role: 'assistant', text: 'Halo developer', status: 'done' }] }), { status: 200 })
  }
  const root = createRoot(document.getElementById('root')!)
  try {
    await act(async () => { root.render(createElement(Chat)); await new Promise(resolve => setTimeout(resolve, 20)) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(document.body.textContent).toContain('Halo developer')
    const textarea = document.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'Tolong rencana')
      textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      textarea.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
    expect(document.querySelector('[aria-label="Lampirkan file"]')).not.toBeNull()
    expect(document.querySelector('[aria-label="Input suara"]')).not.toBeNull()
    await act(async () => { document.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(calls[0]?.headers).toMatchObject({ 'x-ruang-request': '1' })
    expect(calls[0]?.body).toContain('Tolong rencana')
    expect(document.querySelector('textarea')?.getAttribute('maxlength')).toBe('16000')
  } finally { await act(async () => root.unmount()); Object.assign(globalThis, prior); dom.window.close() }
})
test('project group appears in sidebar and shows per-agent author in bubbles', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' })
  const prior = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const urls: string[] = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    const body = String(url) === '/api/chat' ? { enabled: true, agents: [{ profile: 'perseus', locked: false }] }
      : String(url) === '/api/groups' ? { groups: [{ slug: 'adelia', name: 'Adelia', running: 'developer' }] }
      : String(url) === '/api/groups/adelia' ? { messages: [{ id: '1', role: 'assistant', author: 'hydra', text: 'QA lulus @perseus', status: 'done' }] }
      : { messages: [] }
    return new Response(JSON.stringify(body), { status: 200 })
  }
  const root = createRoot(document.getElementById('root')!)
  try {
    await act(async () => { root.render(createElement(Chat)); await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(document.body.textContent).toContain('# adelia')
    expect(document.body.textContent).toContain('Developer Sedang mengetik')
    const tab = [...document.querySelectorAll('[role=tab]')].find(item => item.textContent?.includes('# adelia')) as HTMLButtonElement
    await act(async () => { tab.click(); await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(urls).toContain('/api/groups/adelia')
    expect(document.querySelector('.chat-author')?.textContent).toBe('Hydra')
    expect(document.querySelector('textarea')?.getAttribute('placeholder')).toContain('grup adelia')
  } finally { await act(async () => root.unmount()); Object.assign(globalThis, prior); dom.window.close() }
})
test('poll does not yank a reader who scrolled up back to the bottom', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' })
  const prior = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url) === '/api/chat' ? { enabled: true, agents: [{ profile: 'perseus', locked: false }] } : String(url) === '/api/groups' ? { groups: [] } : { messages: [{ id: '1', role: 'assistant', text: 'lama', status: 'done' }] }), { status: 200 })
  const root = createRoot(document.getElementById('root')!)
  try {
    await act(async () => { root.render(createElement(Chat)); await new Promise(resolve => setTimeout(resolve, 20)) })
    const box = document.querySelector('.chat-history') as HTMLDivElement
    Object.defineProperties(box, { scrollHeight: { value: 1000 }, clientHeight: { value: 300 }, scrollTop: { value: 100, writable: true } })
    await act(async () => { box.dispatchEvent(new dom.window.Event('scroll')); await new Promise(resolve => setTimeout(resolve, 2100)) })
    expect(box.scrollTop).toBe(100)
  } finally { await act(async () => root.unmount()); Object.assign(globalThis, prior); dom.window.close() }
})
