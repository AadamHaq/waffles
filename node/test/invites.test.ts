// Whose invite is it: comparing the messages that brought someone a personal link with the ones it was sent in.
import { describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { akin, alike, decide, groupCode, inviteCode, numberOf, sealOf, sharedId, type SentIn } from '../src/invites'
import { openStore } from '../src/store'

const CODE = 'a1B2c3D4e5F6', LEO = '447700900001', BOB = '447700900114'
// A chat Leo sent it in, with who has that number.
const chat = (name: string, to: string | undefined, o: Partial<SentIn> = {}): SentIn => ({ chat: `wa:${name}`, name, network: 'whatsapp', ids: [`wa:3EB0${name}`], to, by: LEO, ...o })
const NIA = chat('Nia', '447700900104'), SAM = chat('Sam', '447700900105'), IM = chat('Nia R', '', { chat: 'im:nia', network: 'imessage', ids: ['im:G1'], by: '' })
// What a computer on that number says that has these messages, and what Leo's says to it.
const seen = (to: string | undefined, ...ids: string[]) => ids.map((id) => sealOf(CODE, 'seen', id, to))
const back = (...ids: string[]) => ids.map((id) => sealOf(CODE, 'back', id, LEO))
const who = (s: string[], sentIn: SentIn[], name = 'Someone', email = '') => decide({ code: CODE, name, email, seen: s, sentIn })

describe('decide', () => {
  test('certain: they have the very message it was sent in, and it came to them', () => {
    expect(who(seen(NIA.to, 'wa:3EB0Nia'), [NIA])).toEqual({ answer: 'yes', chats: [NIA.chat], back: back('wa:3EB0Nia') })
    expect(who(seen(SAM.to, 'wa:other', 'wa:3EB0Sam'), [NIA, SAM])).toEqual({ answer: 'yes', chats: [SAM.chat], back: back('wa:3EB0Sam') })
    expect(who(seen('', 'im:G1'), [IM])).toEqual({ answer: 'yes', chats: [IM.chat], back: [sealOf(CODE, 'back', 'im:G1')] })
  })
  test('what goes back says who sent it: nothing does where this computer doesn\'t know its own number', () => {
    expect(who(seen(NIA.to, 'wa:3EB0Nia'), [{ ...NIA, by: undefined }])).toEqual({ answer: 'yes', chats: [NIA.chat] })
    expect(who(seen(NIA.to, 'wa:3EB0Nia'), [{ ...NIA, by: BOB }]).back).not.toEqual(back('wa:3EB0Nia'))
  })
  test('a copy someone passed on is another message, and what another invite was sealed with is no use here', () => {
    for (const name of ['Someone', 'Nia']) expect(who(seen(BOB, 'wa:3EB0Forwarded'), [NIA], name)).toEqual({ answer: 'ask', passed: NIA.chat }) // not "is this Nia?"
    expect(who([sealOf('anotherCode1', 'seen', 'wa:3EB0Nia', NIA.to)], [NIA]).answer).toBe('ask')
    expect(who(back('wa:3EB0Nia'), [NIA]).answer).toBe('ask') // nor the inviter's own word, sent back
  })
  test('a WhatsApp broadcast is one message to many: who has it from their own chat isn\'t in for the one that is known here', () => {
    expect(who(seen(BOB, 'wa:3EB0Nia'), [NIA])).toEqual({ answer: 'ask', passed: NIA.chat })
    expect(who(seen(BOB, 'wa:3EB0Nia'), [NIA, SAM], 'Nia')).toEqual({ answer: 'ask' }) // whatever they call themselves
  })
  test('a number that isn\'t known shows nothing: a person says', () => {
    const lid = chat('Nia', undefined)
    for (const to of [NIA.to, undefined, '']) {
      expect(who(seen(to, 'wa:3EB0Nia'), [lid])).toEqual({ answer: 'ask', only: lid.chat })
      expect(who(seen(to, 'wa:3EB0Nia'), [lid], 'Nia Shah')).toEqual({ answer: 'ask', chat: lid.chat })
    }
  })
  test('a chat vouches for one account: whoever shows the same message after them is asked about', () => {
    const hers = seen(NIA.to, 'wa:3EB0Nia')
    expect(who(hers, [{ ...NIA, taken: true }])).toEqual({ answer: 'ask', taken: NIA.chat, shown: true, back: back('wa:3EB0Nia') })
    expect(who(hers, [{ ...NIA, taken: true }, SAM], 'Sam')).toMatchObject({ answer: 'ask', taken: NIA.chat }) // not "is this Sam?"
    // Two chats with her, and one of them has vouched for someone already.
    expect(who([...hers, ...seen('', 'im:G1')], [{ ...NIA, taken: true }, IM])).toMatchObject({ answer: 'yes', chats: [IM.chat] })
  })
  test('it counts as somebody else\'s, or somebody had its messages who isn\'t the one it is with: having them isn\'t enough there, and a person says', () => {
    const hers = seen(NIA.to, 'wa:3EB0Nia'), nia: SentIn = { ...NIA, unsure: true }
    expect(who(hers, [nia, SAM], 'Sam')).toEqual({ answer: 'ask', chat: NIA.chat, back: back('wa:3EB0Nia') })
    expect(who(hers, [{ ...nia, taken: true }])).toEqual({ answer: 'ask', taken: NIA.chat, shown: true, back: back('wa:3EB0Nia') })
    expect(who([...hers, ...seen(SAM.to, 'wa:3EB0Sam')], [nia, SAM])).toMatchObject({ answer: 'yes', chats: [SAM.chat] })
    // An address that Apple vouches for is something else.
    expect(who([], [{ ...IM, unsure: true, email: 'nia@example.com' }], 'N', 'nia@example.com')).toEqual({ answer: 'yes', chats: [IM.chat] })
  })
  test('a broadcast whose chats are here: the one they say it came to is named, and a person says, as they all have the message', () => {
    const [nia, sam] = [chat('Nia', NIA.to, { ids: ['wa:B1'] }), chat('Sam', SAM.to, { ids: ['wa:B1', 'wa:3EB0Sam'] })]
    expect(who(seen(NIA.to, 'wa:B1'), [nia, sam])).toEqual({ answer: 'ask', chat: nia.chat, back: back('wa:B1') })
    expect(who(seen(SAM.to, 'wa:B1'), [nia, sam], 'Nia')).toEqual({ answer: 'ask', chat: sam.chat, back: back('wa:B1') })
    expect(who(seen(SAM.to, 'wa:B1', 'wa:3EB0Sam'), [nia, sam])).toMatchObject({ answer: 'yes', chats: [sam.chat] }) // one that only Sam has
    expect(who(seen(BOB, 'wa:B1'), [nia, sam])).toEqual({ answer: 'ask' }) // sent to him too, in a chat that isn't here
    expect(who(seen(NIA.to, 'wa:B1'), [nia, { ...sam, to: undefined }], 'Sam')).toEqual({ answer: 'ask', chat: nia.chat, back: back('wa:B1') })
    expect(who(seen(NIA.to, 'wa:B1'), [{ ...nia, taken: true }, sam])).toEqual({ answer: 'ask', taken: nia.chat, shown: true, back: back('wa:B1') })
    const moved = { ...nia, chat: 'wa:1@lid', name: 'Nia (old)' } // two chats with that number: the one with her name
    expect(who(seen(NIA.to, 'wa:B1'), [moved, nia, sam], 'Nia')).toEqual({ answer: 'ask', chat: nia.chat, back: back('wa:B1') })
  })
  test('one person\'s chat that is here twice, before and after WhatsApp moved it: both are theirs', () => {
    const moved = chat('Nia', NIA.to, { chat: 'wa:1@lid', ids: NIA.ids })
    expect(who(seen(NIA.to, 'wa:3EB0Nia'), [NIA, moved])).toMatchObject({ answer: 'yes', chats: [NIA.chat, moved.chat] })
  })
  test('sent to them in two apps: both chats are theirs', () => {
    expect(who([...seen(NIA.to, 'wa:3EB0Nia'), ...seen('', 'im:G1')], [NIA, IM])).toMatchObject({ answer: 'yes', chats: [NIA.chat, IM.chat] })
  })
  test('the address Apple or their company has for the chat is the one they sign in with', () => {
    for (const network of ['imessage', 'teams']) expect(who([], [chat('Nia', '', { network, ids: [], email: 'nia@example.com' })], 'N', ' Nia@Example.com ')).toEqual({ answer: 'yes', chats: ['wa:Nia'] })
    // In an email anyone can write any address.
    expect(who([], [chat('Nia', '', { network: 'email', ids: [], email: 'nia@example.com' })], 'N', 'nia@example.com').answer).toBe('ask')
    expect(who([], [chat('Nia', '', { network: 'imessage', ids: [], email: '' })], 'N', '').answer).toBe('ask')
  })
  test('everyone it was sent to has joined with it: still asked, saying so, since a message may not have reached this computer', () => {
    const taken = true
    expect(who([], [{ ...NIA, taken }])).toEqual({ answer: 'ask', taken: NIA.chat })
    expect(who(seen(BOB, 'wa:x'), [{ ...NIA, taken }, { ...SAM, taken }])).toEqual({ answer: 'ask', taken: SAM.chat })
    expect(who([], [{ ...NIA, taken }, SAM], 'Sam Lee')).toEqual({ answer: 'ask', chat: SAM.chat }) // Sam hasn't
    expect(who(seen(BOB, 'wa:x'), [{ ...NIA, taken }, SAM], 'Sam Lee')).toEqual({ answer: 'ask', passed: SAM.chat }) // and this isn't Sam
  })
  test('that no other chat is left doesn\'t say it is theirs: it is named only where they go by its name', () => {
    expect(who([], [NIA])).toEqual({ answer: 'ask', only: NIA.chat })
    expect(who([], [{ ...NIA, taken: true }, SAM])).toEqual({ answer: 'ask', only: SAM.chat })
    expect(who([], [NIA], 'Nia Shah')).toEqual({ answer: 'ask', chat: NIA.chat })
    expect(who([], [])).toEqual({ answer: 'ask' })
  })
  test('sent to several: the one whose name is theirs, if it is one', () => {
    expect(who([], [NIA, SAM])).toEqual({ answer: 'ask' })
    for (const name of ['sam', 'Sam Lee']) expect(who([], [NIA, SAM], name)).toEqual({ answer: 'ask', chat: SAM.chat })
    const work = chat('Nia (work)', BOB)
    expect(who([], [NIA, work, SAM], 'Nia Shah')).toEqual({ answer: 'ask' }) // either
    expect(who([], [NIA, work, SAM], 'nia')).toEqual({ answer: 'ask', chat: NIA.chat })
    // Another message brought it to them, so it is no chat whose message is here: only one it was made for.
    expect(who(seen(BOB, 'wa:x'), [NIA, SAM], 'Sam')).toEqual({ answer: 'ask' })
    expect(who(seen(BOB, 'wa:x'), [NIA, { ...SAM, ids: [] }])).toEqual({ answer: 'ask' })
    expect(who(seen(BOB, 'wa:x'), [NIA, { ...SAM, ids: [] }], 'Sam')).toEqual({ answer: 'ask', chat: SAM.chat })
  })
})

test('two names of one person, by the look of them', () => {
  for (const [a, b] of [['Nia', 'Nia Shah'], ['Nia (work)', 'Nia Shah'], ['Shah, Nia', 'Nia Shah'], ['NIA', 'nia shah'], ['Zoë', 'Zoe Hart'], ['Dr Nia Shah', 'Nia Shah'], ['~Nia', 'Nia'], ['王伟', '王伟'], ['Nia-Rose', 'Nia Rose Shah'],
    ['Nia S', 'Nia Shah'], ['Nia S.', 'Nia Shah'], ['Sam from climbing', 'Sam Lee'], ['Sam - gym', 'Sam Lee'], ['Sam 2', 'Sam Lee'], ['🌸 Nia', 'Nia Shah'], ['Nia R Shah', 'Nia Shah'], ["O'Neill, Una", 'Una O’Neill'], ['Пётр', 'Петр Ильин'], ['مُحَمَّد', 'محمد علي'],
    ['❤️ Nia', 'Nia Shah'], ['Nia❤️', 'Nia Shah'], ['☀️ Nia Shah', 'Nia'], ['1. Nia', 'Nia Shah'], ['Nia from Work', 'Nia Shah'], ['Ana de Souza', 'Ana Souza'], ['Sara al-Sayed', 'Sara Sayed'], ['Mr Sam Lee', 'Sam Lee']]) {
    expect([a, b, alike(a!, b!), alike(b!, a!)]).toEqual([a, b, true, true])
  }
  for (const [a, b] of [['Nia', 'Tania'], ['Sal', 'Salim Aziz'], ['Nia Shah', 'Sam Shah'], ['Mum', 'Nia Shah'], ['+44 7700 900104', 'Nia'], ['🙂', '🙂'], ['', ''], ['Nia', ''],
    // A first name is shared by many: the next word says it is somebody else. And so does whose mum it is.
    ['Sam Lee', 'Sam Cole'], ['Muhammad Ali', 'Muhammad Khan'], ['محمد علي', 'محمد خان'], ['Dr Shah', 'Dr Patel'], ['Sam C', 'Sam Lee'], ['sam lee', 'sam cole'], ["Ben's mum", 'Ben Novak'], ['Ben’s mum', 'Ben'], ["Ben Novak's mum", 'Ben Novak'], ['Umm Ben', 'Ben'],
    ['Jean-Luc Martin', 'Jean-Marc Martin'], ['Muhammad Ali Khan', 'Muhammad Ali Hussain'], ['Dr Sarah Khan', 'Dr Sarah Jones'], ['Nguyen Van An', 'Nguyen Van Binh'], ['sam.lee', 'Sam Cole'],
    ['Ana de Souza', 'Ana Lopes'], ['Ana de Souza', 'Ana dos Santos'], ['Tom van Dijk', 'Tom Baker'], ['Omar bin Khalid', 'Omar Farooq'], ['Sara al-Sayed', 'Sara Khan'], ['S Lee', 'Sam Lee'], ['Lee', 'Sam Lee'],
    ['राम', 'रमा'], ['+44 7700 900104', '+44 7700 900105'], ['+44 7700 900104', '+44 7700 900104']]) {
    expect([a, b, alike(a!, b!), alike(b!, a!)]).toEqual([a, b, false, false])
  }
})

test('where a message shows the rest, a first name in common is enough', () => {
  for (const [a, b] of [['Leo Work', 'Leo Marsh'], ['Leo - Gym', 'Leo Marsh'], ['❤️ Leo', 'Leo Marsh'], ['Marsh, Leo', 'Leo Marsh'], ['leo', 'Léo Marsh']]) expect([a, b, akin(a!, b!), akin(b!, a!)]).toEqual([a, b, true, true])
  for (const [a, b] of [['Zed Orr', 'Leo Marsh'], ['Dad', 'Leo Marsh'], ['Marsh', 'Leo Marsh'], ['🙂', '🙂'], ['', ''], ['+44 7700 900104', '+44 7700 900104']]) expect([a, b, akin(a!, b!), akin(b!, a!)]).toEqual([a, b, false, false])
})

test('whom a message came to, or came from: the number, however it is written, or not known; in iMessage its id is enough', () => {
  for (const x of ['+447700900104', '+44 7700 900104', '447700900104']) expect(numberOf('whatsapp', x)).toBe('447700900104')
  for (const x of ['', '+', null, undefined]) expect(numberOf('whatsapp', x)).toBeUndefined()
  for (const x of ['nia@example.com', '+447700900104', '']) expect(numberOf('imessage', x)).toBe('')
})

test('which messages show anything: where the id is random, and only the two in the chat have it', () => {
  const id = (id: string, via?: string, chatId = 'c') => sharedId({ id, chatId, via })
  for (const [m, via] of [['wa:3EB0A', 'whatsapp'], ['im:G-1', 'imessage']]) expect(id(m!, via)).toBe(m!)
  expect(id('wa:3EB0A~wa:1@s.whatsapp.net', 'whatsapp', 'wa:1@s.whatsapp.net')).toBe('wa:3EB0A') // a broadcast's copy, as one of its chats keeps it
  expect(id('wa:arch:17:abc', 'whatsapp')).toBeNull() // made up here, from an archive that has no ids
  expect(sharedId({ id: 'im:G-2', chatId: 'c', via: 'imessage', ownId: true })).toBeNull() // a text message: it has another where it came to
  // Two people and a time; what a forward names; what anyone can write; each account's own count.
  for (const [m, via] of [['tm:19:a_b@unq/1766650000000', 'teams'], ['sl:T1:D1:17.1', 'slack'], ['dc:5/6', 'discord'], ['em:<1@example.com>', 'email'], ['tg:m17', 'telegram'], ['x', 'waffles'], ['x', undefined]]) expect(id(m!, via)).toBeNull()
})

test('an invite link in a message, whatever is around it, on this server only', () => {
  const at = 'https://waffles.to'
  for (const t of [`Join me: ${at}/i/${CODE}`, `<${at}/i/${CODE}|waffles.to/i/${CODE}>`, `waffles http://waffles.to/i/${CODE}?x=1.`, `(${at}/i/${CODE})`]) expect(inviteCode(t, at)).toBe(CODE)
  for (const t of ['', null, `${at}/i/`, `${at}/i/short`, `https://evil.example/i/${CODE}`, `https://waffles.to.evil.example/i/${CODE}`, `${at}/g/${CODE}`]) expect(inviteCode(t, at)).toBeNull()
  expect(groupCode(`our group: ${at}/g/${CODE}`, at)).toBe(CODE)
  expect(groupCode(`${at}/i/${CODE}`, at)).toBeNull()
})

test('a link counts where someone wrote it: not in the title of a page they shared, nor once it was deleted', () => {
  const store = openStore(mkdtempSync(join(tmpdir(), 'waffles-saying-'))), url = `https://waffles.to/i/${CODE}`
  store.putChat({ id: 'c' }, 2000)
  const put = (id: string, o: Record<string, unknown>) => store.putMessage({ id, chatId: 'c', from: 'u', ts: 1000, ...o })
  put('wrote', { text: `Join me: ${url}` })
  put('shared', { text: 'read this', attachment: { type: 'link', title: `My notes ${url}`, url: 'https://example.com' } })
  put('deleted', { text: '', deleted: true, was: url })
  expect(store.messagesSaying(`/i/${CODE}`, 0).map((m) => m.id)).toEqual(['wrote'])
  store.db.close()
})

test('a chat, or a whole app, that is switched off: its questions and people are gone from what a window catches up with', () => {
  const store = openStore(mkdtempSync(join(tmpdir(), 'waffles-forget-'))), left = () => store.events(0).map((e) => e.n)
  const [ANN, BEN, CAT] = ['wa:ann@s.whatsapp.net', 'wa:ben_1@s.whatsapp.net', 'tg:cat']
  const user = (n: number, id: string) => { store.putUser({ id, name: 'x' }); store.addEvent({ type: 'user', user: { id, name: 'x' }, n }) }
  const asked = (n: number, id: string) => store.addEvent({ type: 'requests', items: [{ id: `same:u:${id}`, chat: { id } }], n })
  for (const [i, id] of [ANN, BEN, CAT, 'u_dee'].entries()) { user(i * 10, id); asked(i * 10 + 1, id) }
  store.addEvent({ type: 'typing', words: ANN, n: 99 })
  store.forgetUser(BEN); store.forgetChat(BEN)
  expect(left()).toEqual([0, 1, 20, 21, 30, 31, 99])
  store.forgetPrefix('tg:')
  expect(left()).toEqual([0, 1, 30, 31, 99])
  store.db.close()
})

test('a seal says nothing about the message or the number, and one side\'s is not the other\'s', () => {
  const id = 'wa:3EB0C767D26A1D8E3A4F', to = '447700900104'
  expect(sealOf(CODE, 'seen', id, to)).toMatch(/^[A-Za-z0-9_-]{43}$/)
  expect(new Set([sealOf(CODE, 'seen', id, to), sealOf(CODE, 'back', id, to), sealOf('anotherCode1', 'seen', id, to), sealOf(CODE, 'seen', `${id}0`, to), sealOf(CODE, 'seen', id, '447700900105'), sealOf(CODE, 'seen', id)]).size).toBe(6)
})
