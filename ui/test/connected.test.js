// The window as a person meets it, one press after another: its one card (a chat app that has just connected, your
// account), and the line under a chat from another app.
import { afterEach, expect, test } from 'bun:test'

// As much of a page as ui.js draws on: every part keeps what was last written into it, and who listens to it.
const part = () => {
  const on = {}
  return { on, innerHTML: '', textContent: '', value: '', hidden: false, style: { setProperty() {} }, dataset: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, addEventListener: (type, fn) => { on[type] = fn }, setAttribute() {}, focus() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [] }
}
const had = Object.fromEntries(['window', 'document', 'location', 'matchMedia', 'addEventListener', 'MutationObserver'].map((k) => [k, globalThis[k]]))
afterEach(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v })

const YOU = { name: 'Robin', email: 'robin@example.com', computers: [], knownAs: [], canLink: [], groups: [], pages: {} }
async function show(call, seed = {}) {
  Object.assign(globalThis, { window: { innerWidth: 1000, innerHeight: 700 }, location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, MutationObserver: class { observe() {} }, document: { documentElement: part(), addEventListener() {}, activeElement: null } })
  const { mount } = await import('../src/ui.js')
  const { normalize, reduce } = await import('../src/store.js')
  const parts = new Map(), root = part()
  let hear = () => {}
  root.querySelector = (s) => { if (!parts.has(s)) parts.set(s, part()); return parts.get(s) }
  const state = normalize({ me: 'me', users: [{ id: 'me', name: 'Robin' }], chats: [], messages: [], bridges: { slack: { status: 'unlinked' }, teams: { status: 'unlinked' } }, ...seed })
  mount(root, { kind: 'local', state, host: {}, subscribe(fn) { hear = fn }, onHost() {}, call, supports: () => false, requestDisplayMode: async () => null })
  await Bun.sleep(0)
  const text = (s) => parts.get(s).innerHTML.replace(/<\/?b>/g, '').replace(/<[^>]+>/g, ' ').replaceAll('&#39;', "'").replace(/\s+/g, ' ').trim()
  return {
    event: async (ev) => { hear(reduce(state, ev), ev); await Bun.sleep(5) },
    foot: () => [text('.bridge-line'), parts.get('.ask-here').hidden ? '' : text('.ask-here')],
    press: async (d) => { const b = { dataset: d, matches: () => false, closest: (s) => (s === '.menu' ? null : b) }; root.on.click({ target: b }); await Bun.sleep(5) },
    card: () => text('.linkv'),
    html: (s) => parts.get(s).innerHTML,
  }
}

test('a chat app that has connected says so, with the account it is, and your account is a page of its own', async () => {
  for (const [network, name] of [['slack', 'Slack'], ['teams', 'Teams']]) {
    const w = await show(async (m) => (m === 'bridge' ? { network, status: 'linked', account: 'Acme' } : m === 'account' ? YOU : null))
    await w.press({ link: network })
    expect(w.card()).toContain(`${name} is connected Acme`)
    await w.press({ account: '1' })
    expect(w.card()).toStartWith('Your account')
    expect(w.card()).toContain('robin@example.com')
    await w.press({ closeLink: '1' })
    expect(w.card()).toBe('')
  }
})

