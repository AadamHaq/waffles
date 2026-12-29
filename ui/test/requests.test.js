// Who is waiting for a yes, and the invite card: names and addresses are other people's words.
import { expect, test } from 'bun:test'
import { askHTML, askLine, cardAsksHTML, goLabel, inviteHTML, requestsHTML, waitingCount } from '../src/requests.js'

const TIERS = [['close', 'Close', '', 'Shares freely.', 'Best friend'], ['team', 'Team', '', 'Shares work.', 'People you work with']]
const ask = { id: 'c.u', kind: 'opened', title: 'Is this Sam?', detail: 'Someone signed in as Sam Lee opened it.', note: 'As Team.', yes: 'Yes, connect', no: 'Not them', user: { name: 'Sam Lee' }, chat: { id: 'wa:1', title: 'Sam', network: 'whatsapp' } }

test('a question has its two answers and its chat; news has only OK; waiting for someone else has nothing to press', () => {
  const q = askHTML(ask)
  expect(q).toContain('data-ask="c.u" data-yes="1"')
  expect(q).toContain('>Yes, connect<')
  expect(q).toContain('>Not them<')
  expect(q).toContain('data-chat="wa:1"')
  expect(askHTML({ ...ask, kind: 'joined', yes: undefined, no: undefined, chat: undefined }).match(/<button/g)).toHaveLength(1)
  expect(askHTML({ ...ask, kind: 'waiting', yes: undefined, no: undefined, chat: undefined })).not.toContain('<button')
  expect(waitingCount([ask, { ...ask, kind: 'joined' }, { ...ask, kind: 'waiting' }])).toBe(2)
  expect(requestsHTML({ items: [] })).toContain('Nothing right now')
})

test('the card in an AI app shows three, and says how many more there are', () => {
  const five = [1, 2, 3, 4, 5].map((n) => ({ ...ask, id: `c.${n}` }))
  const html = cardAsksHTML(five, { busy: new Set(['c.2']) })
  expect(html.match(/data-yes="1"/g)).toHaveLength(3)
  expect(html).toMatch(/data-open-all="requests">2 more waiting for you</)
  expect(html.match(/disabled/g)).toHaveLength(2) // the one being answered
  expect(cardAsksHTML(five.slice(2))).not.toContain('more waiting')
})

test('in its chat it says all it says in the list: what it rests on, and what a yes changes', () => {
  const said = (html) => html.replace(/<button.*?<\/button>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  expect(said(askLine(ask))).toBe('Is this Sam? Someone signed in as Sam Lee opened it. As Team.')
  expect(said(askLine(ask))).toBe(said(askHTML({ ...ask, chat: undefined })))
  expect(said(askLine({ ...ask, note: undefined }))).toBe('Is this Sam? Someone signed in as Sam Lee opened it.')
})

test('while it is being answered, neither button can be pressed again', () => {
  expect(requestsHTML({ items: [ask] }, { busy: new Set(['c.u']) }).match(/disabled/g)).toHaveLength(2)
  expect(askLine(ask, false)).not.toContain('disabled')
})

test('what other people call themselves is text, never markup', () => {
  const bad = '<img src=x onerror=alert(1)>"\'&'
  const x = { ...ask, id: bad, title: bad, detail: bad, note: bad, yes: bad, no: bad, user: { name: bad }, chat: { id: bad, title: bad, network: bad } }
  for (const html of [askHTML(x), askLine(x), requestsHTML({ items: [x] })]) expect(html).not.toContain('<img src=x')
  const v = { phase: 'done', chat: { id: bad, name: bad, netName: bad, network: 'slack' }, made: { url: bad, tier: bad, email: bad, text: bad } }
  expect(inviteHTML(v, { tiers: TIERS })).not.toContain('<img src=x')
  expect(inviteHTML({ phase: 'form', email: bad, error: bad }, { tiers: TIERS, sent: [{ code: bad, label: bad, tier: 'team', at: 0 }, { code: bad, for: bad, tier: 'team', at: 0 }] })).not.toContain('<img src=x')
})

test('the invite card: a level has to be chosen, and the button says what it does', () => {
  const form = (v) => inviteHTML({ phase: 'form', kind: 'person', email: '', tier: null, ...v }, { tiers: TIERS })
  expect(form({})).toMatch(/type="submit" disabled>Get a link</)
  expect(form({ tier: 'team', email: 'nia@example.com' })).toMatch(/type="submit" >Send the invite</)
  expect(form({ tier: 'team' }).match(/aria-checked="true"/g)).toHaveLength(1)
  expect(goLabel('  ')).toBe('Get a link')
  const chat = form({ chat: { id: 'wa:1', name: 'Dana', netName: 'WhatsApp', network: 'whatsapp' } })
  expect(chat).not.toContain('inv-mail') // the chat says who it is for
  expect(chat).toContain('It only works for them.')
})

test('afterwards: the link, where to send it, and what they will have each other as', () => {
  const done = (made, chat) => inviteHTML({ phase: 'done', made: { url: 'https://waffles.to/i/abc', text: 'Join me: https://waffles.to/i/abc', tier: 'team', kind: 'person', ...made }, chat }, { tiers: TIERS })
  expect(done({ open: 'https://wa.me/447700900211?text=x' }, { name: 'Dana', netName: 'WhatsApp', network: 'whatsapp' })).toContain('data-url="https://wa.me/447700900211?text=x"')
  expect(done({ email: 'nia@example.com' })).toContain('mailto:nia%40example.com')
  const slack = done({}, { name: 'Dana', netName: 'Slack', network: 'slack' })
  expect(slack).not.toContain('data-url') // nothing here can open a Slack chat with words in it
  expect(slack).toContain('data-copy="Join me: https://waffles.to/i/abc"')
  expect(done({ kind: 'group', tier: 'group' })).toContain('up to 100 people')
})

test('invites sent: one that was taken has done its job, a group link has not', () => {
  const sent = [{ code: '1', kind: 'person', label: 'Dana', tier: 'team', at: 0, uses: 1 }, { code: '2', kind: 'person', email: 'nia@example.com', tier: 'team', at: 0, uses: 0 }, { code: '3', kind: 'group', label: 'Climbing', tier: 'group', at: 0, uses: 4 }]
  const html = inviteHTML({ phase: 'form' }, { tiers: TIERS, sent })
  expect([...html.matchAll(/data-inv-cancel="(\d)"/g)].map((m) => m[1])).toEqual(['2', '3'])
  expect(html).toContain('4 joined')
  // Who one was for, as this computer knows them: the server has no name for it.
  expect(inviteHTML({ phase: 'form' }, { tiers: TIERS, sent: [{ code: '4', kind: 'person', for: 'Sam from climbing', tier: 'team', at: 0, uses: 0 }] })).toContain('<b>Sam from climbing</b>')
})
