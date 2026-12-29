// What is waiting for this person's yes, and what just happened: one list for
// the bell in the window, the agent's tool and `waffles requests`.
//
//   invited   someone invited an email they sign in with
//   opened    someone opened a personal link of theirs, and this computer can't
//             tell that it is who the link was sent to
//   link      an invite someone sent them in a chat from another app
//   same      a chat here may be with a contact of theirs: they say its number
//             is theirs, or an invite went through it that connected the two
//   waiting   they took an invite, and whoever made it has still to answer
//   joined    someone is connected now
//
// The first four are a yes or a no. The words are written here, once, so the
// person, their agent and the CLI are asked the same thing. An address in them
// was checked when its owner signed in. A name is whatever they typed.
//
// "opened" is answered here without asking when whoever opened the link has the
// very message it was sent in (./invites.ts). The other half is here too: when
// this person takes an invite, here or in a browser, its maker's computer hears
// which messages brought it, sealed. Chats, numbers and names stay here.
//
// Who got in, the server says (`joined`), however it happened: here, on the
// website, on another computer, or while this one was off. This computer looks
// at each once: whose chat it is with, and a line about it.

import { createHash } from 'node:crypto'
import { INVITE_DAYS, SEEN_MAX, akin, decide, groupCode, inviteCode, numberOf, sealOf, sharedId, type Held, type SentIn, type Verdict } from './invites'
import type { ChatLinks } from './links'
import { DEFAULT_TIER, TIER_PEOPLE, TIER_RANK, type Tier } from './policy'
import { ServerError, serverApi, type SentInvite, type ServerApi, type ServerRequest } from './server-api'
import type { User } from './paths'
import type { Json, Store } from './store'

export type Kind = 'invited' | 'opened' | 'link' | 'same' | 'waiting' | 'joined'
export type Ask = {
  id: string; kind: Kind; at: number
  title: string; detail: string; note?: string // the question, what it rests on, what a yes means
  yes?: string; no?: string // the two answers, in words; none: there is nothing to answer
  user: { id: string; name: string; email?: string; avatar?: string | null }
  tier?: Tier
  chat?: { id: string; title: string; network: string }
}
type Opened = Extract<ServerRequest, { kind: 'opened' }>
// What only this computer knows, as it is kept.
type Local = Pick<Ask, 'id' | 'at' | 'user' | 'tier'> & { kind: 'link' | 'same' | 'joined'; chat?: string } & Why
// `code`: the invite it is about. Why a chat may be with a contact: they say `number` is theirs; they opened this person's
// invite, which went out in it or was `made` for it; or this person took `theirs`, which came in it; or it was `said` before, and is being put right.
// `signin`: they sign in with that number. `likely`: something says that the chat is with them, and `seen`, when that came out.
type Why = { code?: string; number?: string; signin?: true; made?: true; theirs?: true; said?: true; likely?: boolean; seen?: number }
// By chat, who has joined with a link as the one it is with.
type Took = Record<string, string>
// By contact, whether this person said that a chat isn't with them, or is: their last word, and when. `was`: it had counted as theirs.
// `code`: the invite they were asked about, for when they take a no back. `kept`: they said nothing, but it counted as theirs until
// a yes gave it to somebody else, or them another: it does again if that yes turns out wrong.
type Said = Record<string, { no: boolean; at: number; was?: true; kept?: true; code?: string }>

const DAY = 86400_000
const LINK_LASTS = 14 * DAY
const JOINED_SHOWS = 7 * DAY
const INVITE_MAX = INVITE_DAYS * DAY
const NUMBERS_MAX = 3 // of one contact, looked for in the chats here

// The node stopped while the server was being asked: its database is closed, so nothing more is written down.
class Stopped extends Error {}

export class AskError extends Error {
  constructor(public code: string, message: string) { super(message) }
}

