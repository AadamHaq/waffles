// What the window tells the engine of what is pressed (src/used.js): the button's name, never what is on it.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import list from '../../shared/reports.json'
import { buttonName, placeOf, watchUse } from '../src/used.js'

const { what } = list.events.pressed.facts
// data-gp-toggle -> gpToggle
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())

test('each button of the window has a name, and the name is on the list', () => {
  // Closing, going back and moving between cards say nothing about what somebody wants; a chat is told as chat_opened.
  const QUIET = /^(back|chat|close|closeLink|closeSheet|closeView|cancelReply|openAll|fullscreen|cue|digestSeen|gpClose|gpQuick|gpToggle|gpSession|gpPart|w|id|mid|on|key|continue|done|open|page|ai|look|lookAi|source|switch|repair|usageNews)$/
  const src = join(import.meta.dir, '../src')
  const code = readdirSync(src).filter((f) => f.endsWith('.js') && !/setup|demo|dev/.test(f)).map((f) => readFileSync(join(src, f), 'utf8')).join('\n')
  const found = [...new Set([...code.matchAll(/<(?:button|a)\b[^>]*?\sdata-([a-z-]+)=/g)].map((m) => camel(m[1])))]
  expect(found.length).toBeGreaterThan(25)
  const value = { menu: 'providers', desktop: 'install', link: 'slack', cal: 'read' }
  expect(found.filter((k) => !QUIET.test(k) && !what.includes(buttonName({ [k]: value[k] || 'x' })))).toEqual([])
  for (const n of list.events.source_day.facts.source) expect(what).toContain(buttonName({ link: n }))
})

function page() {
  const on = {}, listen = (e, f) => { (on[e] ??= []).push(f) }, fire = (e, x = {}) => (on[e] || []).forEach((f) => f(x))
  const doc = { visibilityState: 'visible', addEventListener: listen }, win = { document: doc, addEventListener: listen, navigator: { userAgent: '' }, chrome: { webview: {} } }
  const told = []; let t = 0
  const use = watchUse(win, { addEventListener: listen }, (event, facts) => told.push([event, facts]), {
    now: () => t, chatOf: (id) => ({ 'wa:Rosa': { transport: 'whatsapp', kind: 'dm' } })[id], inviting: () => ({ tier: 'close', chat: { name: 'Rosa' }, made: { kind: 'person', url: 'x' } }),
  })
  const press = (dataset, inside) => fire('click', { target: { closest: () => ({ dataset, closest: (q) => q === inside }) } })
  return { told, use, press, fire, wait: (s) => { t += s * 1000 }, see: (v) => { doc.visibilityState = v; fire('visibilitychange') } }
}

test('a visit: opened, how long somebody was busy, how often they pressed, and put away', () => {
  const p = page()
  p.wait(10); p.fire('pointermove')
  p.wait(3600); p.fire('keydown') // left open over lunch: not busy; after half an hour a visit is told
  p.wait(20); p.press({ approve: 'as_Rosa' })
  p.see('hidden'); p.see('hidden'); p.see('visible')
  expect(p.told).toEqual([
    ['window_opened', { place: 'window' }], ['visit', { place: 'window', at_least_seconds: 10, at_least_presses: 0 }],
    ['pressed', { place: 'window', what: 'approve' }], ['visit', { place: 'window', at_least_seconds: 20, at_least_presses: 1 }], ['window_opened', { place: 'window' }],
  ])
})

test('a chat, an invite and its link: the app and the level, not who', () => {
  const p = page()
  p.press({ chat: 'wa:Rosa' }); p.press({ chat: 'gone' }); p.press({ invite: '1' }); p.press({ invTier: 'close' }); p.press({ copy: 'https://example.com/i/Rosa' }, '.inv-done'); p.press({ url: 'https://wa.me/?text=Rosa' }, '.inv-done'); p.press({ ask: 'opened:Rosa', yes: '1' }); p.press({ ask: 'opened:Rosa' }); p.press({ tab: 'x' })
  expect(p.told.slice(1)).toEqual([
    ['chat_opened', { place: 'window', source: 'whatsapp', kind: 'one' }], ['pressed', { place: 'window', what: 'invite' }], ['invite', { step: 'asked', kind: 'not_chosen', how: 'not_chosen', by: 'person' }],
    ['pressed', { place: 'window', what: 'invite_level' }], ['pressed', { place: 'window', what: 'copy' }], ['invite', { step: 'copied', kind: 'close', how: 'chat', by: 'person' }],
    ['pressed', { place: 'window', what: 'open_link' }], ['invite', { step: 'opened', kind: 'close', how: 'chat', by: 'person' }], ['pressed', { place: 'window', what: 'request_yes' }], ['pressed', { place: 'window', what: 'request_no' }],
  ])
  expect(JSON.stringify(p.told)).not.toMatch(/Rosa/)
})

test('the calendar: that one was added or taken away, never its link, nor whose it is', () => {
  const p = page(), LINK = 'https://calendar.google.com/calendar/ical/rosa%40example.com/private-0123/basic.ics'
  p.press({ cal: 'read' }); p.press({ url: 'https://calendar.google.com/calendar/r/settings' })
  p.fire('submit', { target: { closest: (q) => (q === '.cal-f' ? { value: LINK } : null) } })
  p.press({ cal: 'sure' }); p.press({ cal: 'keep' }); p.press({ cal: 'remove' }); p.press({ agentOn: '1' })
  expect(p.told.slice(1).map(([, f]) => f.what)).toEqual(['calendar', 'open_link', 'add_calendar', 'remove_calendar', 'agent_switched'])
  expect(p.told.filter(([, f]) => f.what && !what.includes(f.what))).toEqual([])
  expect(JSON.stringify(p.told)).not.toMatch(/google|https|rosa|private|\.ics/i)
})

test('an app window is told from a browser, also on Linux', () => {
  const ua = (userAgent) => placeOf({ navigator: { userAgent } })
  expect(ua('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15')).toBe('window')
  expect(ua('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe('browser')
  expect(ua('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('browser')
})

test('a search that finds nothing is told once they stop typing, and not what it was', async () => {
  const on = {}, told = []; let empty = true
  const root = { addEventListener: (e, f) => { (on[e] ??= []).push(f) }, querySelector: () => (empty ? {} : null) }
  const win = { document: { visibilityState: 'visible', addEventListener() {} }, addEventListener() {}, navigator: {} }
  watchUse(win, root, (event, facts) => told.push([event, facts]), { settleMs: 5 })
  const type = async (value) => { for (const f of on.input) f({ target: { value, matches: (q) => q === '.l-search' } }); await Bun.sleep(1) }
  await type('Ro'); await type('Rosa'); await Bun.sleep(20)
  await type(''); await Bun.sleep(20)
  empty = false; await type('Ana'); await Bun.sleep(20)
  expect(told.slice(1)).toEqual([['shown', { what: 'nothing_found' }]])
})
