// The desktop app's update button and settings (src/desktop.js): only in its own window.
import { expect, test } from 'bun:test'
import { connectDesktop, settingsHTML, updateBarHTML, usageNews } from '../src/desktop.js'

const state = (update, more = {}) => ({
  version: '0.2.0', build: 202612221938, update,
  switches: [{ id: 'autoUpdate', label: 'Update automatically', on: true }, { id: 'login', label: 'Start at login', on: false }],
  buttons: [{ id: 'pause', label: 'Pause' }], ...more,
})

test('a page outside the app has no settings and asks nobody for them', () => {
  const win = {}
  const d = connectDesktop(win, () => { throw new Error('nothing to draw') })
  expect(win.wafflesDesktop).toBeUndefined()
  expect(d.state).toBeNull()
  d.set('login', true) // and a stray press does nothing
  d.do('install')
  expect(updateBarHTML(d.state)).toBe('')
})

test('in the app: it says hello, keeps what the app sends, and passes presses on', () => {
  const sent = []
  const win = { webkit: { messageHandlers: { desktop: { postMessage: (m) => sent.push(m) } } } }
  let drawn = 0
  const d = connectDesktop(win, () => { drawn++ })
  win.wafflesDesktop(state({ phase: 'idle' }))
  expect(drawn).toBe(1)
  expect(d.state.version).toBe('0.2.0')
  d.set('login', true)
  d.do('install')
  expect(sent).toEqual([{ op: 'hello' }, { op: 'set', id: 'login', on: true }, { op: 'do', id: 'install' }])
})

test('the update bar shows only when there is an update to install', () => {
  for (const phase of ['idle', 'checking', 'current', 'downloading', 'failed']) expect(updateBarHTML(state({ phase, version: '0.3.0' }))).toBe('')
  const bar = updateBarHTML(state({ phase: 'ready', version: '0.3.0' }))
  expect(bar).toContain('data-desktop="install"')
  expect(bar).toContain('Restart to update')
})

test('settings: a switch asks for the other value, and the update row fits what is happening', () => {
  const html = settingsHTML(state({ phase: 'current', updated: 'updated just now' }))
  expect(html).toContain('aria-checked="true" data-desktop-set="autoUpdate" data-on=""')
  expect(html).toContain('aria-checked="false" data-desktop-set="login" data-on="1"')
  expect(html).toContain('>Up to date<')
  expect(html).toContain('data-desktop="check" >')
  expect(settingsHTML(state({ phase: 'checking' }))).toContain('data-desktop="check" disabled')
  expect(settingsHTML(state({ phase: 'ready', version: '0.3.0' }))).toContain('data-desktop="install"')
  expect(settingsHTML(state({ phase: 'failed', message: 'No <b>net</b>' }))).toContain('No &lt;b&gt;net&lt;/b&gt;')
})

test('in the Windows app: the same, through WebView2, and a row for what it can’t do yet has no switch', () => {
  const sent = []
  const win = { chrome: { webview: { postMessage: (m) => sent.push(m) } } }
  connectDesktop(win, () => {}).do('check')
  expect(sent).toEqual([{ op: 'hello' }, { op: 'do', id: 'check' }])
  const html = settingsHTML(state({ phase: 'idle' }, { switches: [{ id: 'overlay:slack', label: 'Slack', sub: true, soon: 'Not on Windows yet' }] }))
  expect(html).toContain('Not on Windows yet')
  expect(html).not.toContain('role="switch"')
})

const newsPage = () => {
  const sent = []; let drawn = 0
  const news = usageNews({ set: (id, on) => sent.push([id, on]), do: (id) => sent.push(id) }, () => { drawn++ })
  return { news, sent, look: (n, there = true) => { for (let i = 0; i < n; i++) news.tick(there) } }
}
test('usage data tells more than it did: one line, once, and it counts as seen only when somebody could read it', () => {
  const { news, sent, look } = newsPage()
  news.state(null); news.state({ usageNew: false }); look(60)
  expect([news.html(), sent]).toEqual(['', []])
  news.state({ usageNew: true })
  expect(news.html()).toContain('now also covers how you use Waffles')
  look(600, false); look(4)
  expect(sent).toEqual([])
  look(60)
  expect(sent).toEqual(['usageSeen'])
  news.state({ usageNew: false }) // the app has it; the line stays until they are done with it
  expect(news.html()).toContain('Turn off')
  news.press('ok')
  expect([news.html(), sent]).toEqual(['', ['usageSeen']])
  news.state({ usageNew: true })
  expect(news.html()).toBe('')
})

test('the line about usage data: OK before it was read for long is seen too; Turn off is off, and never "seen"', () => {
  const a = newsPage()
  a.news.state({ usageNew: true }); a.news.press('ok')
  expect(a.sent).toEqual(['usageSeen'])
  const b = newsPage()
  b.news.state({ usageNew: true }); b.look(2); b.news.press('off'); b.look(60)
  expect(b.sent).toEqual([['usage', false]])
  expect(b.news.html()).toContain('Usage data is off')
  const c = newsPage()
  c.news.state({ usageNew: true }); c.news.state({ switches: [{ id: 'usage', on: false }] })
  expect(c.news.html()).toBe('')
  b.news.press('ok')
  expect([b.news.html(), b.sent]).toEqual(['', [['usage', false]]])
})