test('a chat that counts as somebody it isn\'t with: "Not them?" asks, a no takes it back, and that can be undone', async () => {
  const MUM = 'wa:447700900211@s.whatsapp.net', BEN = { id: 'ben', name: 'Ben <Lowe>', email: 'ben@example.com' }, said = []
  let at = 0, counted = true, now
  const w = await show(async (m, p) => {
    if (m !== 'answer') return null
    if (p.yes === undefined) return { request: { id: `same:${at}:ben`, kind: 'same', user: BEN, chat: { id: p.id }, title: 'Is this Ben <Lowe>?', detail: 'It counts as theirs.', note: 'A yes keeps it so.', yes: 'Yes, same person', no: 'No' } }
    if (p.id !== `same:${at}:ben`) throw Object.assign(new Error('That has changed since you were asked.'), { code: 'no_request' })
    said.push([p.id, p.yes])
    await w.event({ type: 'linked', chatId: MUM, user: p.yes ? 'ben' : null })
    at++
    return p.yes ? { status: 'linked' } : { status: 'kept_apart', id: `same:${at}:ben`, chat: MUM, user: BEN, ...(counted ? { was: true } : {}), ...(now ? { now } : {}) }
  }, {
    users: [{ id: 'me', name: 'Robin' }, BEN, { id: 'rosa', name: 'Rosa' }, { id: 'wa:mum', name: 'Mum', bridge: 'whatsapp' }],
    chats: [{ id: MUM, kind: 'dm', transport: 'whatsapp', title: 'Mum', members: ['me', 'wa:mum'], unread: {}, sees: {} }], links: { [MUM]: 'ben' },
  })
  const ben = 'Ben &lt;Lowe&gt;'
  await w.press({ chat: MUM })
  const with_ = (name) => `Reply in WhatsApp. ${name} is on Waffles, so your agents can help here. What your AI shares Not them?`
  const nobody = 'Reply in WhatsApp. Your agents can help here once Mum is on Waffles. Invite them'
  const asked = ['Reply in WhatsApp.', `Is this ${ben}? It counts as theirs. A yes keeps it so. Yes, same person No`]
  expect(w.foot()).toEqual([with_(ben), ''])
  await w.press({ doubt: MUM })
  expect(w.foot()).toEqual(asked) // in the node's words
  await w.press({ ask: 'same:0:ben', yes: '1' }) // it is, after all
  expect(w.foot()).toEqual([with_(ben), ''])
  await w.press({ doubt: MUM }); await w.press({ ask: 'same:1:ben' })
  for (const heard of ['before the answer', 'after it']) {
    if (heard === 'after it') { await w.event({ type: 'linked', chatId: MUM, user: null }); await Bun.sleep(100) }
    expect([heard, ...w.foot()]).toEqual([heard, nobody.replace('Your', `This isn't ${ben}, then. Undo · Your`), ''])
  }
  await w.press({ ask: 'same:2:ben', yes: '1' })
  expect(w.foot()).toEqual([with_(ben), ''])
  expect(said).toEqual([['same:0:ben', true], ['same:1:ben', false], ['same:2:ben', true]])
  // Answered elsewhere while the question is open here, or while the no can be taken back: it is over here too, once they press it.
  await w.press({ doubt: MUM })
  at++
  await w.press({ ask: 'same:3:ben' })
  expect(w.foot()).toEqual([with_(ben), ''])
  await w.press({ doubt: MUM }); await w.press({ ask: 'same:4:ben' })
  expect(w.foot()[0]).toContain(`This isn't ${ben}, then. Undo · `)
  at++
  await w.press({ ask: 'same:5:ben', yes: '1' })
  expect(w.foot()).toEqual([nobody, ''])
  // A no to a question about somebody it never counted as: there is nothing to undo, only to say that it is them. Until it is somebody's.
  counted = false
  await w.press({ ask: 'same:6:ben' })
  expect(w.foot()).toEqual([nobody.replace('Your', `This isn't ${ben}, then. It is them · Your`), ''])
  await w.event({ type: 'linked', chatId: MUM, user: 'ben' })
  for (let i = 0; i < 200 && w.foot()[0] !== with_(ben); i++) await Bun.sleep(5) // (events are drawn a few at a time)
  expect(w.foot()).toEqual([with_(ben), ''])
  // Somebody else is in it by the time they answer: it was about him.
  await w.press({ doubt: MUM })
  expect(w.foot()).toEqual(asked)
  await w.event({ type: 'linked', chatId: MUM, user: 'rosa' })
  for (let i = 0; i < 200 && w.foot()[1]; i++) await Bun.sleep(5) // (events are drawn a few at a time)
  expect(w.foot()).toEqual([with_('Rosa'), ''])
  // A no that makes it somebody else's at once can be undone as well, in whichever order the two are heard of. News of anyone after that is another matter.
  const drawn = async (foot) => { for (let i = 0; i < 200 && w.foot()[0] !== foot; i++) await Bun.sleep(5); return w.foot() }
  await w.event({ type: 'linked', chatId: MUM, user: 'ben' }); await drawn(with_(ben)); await w.press({ doubt: MUM })
  counted = true; now = { id: 'rosa', name: 'Rosa' }
  await w.press({ ask: `same:${at}:ben` }); await w.event({ type: 'linked', chatId: MUM, user: 'rosa' })
  const back = with_('Rosa').replace('Rosa', `This isn't ${ben}, then. Undo · Rosa`)
  expect(await drawn(back)).toEqual([back, ''])
  await w.event({ type: 'linked', chatId: MUM, user: null }); await w.event({ type: 'linked', chatId: MUM, user: 'ben' })
  expect(await drawn(with_(ben))).toEqual([with_(ben), ''])
})

test('a suggestion that waits can be seen, and sent, also where only the AIs have spoken and when its message is further up', async () => {
  const suggestion = (msgId) => ({ a_1: { id: 'a_1', chatId: 'dm:finn', msgId, owner: 'me', state: 'ready', agents: [{ owner: 'me', harness: 'claude' }], log: [], startedAt: 1, proposal: { label: 'Say yes to Thursday?', action: 'Send', payload: { kind: 'text', text: 'Thursday works' } } } })
  const said = [{ id: 'm1', from: 'u_finn', ts: 1, text: 'Hi Robin' }, { id: 'm2', from: 'u_finn', ts: 2, text: 'Thursday?' }]
  for (const [msgId, messages] of [[null, []], ['between-the-ais', []], [null, said], ['further-up', said], ['m1', said]]) {
    const w = await show(async () => null, { users: [{ id: 'me', name: 'Robin' }, { id: 'u_finn', name: 'Finn' }], chats: [{ id: 'dm:finn', transport: 'waffles', kind: 'dm', title: 'Finn', members: ['me', 'u_finn'], unread: {}, sees: { me: true } }], messages: { 'dm:finn': messages }, assists: suggestion(msgId) })
    await w.press({ chat: 'dm:finn' })
    expect([msgId, w.html('.msgs').split('data-approve="a_1"').length - 1]).toEqual([msgId, 1])
  }
})