export function requests(o: {
  store: Store
  links: ChatLinks
  me: () => string | undefined
  server: () => string
  api: () => ServerApi
  networkName: (n: string) => string
  // This person's own account on a network ("+447700900001"): what comes to them there comes to it.
  ownHandle: (network: string) => string
  contacts: () => Json[] // on Waffles, without them
  identitiesOf: (userId: string) => Json[]
  emit: (ev: Json) => void
  later: (fn: () => void, ms: number) => void
  stopped: () => boolean
  log: (...a: unknown[]) => void
}) {
  const { store, links, log } = o
  const read = <T>(key: string, none: T): T => { try { return JSON.parse(store.get(key) || '') as T } catch { return none } }
  const write = (key: string, v: unknown) => store.set(key, JSON.stringify(v))

  const ask = async <T>(work: Promise<T>): Promise<T> => {
    try { return await work } finally { if (o.stopped()) throw new Stopped() }
  }
  // The server's word, as last heard: the list is there at once, and offline.
  let server = { requests: [], sent: [], joined: [], ...read('requests', {}) } as { requests: ServerRequest[]; sent: SentInvite[]; joined: ServerRequest[] }
  let local = read<Local[]>('asks', [])
  const verdicts = new Map<string, Verdict>()
  // Said no to, or done with: never brought up again.
  const done = (id: string) => !!store.get(`ask_done:${id}`)
  const finish = (id: string) => { store.set(`ask_done:${id}`, String(Date.now())); drop(id) }
  const drop = (id: string) => { local = local.filter((x) => x.id !== id); write('asks', local) }
  const add = (x: Local) => { local = [...local.filter((y) => y.id !== x.id && !(y.kind === 'joined' && Date.now() - y.at > JOINED_SHOWS)), x]; write('asks', local) }

  // A question that names a chat has a mark in its id of what it rests on: which chat, who that counts as, which one counts
  // as theirs, what was said about it. So an answer to it as it was before isn't taken for one to what it has become.
  const mark = (...of: unknown[]) => createHash('sha256').update(JSON.stringify(of)).digest('hex').slice(0, 8)
  const counts = (userId: string, chat: string) => [links.all().get(chat), links.chatOf(userId, store.chat(chat)?.transport)]
  const idOf = (r: ServerRequest, chat?: string) => (chat ? `${r.id}.${mark(chat, ...counts(r.user.id, chat))}` : r.id)
  const sameId = (userId: string, chat: string) => `same:${mark(saidOf(chat), ...counts(userId, chat))}:${userId}:${chat}`
  const isOf = (id: string, r: ServerRequest) => id === r.id || (r.kind === 'opened' && id.startsWith(`${r.id}.`))
  const bare = (id: string) => server.requests.find((r) => isOf(id, r))?.id ?? id

  const otherIn = (chat: Json): Json | undefined => store.user((chat.members || []).find((m: string) => m !== o.me()) || '')
  const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')

  // ── Whose link was it? ────────────────────────────────────────────────
  // A one-to-one chat from another app, and who is in it. Not one with themselves.
  const privateChat = (id: string) => {
    const chat = store.chat(id), person = chat?.kind === 'dm' && chat.transport !== 'waffles' ? otherIn(chat) : undefined
    const own = chat ? digits(o.ownHandle(chat.transport)) : ''
    return chat && person && !(own && own === digits(person.handle)) ? { chat, person } : undefined
  }
  const mine = (network: string) => numberOf(network, o.ownHandle(network))
  // The chats a link was seen going out in: only ones that are here (`forget`). And the one it was made for (`invite_for`),
  // in case the message itself can't be read.
  const wentTo = (code: string) => read<string[]>(`invite_in:${code}`, [])
  const goesTo = (code: string, chatId: string) => { if (!wentTo(code).includes(chatId)) write(`invite_in:${code}`, [...wentTo(code), chatId]) }
  const used = (code: string) => read<Took>(`invite_used:${code}`, {})
  const tookOf = (code: string): Took => Object.fromEntries(Object.entries(used(code)).filter(([chat, by]) => !apart(by, chat)))
  function sentIn(code: string, madeAt: number): SentIn[] {
    const out = new Map<string, SentIn>()
    const at = (id: string): SentIn | undefined => {
      const p = out.has(id) ? undefined : privateChat(id)
      if (p) out.set(id, { chat: id, name: p.person.name || p.chat.title, network: p.chat.transport, ids: [], to: numberOf(p.chat.transport, p.person.handle), by: mine(p.chat.transport), email: String(p.person.handle || '').trim().toLowerCase() })
      return out.get(id)
    }
    for (const id of [store.get(`invite_for:${code}`), ...wentTo(code)]) if (id) at(id)
    // (A day's margin: the server's clock and this computer's, or the chat app's, need not agree.)
    for (const m of store.messagesSaying(`/i/${code}`, madeAt - DAY)) {
      const c = m.from === o.me() ? at(m.chatId) : undefined, id = c && sharedId(m as Held)
      if (c) goesTo(code, c.chat)
      // In every chat that has it, also where it was deleted since or has no words yet.
      if (id) for (const x of store.copies(id)) if (x.from === o.me()) at(x.chatId)?.ids.push(id)
    }
    return [...out.values()]
  }
  function judge(r: Opened, read = new Map<string, SentIn[]>()): Verdict {
    const code = r.invite.code, took = tookOf(code)
    if (!read.has(code)) read.set(code, sentIn(code, r.invite.madeAt)) // once, however many opened it
    const chats = read.get(code)!.map((c): SentIn => {
      const by = took[c.chat], u = r.user.id
      const it = apart(u, c.chat) ? { chat: c.chat, name: '', network: c.network, ids: c.ids } // nothing there says that it is them
        : turned(u) ? { ...c, email: undefined, unsure: true as const } : unsure(u, c.chat) ? { ...c, unsure: true as const } : c
      return by && by !== u ? { ...it, taken: true as const } : it
    })
    return decide({ code, name: r.user.name, email: r.user.email, seen: r.seen || [], sentIn: chats })
  }
  // What this person has said about whose chat one is: their last word holds, whatever shows otherwise.
  const saidOf = (chat: string) => read<Said>(`said:${chat}`, {})
  const apart = (userId: string, chat: string) => !!saidOf(chat)[userId]?.no
  const yeses = (chat: string) => Object.entries(saidOf(chat)).filter(([, x]) => !x.no).map(([user, x]) => ({ user, chat, at: x.at })).sort((a, b) => b.at - a.at)
  // A chat counts as one contact's, and one chat in each app as theirs. Is it somebody else's, by the last yes there if it is
  // nobody's now? Or are they in another one? What a message or a number shows changes nothing about that: only this person does.
  const others = (userId: string, chat: string) => (links.all().get(chat) ?? yeses(chat)[0]?.user ?? userId) !== userId
  const held = (userId: string, chat: string) => others(userId, chat) || (counts(userId, chat)[1] ?? chat) !== chat
  // An account this person has turned away ("Not them"), and hasn't said yes about since: not that it's who a link was for,
  // nor that a chat is with them. Having taken an invite of theirs says neither.
  const turned = (userId: string) => !!store.get(`turned_away:${userId}`)
  // Having its messages isn't enough then. Nor where it counted as somebody's and wasn't: they have them all the same, and others may too.
  const unsure = (userId: string, chat: string) => turned(userId) || held(userId, chat) || (links.all().get(chat) !== userId && Object.values(saidOf(chat)).some((x) => x.no && x.was))
  // The list is shown from what the server said last, before it answers again.
  const verdictOf = (r: Opened): Verdict => verdicts.get(r.id) ?? verdicts.set(r.id, judge(r)).get(r.id)!

  // The chat is theirs: their agent and this person's go by that. `word`: this person says so.
  function link(userId: string, chatId?: string, word = false) {
    const chat = chatId ? store.chat(chatId) : undefined, before = chat && links.chatOf(userId, chat.transport)
    if (!chat || chat.kind !== 'dm' || (!word && (before === chat.id || held(userId, chat.id)))) return
    links.set(userId, chat)
    verdicts.clear()
    // What is asked about that chat, or about them in this app, isn't the same question any more, if it still is one.
    const asked = local.filter((y) => y.kind === 'same' && (y.chat === chat.id || (y.user.id === userId && store.chat(y.chat!)?.transport === chat.transport)))
    for (const x of asked) { drop(x.id); wonder(x.user, x.chat!, x) }
    if (before && before !== chat.id) o.emit({ type: 'linked', chatId: before, user: null })
    o.emit({ type: 'linked', chatId: chat.id, user: userId })
  }
  // Is the one in this chat that contact? This person is asked, once. Where it counts as somebody's already, or another chat as
  // theirs, only if something says that it is this one (`likely`): its messages, its number, their name. And if they have said
  // who that is, or which chat is theirs, only if it came out after that (`seen`).
  function wonder(u: Local['user'], chat: string, why: Why) {
    const said = saidOf(chat), [by, theirs] = counts(u.id, chat), holds = (x?: Said[string]) => !!x && !x.no && !x.kept && x.at >= (why.seen ?? 0)
    if (theirs === chat || said[u.id] || holds(said[by ?? '']) || holds(saidOf(theirs ?? '')[u.id])) return
    if (!why.likely && (by || theirs)) return
    if (local.some((x) => x.kind === 'same' && x.chat === chat && x.user.id === u.id)) return
    add({ ...why, id: sameId(u.id, chat), kind: 'same', at: Date.now(), user: { id: u.id, name: u.name, email: u.email }, chat })
  }
  // They got in as the one in this chat: about whoever else opened that invite, this person is asked with that in mind.
  function gotIn(code: string, userId: string, chat: string) {
    write(`invite_used:${code}`, { ...used(code), [chat]: userId } satisfies Took)
    verdicts.clear()
  }
  // This person's word on whose chat it is. It is with one person, so a yes goes before one about somebody else, which holds
  // again once this one was wrong. Whoever that leaves without a chat stays a contact.
  function word(userId: string, chat: string, yes: boolean, code?: string) {
    const said = saidOf(chat), [by, theirs] = counts(userId, chat), was = !yes && (by === userId || said[userId]?.was || said[userId]?.no === false)
    const at = Math.max(Date.now(), 2 + Math.max(0, ...spoken().flatMap((c) => Object.values(saidOf(c)).map((x) => x.at)))) // the last word is the latest, whatever the clock says
    const kept = { no: false, at: at - 1, kept: true } as const
    if (yes) store.del(`turned_away:${userId}`)
    if (yes && by && by !== userId) said[by] ??= kept
    said[userId] = { no: !yes, at, ...(was ? { was: true } : {}), ...(code ? { code } : {}) }
    write(`said:${chat}`, said)
    if (yes && theirs && theirs !== chat) write(`said:${theirs}`, { [userId]: kept, ...saidOf(theirs) } satisfies Said)
    if (yes && code) gotIn(code, userId, chat)
    if (yes) link(userId, chat, true)
    else if (by === userId) { links.drop(chat); o.emit({ type: 'linked', chatId: chat, user: null }) }
    verdicts.clear()
    if (yes) lookOver(by, theirs); else lookOver(userId, chat)
  }
  const spoken = () => store.keys('said:').map(({ key }) => key.slice('said:'.length))
  // Every yes that nothing is in the way of any more, the last one first: it moves whoever an older one had put elsewhere.
  function hold() {
    const all = spoken().flatMap(yeses).sort((a, b) => b.at - a.at)
    for (const x of all) {
      const now = counts(x.user, x.chat)[1]
      link(x.user, x.chat, !others(x.user, x.chat) && all.some((y) => y.user === x.user && y.chat === now && y.at < x.at))
    }
  }
  // `user` is in no chat now, or `chat` with nobody. What was said before may hold once more, and so may what messages and
  // numbers show, of anyone who has joined: whoever else came by an invite that went through that chat may be in there.
  function lookOver(user?: string, chat?: string) {
    hold()
    for (const r of server.joined) whoseChat(r, r.user.id !== user && !(chat && r.kind === 'opened' && wentTo(r.invite.code).includes(chat)))
    looked = ''
    lookAlikes()
  }
  // They are in. A chat is theirs once they showed its message, or sign in with its address. If it counts as somebody else's,
  // that is a question of its own, and so is whether the likely one is theirs, or the one that is merely the only one
  // (`orOnly`): not when that comes out later, nor after a yes to a question that named another. Of two that show the same
  // in one app, one is enough.
  function settled(r: Opened, v: Verdict, orOnly: boolean) {
    const code = r.invite.code, likely = v.chats ?? [v.chat, v.shown && v.taken].filter((c) => !!c) as string[]
    for (const c of v.chats ?? []) { gotIn(code, r.user.id, c); link(r.user.id, c) }
    for (const c of likely.length ? likely : orOnly && v.only ? [v.only] : []) if (!likely.includes(counts(r.user.id, c)[1] ?? '')) wonder(r.user, c, { code, ...(wentTo(code).includes(c) ? {} : { made: true }), likely: likely.length > 0, seen: seenAt(r) })
  }

  // The other side: the messages here that brought them an invite.
  const brought = (code: string) => store.messagesSaying(`/i/${code}`, Date.now() - INVITE_MAX).flatMap((m) => {
    const p = m.from !== o.me() ? privateChat(m.chatId) : undefined, id = p ? sharedId(m as Held) : null
    return p && id ? [{ id, chat: p.chat.id as string, name: p.person.name || p.chat.title, to: mine(m.via), by: numberOf(m.via, p.person.handle) }] : []
  })
  const seals = (code: string) => brought(code).filter((m) => m.to !== undefined).slice(0, SEEN_MAX).map((m) => sealOf(code, 'seen', m.id, m.to))
  // They took an invite, here or in a browser, and are waiting: its maker's computer hears of messages it hasn't yet.
  async function show(code: string) {
    const all = seals(code), told = read<string[]>(`invite_shown:${code}`, [])
    if (all.every((x) => told.includes(x))) return
    await ask(o.api().acceptInvite(code, all))
    write(`invite_shown:${code}`, all)
  }

  // Someone got in, by the server's word: looked at once by each computer. What was answered here is marked beforehand.
  const seenIn = (id: string) => `joined:${id}`
  const seenAt = (r: ServerRequest) => +(store.get(seenIn(r.id)) ?? 0)
  function joined(r: ServerRequest) {
    if (store.get(seenIn(r.id))) return
    store.set(seenIn(r.id), String(Date.now()))
    whoseChat(r)
    if (r.known) return // they were contacts already
    const chat = r.kind === 'opened' ? Object.entries(tookOf(r.invite.code)).find(([, by]) => by === r.user.id)?.[0] : store.get(`invited_in:${r.user.id}`)
    add({ id: `joined:${r.user.id}`, kind: 'joined', at: r.at, user: { id: r.user.id, name: r.user.name || r.user.email || 'Someone', email: r.user.email, avatar: r.user.avatar }, tier: r.tier, ...(chat ? { chat } : {}) })
  }
  // The chat with them, from the messages here: again when one of those comes in only after they did (saw), `late`.
  function whoseChat(r: ServerRequest, late = false) {
    // Their app says that a message here is one they sent, from that chat's number. Whoever was sent the same WhatsApp
    // broadcast could say so too: where the names have nothing in common, this person is asked.
    if (r.kind === 'waiting') for (const m of brought(r.code)) if (m.by !== undefined && !apart(r.user.id, m.chat) && r.back?.includes(sealOf(r.code, 'back', m.id, m.by))) {
      if (!unsure(r.user.id, m.chat) && (!m.by || akin(m.name, r.user.name))) link(r.user.id, m.chat); else wonder(r.user, m.chat, { theirs: true, likely: true, seen: seenAt(r) })
    }
    if (r.kind !== 'opened') return
    // A yes on the website was to "is this who you sent it to?", with no chat named. Getting in by their address was to nothing.
    settled(r, judge(r), !late && !r.invite.email)
  }

  // ── Keeping up ────────────────────────────────────────────────────────
  let running: Promise<void> | null = null
  let again = false
  // Ask the server who is waiting, and answer for this person where the chats here settle it.
  function refresh(): Promise<void> {
    if (running) { again = true; return running }
    running = (async () => {
      do { again = false; await once() } while (again)
    })().catch((e) => { if (!(e instanceof Stopped)) log('requests:', (e as Error).message) }).finally(() => { running = null })
    return running
  }
  const letIn = new Set<string>() // by this computer, each once
  let answers = 0 // given here
  async function once() {
    const before = answers
    let got: Awaited<ReturnType<ServerApi['requests']>>
    try { got = await ask(o.api().requests()) } catch (e) {
      if (e instanceof Stopped) throw e
      if ((e as ServerError).status === 404) got = { requests: [], sent: [] } // a server from before this
      else return log('requests:', (e as Error).message)
    }
    const { requests = [], sent = [], joined: ins = [] } = got
    ins.forEach(joined)
    const read = new Map<string, SentIn[]>(), given = new Set<string>()
    for (const r of requests.filter((x) => x.kind === 'opened').sort((a, b) => a.at - b.at)) { // whoever came first goes first
      const v = judge(r, read)
      verdicts.set(r.id, v)
      if (v.answer !== 'yes' || letIn.has(r.id) || v.chats!.some((c) => given.has(c))) continue
      try {
        await ask(o.api().answer(r.id, true, v.back))
        letIn.add(r.id)
        for (const c of v.chats!) given.add(c)
        log('requests: an invite reached who it was sent to')
      } catch (e) { if (e instanceof Stopped) throw e; log('requests:', (e as Error).message) }
    }
    if (given.size) { again = true; return } // the server has them as joined now, and a chat that is theirs is nobody else's
    for (const r of requests) if (r.kind === 'waiting') await show(r.code).catch((e) => { if (e instanceof Stopped) throw e; log('requests:', (e as Error).message) })
    if (answers !== before) { again = true; return } // it said this before that answer: what was asked would be there again
    server = { requests, sent, joined: ins }
    write('requests', server)
    lookAlikes()
    changed()
  }

  // Their invites that still work. `chat`: where a link went out. `for`: who that is, or whose chat it was made in, as
  // this computer knows them; the server isn't told.
  const sent = (): (SentInvite & { chat?: string; for?: string })[] => server.sent.map((i) => {
    const chat = i.kind === 'person' ? wentTo(i.code).at(-1) : undefined, who = chatOf(chat ?? store.get(`invite_for:${i.code}`))?.title
    return { ...i, ...(chat ? { chat } : {}), ...(who ? { for: who } : {}) }
  })

  let shown = '', known = new Set<string>()
  function changed() {
    const items = list()
    const now = JSON.stringify([items, sent()])
    if (now === shown) return
    // `fresh`: what wasn't there a moment ago, for whoever tells the person.
    const fresh = shown ? items.filter((x) => !known.has(bare(x.id)) && x.kind !== 'waiting').map((x) => x.id) : []
    shown = now
    known = new Set(items.map((x) => bare(x.id)))
    o.emit({ type: 'requests', items, sent: sent(), ...(fresh.length ? { fresh } : {}) })
  }

  // ── From the chats here ───────────────────────────────────────────────
  // Messages on their way in from another app: a link of theirs going out (so a
  // question can be settled), or someone's invite arriving.
  function saw(messages: { fromMe?: boolean; text?: string; ts: number; chat: { id: string; kind: string } }[]) {
    for (const m of messages) {
      if (!m.text || !m.text.includes('/i/')) continue
      const code = inviteCode(m.text, o.server())
      if (!code || m.chat.kind !== 'dm') continue
      if (m.fromMe) {
        if (Date.now() - m.ts > INVITE_MAX) continue
        if (store.chat(m.chat.id)) goesTo(code, m.chat.id) // (one that WhatsApp has moved to another id is here under its old one)
        o.later(() => lookAgain(code, m.ts), 200)
      }
      else if (server.joined.some((r) => r.kind === 'waiting' && r.code === code)) o.later(() => { for (const r of server.joined) if (r.kind === 'waiting' && r.code === code) whoseChat(r); changed() }, 200)
      // One they opened in a browser before this computer had the message.
      else if (server.requests.some((r) => r.kind === 'waiting' && r.code === code)) o.later(() => void refresh(), 200)
      else if (Date.now() - m.ts < LINK_LASTS) arrived(code, m.chat.id, m.ts)
    }
  }
  // More is known of where a link went, sent at `ts`: whose chat is whose, for who got in by it and who waits to.
  function lookAgain(code: string, ts: number) {
    for (const r of server.joined) if (r.kind === 'opened' && r.invite.code === code && ts < r.at) whoseChat(r, true)
    if (server.requests.some((r) => r.kind === 'opened' && r.invite.code === code)) void refresh(); else changed()
  }
  const asking = new Set<string>()
  function arrived(code: string, chat: string, ts: number, tries = 0) {
    const id = `link:${code}`
    if (done(id) || asking.has(id) || local.some((x) => x.code === code)) return
    asking.add(id)
    // Asked as anyone with the link could, without saying who is asking.
    ask(serverApi(o.server()).inviteInfo(code)).then((i) => {
      if (!store.chat(chat)) return // switched off meanwhile
      if (i.inviter.id === o.me() || o.contacts().some((u) => u.id === i.inviter.id)) return finish(id)
      store.set(`invited_in:${i.inviter.id}`, chat) // where to find it: anyone may have passed it on, so not yet whose chat it is
      add({ id, kind: 'link', at: ts, user: i.inviter, tier: i.tier, code, chat })
      changed()
    }, (e) => {
      if (e instanceof Stopped) return
      if (((e as Json).data?.error) === 'invite_expired') return finish(id)
      if (tries < 5) o.later(() => arrived(code, chat, ts, tries + 1), 30_000 * 2 ** tries)
    }).catch((e) => log('requests:', (e as Error).message)).finally(() => { asking.delete(id) })
  }

  // A contact whose number is one of the WhatsApp chats here: linked if they sign in with it (or once sent a code from
  // it to this person). If only their own app says so, or it counts as somebody else's, this person is asked, once.
  let looked = ''
  let chatsSeen = 0, soon = false
  function lookAlikes() {
    const open = o.contacts().filter((u) => !links.chatOf(u.id, 'whatsapp'))
      .flatMap((u) => o.identitiesOf(u.id).filter((i) => i.channel === 'whatsapp' || i.channel === 'phone').slice(0, NUMBERS_MAX).map((i) => ({ u, i, number: digits(i.handle) })))
    const now = `${chatsSeen}|${open.map((x) => `${x.u.id}${x.number}${x.i.assurance}`).join()}`
    if (now === looked) return
    looked = now
    for (const { u, i, number } of open) {
      if (!number || links.chatOf(u.id, 'whatsapp')) continue
      const chat = [`wa:${number}@s.whatsapp.net`, ...store.usersWithHandle('wa:', `+${number}`).map((p) => p.id)].map((id) => store.chat(id)).find((c) => c?.kind === 'dm')
      const sure = i.assurance === 'signin' || (i.assurance === 'inviter_attested' && i.verifiedBy === o.me())
      if (!chat || apart(u.id, chat.id)) continue
      if (sure) link(u.id, chat.id)
      wonder(u as User, chat.id, { number, ...(i.assurance === 'signin' ? { signin: true } : {}), likely: sure })
    }
  }

  // A contact has no invite to offer any more, whichever way they became one.
  function contactsChanged() {
    const have = new Set(o.contacts().map((u) => u.id))
    for (const x of local.filter((y) => y.kind === 'link' && have.has(y.user.id))) drop(x.id)
    lookAlikes()
    changed()
  }

  // ── In words ──────────────────────────────────────────────────────────
  const chatOf = (id?: string): Ask['chat'] => { const c = id ? store.chat(id) : undefined; return c ? { id: c.id, title: (c.kind === 'dm' && otherIn(c)?.name) || c.title, network: c.transport } : undefined }
  // Before a yes to someone else's invite: what it means. (To their own, they chose it.)
  const as = (t?: Tier) => (t ? `As ${TIER_PEOPLE[t].name}. ${TIER_PEOPLE[t].shares}` : undefined)
  const date = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const on = (c: Ask['chat']) => `on ${o.networkName(c!.network)}`

  // A name, so that nothing typed into it reads as part of the sentence around it: no quotes, and nothing that turns the
  // direction of the text.
  const nameOf = (u: { name: string }) => u.name.replace(/["“”„‟«»\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Someone'
  // What a yes about whose chat one is takes from somebody.
  function changes(userId: string, chat: NonNullable<Ask['chat']>) {
    const [by, own] = counts(userId, chat.id), other = by && by !== userId ? store.user(by) : undefined, theirs = own && own !== chat.id ? chatOf(own)?.title ?? '' : undefined
    const now = `${other ? `The chat counts as ${nameOf(other as User)}'s now${other.email ? ` (${other.email})` : ''}. ` : ''}${theirs === undefined ? '' : `${theirs ? `Your chat with ${theirs}` : 'A chat you have switched off'} counts as theirs now. `}`
    return now && `${now}A yes changes that.`
  }

  function say(r: ServerRequest): Ask {
    const base = { id: r.id, kind: r.kind, at: r.at, user: r.user, tier: r.tier } as const
    const name = nameOf(r.user), address = r.user.email || ''
    // The chat their invite came in, if it came in one.
    if (r.kind === 'waiting') {
      const from = chatOf(store.get(`invited_in:${r.user.id}`))
      return { ...base, ...(from ? { chat: from } : {}), title: `Waiting for ${name}`, detail: 'They have to confirm that their invite was for you. Then you\'re connected.' }
    }
    if (r.kind === 'invited') return { ...base, title: `${name} wants to connect`, detail: address, note: as(r.tier), yes: 'Accept', no: 'Decline' }
    const v = verdictOf(r), inv = r.invite
    const chat = chatOf(v.chat ?? v.chats?.[0]), taken = chatOf(v.taken), went = chatOf(v.only ?? v.passed)
    const about = { ...base, id: idOf(r, chat?.id), ...(chat ? { chat } : {}) }
    // To them at this address, checked when they signed in. What they are called is their own word.
    const who = address ? `${address}, who goes by “${name}”,` : `Someone who goes by “${name}”`
    const it = (c: NonNullable<Ask['chat']>) => `the invite you ${wentTo(inv.code).includes(c.id) ? 'sent to' : 'made for'} ${c.title} ${on(c)}`
    const which = chat || went ? it((chat || went)!) : inv.email ? `the invite you sent to ${inv.email}` : `the invite link you made on ${date(inv.madeAt)}${inv.label ? ` for ${inv.label}` : ''}`
    const note = `You'd have each other as ${TIER_PEOPLE[r.tier].name}.`
    if (r.known) return {
      ...about, id: r.id, note: `A yes makes you ${TIER_PEOPLE[r.tier].name} to each other.`, yes: 'Yes, it was for them', no: 'No',
      title: `Was that invite for ${name}?`, detail: `${address ? `${address} is` : 'They\'re'} a contact of yours already, and opened ${which}.`,
    }
    if (taken) {
      const by = store.user(tookOf(inv.code)[taken.id] ?? ''), before = by?.email || (by ? `“${nameOf(by as User)}”` : 'Someone')
      return { ...base, note, yes: 'Yes, connect', no: 'No', title: `Did you invite “${name}” too?`, detail: `${before} has already joined with ${it(taken)}. Now ${who} opened it.` }
    }
    return {
      ...about, note: [note, v.chat && chat ? changes(r.user.id, chat) : ''].filter(Boolean).join(' '), yes: 'Yes, connect', no: 'Not them',
      title: chat ? `Is this ${chat.title}?` : inv.email ? 'Is this who you invited?' : `Did you invite “${name}”?`,
      detail: `${who} opened ${which}.${v.passed ? ' It seems to have reached them another way.' : ''}${chat || inv.email ? '' : ' Say yes only if that\'s who you sent it to.'}`,
    }
  }
  function sayLocal(x: Local): Ask {
    const chat = chatOf(x.chat), name = nameOf(x.user)
    const base = { id: x.id, kind: x.kind, at: x.at, user: x.user, ...(x.tier ? { tier: x.tier } : {}), ...(chat ? { chat } : {}) }
    switch (x.kind) {
      case 'link': return { ...base, title: `${name} invited you`, detail: chat ? `The invite is in your chat with ${chat.title} ${on(chat)}.` : 'Through an invite link.', note: as(x.tier), yes: 'Accept', no: 'Ignore' }
      case 'same': return { ...base, title: `Is ${chat?.title || 'this chat'} ${on(chat || { id: '', title: '', network: 'whatsapp' })} the same person as ${name}?`, detail: `${x.user.email || name} is a contact of yours${x.number ? (x.signin ? `, and signs in with +${x.number}, the number in this chat.` : `, and says +${x.number} is theirs. That's the number in this chat.`) : x.theirs ? ', and their invite came in this chat.' : x.said ? (links.all().get(x.chat!) === x.user.id ? ', and this chat counts as theirs.' : apart(x.user.id, x.chat!) ? ', and you said this chat isn\'t with them.' : ', and this chat counted as theirs before.') : `, and opened the invite you ${x.made ? 'made for' : 'sent in'} this chat.`}`, note: (chat && changes(x.user.id, chat)) || 'If it is, your agents can help with what you two write there.', yes: 'Yes, same person', no: 'No' }
      default: return { ...base, title: `You and ${name} are connected`, detail: chat ? `Through the invite in your chat ${links.chatOf(x.user.id, chat.network) === chat.id ? '' : `with ${chat.title} `}${on(chat)}.` : 'Through an invite.', ...(x.tier ? { note: `You have them as ${TIER_PEOPLE[x.tier].name}. Change it any time: tap their name in your chat.` } : {}) }
    }
  }
  const order: Record<Kind, number> = { opened: 0, invited: 0, link: 0, same: 1, joined: 2, waiting: 3 }
  function list(): Ask[] {
    const now = Date.now()
    const has = new Set(server.requests.filter((r) => r.kind !== 'opened').map((r) => r.user.id)) // asked another way too, or taken already: once is enough
    return [
      ...server.requests.map(say),
      ...local.filter((x) => (x.kind === 'joined' ? now - x.at < JOINED_SHOWS : x.kind !== 'link' || (now - x.at < LINK_LASTS && !has.has(x.user.id))) && (x.kind !== 'same' || !!store.chat(x.chat || ''))).map(sayLocal),
    ].sort((a, b) => order[a.kind] - order[b.kind] || b.at - a.at)
  }

  // ── Answering ─────────────────────────────────────────────────────────
  // `id`: from the list, or an invite link (or its code), or a group's link, that someone gave them. Or a chat, to find the
  // question about it. Looked up here only, for what an answer still needs and for the answer: the list leaves out what
  // is in it another way already.
  type Given = { kind: 'code' | 'group'; code: string }
  // Who is this chat with? What waits, and then, to put it right: who it counts as, and whoever this person has spoken of,
  // or who had it before, the last one first.
  function asksOn(chat: string): (Local | ServerRequest)[] {
    if (!store.chat(chat)) return []
    const said = saidOf(chat), ids = [links.all().get(chat) ?? '', ...Object.keys(said).sort((a, b) => said[b]!.at - said[a]!.at)]
    return [...server.requests.filter((r) => r.kind === 'opened' && say(r).chat?.id === chat), ...local.filter((y) => y.kind === 'same' && y.chat === chat), ...[...new Set(ids)].flatMap((id) => {
      const u = store.user(id), code = said[id]?.code
      return u ? [{ id: sameId(id, chat), kind: 'same' as const, at: Date.now(), user: { id, name: u.name, email: u.email }, chat, said: true as const, ...(code ? { code } : {}) }] : []
    })]
  }
  // A chat's id finds the first of those. A question's own id is for one contact, and finds it as it is now: with another
  // id, if anything it said has changed.
  function found(id: string): Local | ServerRequest | Given {
    const code = inviteCode(id, o.server()) ?? (/^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : null), group = groupCode(id, o.server())
    const own = /^same:[^:]+:([^:]+):(.+)$/.exec(id)
    const x = local.find((y) => y.id === id) ?? server.requests.find((y) => isOf(id, y))
      ?? (code ? server.requests.find((y) => y.id === code || (y.kind === 'waiting' && y.code === code)) ?? local.find((y) => y.kind === 'link' && y.code === code) ?? { kind: 'code' as const, code } : null)
      ?? (group ? { kind: 'group' as const, code: group } : null) ?? (own ? asksOn(own[2]!).find((y) => y.kind === 'same' && y.user.id === own[1]) : asksOn(id)[0])
    if (!x) throw new AskError('no_request', "That isn't waiting any more.")
    return x
  }

  // One of them, as the person reads it. Of a group's link nothing is known but that it is one.
  async function question(id: string): Promise<Ask> {
    const x = found(id)
    switch (x.kind) {
      case 'group': throw new AskError('no_request', 'That\'s a link to join a group: a yes connects them with everyone in it, as Group.')
      case 'code': { const i = await ask(o.api().inviteInfo(x.code)); return sayLocal({ id, kind: 'link', at: 0, user: i.inviter, tier: i.tier }) }
      default: return inWords(x)
    }
  }
  const inWords = (x: Local | ServerRequest): Ask => {
    switch (x.kind) {
      case 'link': case 'same': case 'joined': return sayLocal(x)
      default: return say(x)
    }
  }

  // What an answer from an agent still needs, or null: the person's word for it, and to have anyone closer than usual, the person.
  async function agentNeeds(id: string, yes: boolean, confirmed: boolean): Promise<{ code: 'needs_confirm' | 'needs_person'; what: string } | null> {
    const { kind } = found(id)
    if (kind === 'group' || (kind === 'code' && !yes)) return confirmed ? null : { code: 'needs_confirm', what: yes ? 'Joining a group connects the user with everyone in it, as Group.' : 'Ignoring it means it isn\'t brought up again.' }
    const a = await question(id), other = (a.kind === 'same' || a.kind === 'opened') && a.id !== id // found by its chat, or not what it was: they may not have been asked this one
    if (!a.yes) return null // news, or somebody else's to answer
    if (yes && a.kind !== 'same' && !(a.tier && TIER_RANK[a.tier] <= TIER_RANK[DEFAULT_TIER])) return { code: 'needs_person', what: `${a.kind === 'opened' ? 'Letting someone in' : 'Accepting an invite'}${a.tier ? ` as "${TIER_PEOPLE[a.tier].name}"` : ''}` }
    if (confirmed && !other) return null
    // The question as the person would read it, in quotes: the names in it are other people's words.
    const about = [a.kind === 'invited' && a.detail ? `${a.title} (${a.detail})` : a.title, a.kind === 'invited' ? '' : a.detail, yes ? a.note : a.kind === 'invited' ? 'A no lasts: they can\'t ask again' : '']
      .filter(Boolean).map((t) => (/[.?!]$/.test(t!) ? t : `${t}.`)).join(' ').replace(/"/g, "'")
    return { code: 'needs_confirm', what: `What it is about, with names as those people wrote them: "${about}"${asksOn(id).length > 1 ? ' There is more than one question about this chat: without `yes`, you get them all.' : ''}${other ? ` Its own id, to answer it with: ${a.id}` : ''}` }
  }

  // A yes given here is no news here. Marked before it goes out, since the server's word can come before its answer.
  async function quietly<T>(id: string, work: () => Promise<T>, done: (r: T) => boolean = () => true): Promise<T> {
    store.set(seenIn(id), String(Date.now()))
    let ok = false
    try { const r = await work(); ok = done(r); return r } finally { if (!ok && !o.stopped()) store.del(seenIn(id)) }
  }

  async function take(code: string) {
    const seen = seals(code)
    const r = await quietly(`waiting.${code}`, () => ask(o.api().acceptInvite(code, seen)), (x) => x.status !== 'waiting' && !x.asked).catch((e) => {
      // It has stopped working, or was for someone else: not offered again.
      if (e instanceof ServerError && (e.status === 404 || e.status === 403)) { finish(`link:${code}`); changed() }
      throw e
    })
    write(`invite_shown:${code}`, seen)
    finish(`link:${code}`)
    const name = nameOf(r.user)
    if (r.status === 'waiting') {
      await refresh() // the server's list has them as waiting now
      return { status: 'waiting', user: r.user, message: `${name} has been asked whether the invite was for you. You're connected as soon as they say yes, and there's nothing more to do.` }
    }
    changed()
    const now = `as ${TIER_PEOPLE[r.tier].name}`
    return { status: 'connected', user: r.user, message: r.asked ? `You and ${name} are connected already, ${now}. They've been asked whether the invite was for you: a yes makes it ${TIER_PEOPLE[r.asked].name}.` : `Connected with ${name}, ${now}.` }
  }

  async function answer(id: string, yes: boolean): Promise<Json> {
    const x = found(id)
    if (store.chat(id)) throw new AskError('no_request', 'That\'s a chat. Ask what the question about it is first, and answer that.')
    switch (x.kind) {
      case 'group': {
        if (!yes) return { status: 'ignored' }
        const g = await ask(o.api().joinGroup(x.code))
        return { status: 'connected', chat: g.chat, message: `Joined ${g.title}, with ${g.members.length - 1} other${g.members.length === 2 ? '' : 's'}. They're contacts now, as Group.` }
      }
      case 'code':
        if (yes) return take(x.code)
        finish(`link:${x.code}`)
        changed()
        return { status: 'ignored' }
      case 'link':
        if (yes) return take(x.code!)
        finish(x.id)
        changed()
        return { status: 'ignored' }
      case 'same': {
        if (x.id !== id) throw new AskError('no_request', 'That has changed since you were asked.')
        const before = links.all().get(x.chat!)
        drop(x.id)
        word(x.user.id, x.chat!, yes, x.code)
        changed()
        if (yes) return { status: 'linked' }
        const by = links.all().get(x.chat!), now = by && by !== before ? store.user(by) : undefined // whoever signs in with its number, say
        return {
          status: 'kept_apart', id: sameId(x.user.id, x.chat!), chat: x.chat, user: x.user, ...(saidOf(x.chat!)[x.user.id]!.was ? { was: true } : {}),
          ...(now ? { now: { id: now.id, name: nameOf(now as User) }, message: `The chat counts as ${nameOf(now as User)}'s now.` } : {}), next: 'If that was a mistake: yes: true, with this id.',
        }
      }
      case 'joined':
        drop(x.id)
        changed()
        return { status: 'seen' }
      case 'waiting': throw new AskError('nothing_to_answer', `${nameOf(x.user)} has to answer this one.`)
    }
    const v = x.kind === 'opened' ? verdictOf(x) : undefined, named = x.kind === 'opened' && !x.known && !!v?.chat && id === idOf(x, v.chat)
    const tell = () => ask(o.api().answer(x.id, yes, v?.back))
    const got = await (yes ? quietly(x.kind === 'invited' ? `waiting.${x.id}` : x.id, tell) : tell()).catch(async (e) => {
      if ((e as ServerError).status === 404) await refresh()
      throw e
    })
    // As the server will say it: one who is let in counts at once, also for what is answered next.
    answers++
    server = { ...server, requests: server.requests.filter((y) => y.id !== x.id), joined: yes && x.kind === 'opened' ? [...server.joined, { ...x, at: Date.now() }] : server.joined }
    write('requests', server)
    if (x.kind === 'opened' && !yes && !x.known) store.set(`turned_away:${x.user.id}`, String(Date.now()))
    if (x.kind === 'opened' && yes) {
      store.del(`turned_away:${x.user.id}`)
      if (named) word(x.user.id, v!.chat!, true, x.invite.code); else settled(x, v!, id === x.id)
    }
    changed()
    const name = nameOf(x.user)
    return { status: got.status, user: got.user, message: yes ? `Connected with ${name}, as ${TIER_PEOPLE[x.tier].name}.` : x.kind === 'invited' ? `Declined. ${name} isn't told, and won't be able to ask again.` : `${name} was not let in.` }
  }

  return {
    list, sent, refresh, saw, answer, agentNeeds,
    // To answer now, and the latest of them: the apps' menus count these, and say the latest once.
    count: () => list().filter((x) => x.yes).length,
    latest: () => { const x = list().filter((y) => y.yes).sort((a, b) => b.at - a.at)[0]; return x && { id: bare(x.id), title: x.title, detail: x.detail } },
    // An invite made for the person in this chat: theirs even if the message itself can't be read here.
    madeFor: (code: string, chatId: string) => store.set(`invite_for:${code}`, chatId),
    contactsChanged, question,
    // The rest of what can be asked about a chat, by its id.
    others: (chatId: string) => asksOn(chatId).slice(1).map(inWords),
    // Chats that were switched off, or whose app was: they are removed, and so is which links went out there or came in.
    // (Whose chat one is stays with the contact: ./links.ts.)
    forget: (chats: string[]) => {
      const gone = new Set(chats)
      for (const { key, value } of [...store.keys('invite_for:'), ...store.keys('invited_in:')]) if (gone.has(value)) store.del(key)
      for (const { key } of store.keys('invite_in:')) write(key, read<string[]>(key, []).filter((c) => !gone.has(c)))
      // Whose chat one is waits until it is back (list).
      local = local.flatMap((x) => (!x.chat || !gone.has(x.chat) || x.kind === 'same' ? [x] : x.kind === 'joined' ? [{ ...x, chat: undefined }] : []))
      write('asks', local)
      verdicts.clear()
      changed()
    },
    // A big import makes thousands at once: one look when they are in.
    newChats: () => {
      chatsSeen++
      if (soon) return
      soon = true
      o.later(() => { soon = false; hold(); lookAlikes(); changed() }, 1500)
    },
  }
}
export type Requests = ReturnType<typeof requests>
