// Whose invite is it? A personal link works only for the person who owns the
// private chat it was sent in.
//
// What shows it is the message itself. The chat app gave the message the link
// went out in an id, and only the two people in that chat have it: a forwarded
// copy is another message, with another id. A WhatsApp broadcast is one message
// to many people, so on WhatsApp the number it came to counts too. The computer
// of whoever opened the link says which messages brought it there, and the
// inviter's compares them with the ones it sent. All of that crosses the server
// sealed with the invite's code: it learns neither message nor chat.
//
//   yes  they have the very message it was sent in, and it came to them:
//        connected, nobody is asked
//   ask  it came to them in another message, or that can't be told (no Waffles
//        app yet, or the link went out in an app where ids show nothing): the
//        person says whether this is who they sent it to
//
// The question names a chat only when something says it is theirs: its message,
// or its name. That no other chat is left doesn't: the link may have gone out in
// ones this computer can't see.
//
// A chat vouches for one account. Whoever has a message can show it to others,
// so about the next one the person is asked. And about anyone else, once the
// chat counts as somebody's, or did and turned out not to be with them; and
// about whoever they have turned away before. Never a no by itself. "Everyone
// it was sent to has joined" can only mean that the message to someone else
// hasn't reached this computer yet.
//
// Pure functions only; ./requests.ts feeds them.

import { createHash } from 'node:crypto'
import { SENDER_IDS } from './bridges/types'

// An invite link in a message, on this server. (Slack writes <https://…/i/x|…>, so nothing after the code is needed.)
export const inviteCode = (text: unknown, server: string): string | null => {
  const at = String(text ?? '').indexOf(`${server.replace(/\/+$/, '').replace(/^https?:/, '')}/i/`)
  return at < 0 ? null : String(text).slice(at).match(/\/i\/([A-Za-z0-9_-]{8,64})/)?.[1] ?? null
}

// The same for a Waffles group's link: whoever opens it joins the group.
export const groupCode = (text: unknown, server: string): string | null => {
  const at = String(text ?? '').indexOf(`${server.replace(/\/+$/, '').replace(/^https?:/, '')}/g/`)
  return at < 0 ? null : String(text).slice(at).match(/\/g\/([A-Za-z0-9_-]{8,64})/)?.[1] ?? null
}

// A message's id where having it shows that you were sent it, or null. In WhatsApp and iMessage it is random, and a
// forwarded copy gets its own. Elsewhere it can be worked out (in Teams it is two people and a time), comes along with
// a forward (Slack, Discord), is each account's own count (Telegram), or is whatever the sender likes (email).
// A text message in the Messages app has one here and another there (`ownId`).
export type Held = { id: string; chatId: string; via?: string; ownId?: boolean }
export function sharedId(m: Held): string | null {
  const id = m.id.replace(`~${m.chatId}`, '') // one of a WhatsApp broadcast's copies (node.ts, take)
  return SENDER_IDS.has(m.via || '') && !m.ownId && !id.startsWith('wa:arch:') ? id : null // (this app makes up its own for WhatsApp's old archive)
}

// Whom a message came to, or came from, as each of the two computers knows it: the number of whoever is on WhatsApp there,
// and the number of the chat it is in. Undefined: not known, so it shows nothing. '': the id is enough (in iMessage
// no message is in two chats).
export const numberOf = (network: string | undefined, handle: unknown): string | undefined =>
  network === 'whatsapp' ? String(handle ?? '').replace(/\D/g, '') || undefined : ''

// A message as it crosses the server, with the number of whoever says it. `seen`: whoever opened the link has it, and it
// came to them. `back`: the inviter sent it, so the other computer knows whose chat it is in.
export const sealOf = (code: string, side: 'seen' | 'back', id: string, number = '') => createHash('sha256').update(`${code}|${side}|${id}|${number}`).digest('base64url')
export const SEEN_MAX = 5
export const INVITE_DAYS = 120 // the longest an invite can work, and be answered

export type SentIn = {
  chat: string
  name: string // the other person, as this computer knows them
  network: string
  ids: string[] // of the messages it went out in (sharedId)
  to?: string // whom those came to, and
  by?: string // from: this person (numberOf)
  email?: string // the address the chat app itself has for them
  taken?: true // someone else has joined with this link as who this chat is with
  unsure?: true // it counts as somebody else's, or did and wasn't, or another chat as theirs: having its messages isn't enough
}
export type Verdict = {
  answer: 'yes' | 'ask'
  chats?: string[] // yes: the chats that are with them
  chat?: string // ask: the chat that is likely theirs
  only?: string // ask: nothing says that this one is, but the link isn't known to have gone out in another
  passed?: string // ask: the same, and it wasn't the message there that brought it to them
  taken?: string // ask: someone has joined as who this chat is with already, so this one may have been passed it
  shown?: true // of `taken`: they have its message all the same, or sign in with its address
  back?: string[] // goes along with a yes (sealOf)
}

// The words of a name, up to where a note about the person begins ("Sam from work", "Nia (gym)"). Without signs, accents (the
// marks of other scripts are letters to them) and the small words in a surname. "Ben's" is a word of its own: "Ben's mum" isn't Ben.
const SMALL = /^(d[aeiou]s?|del|dell[ao]|v[ao]n|d[ae]r|den|te[nr]|la|le|el|al|y|e|bin|ibn|bint)$/
const words = (name: string): string[] => {
  const all = name.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\ufe00-\ufe0f'\u2019\u2018\u02BC]/g, '').split(/\s+/).filter((w) => /\p{L}/u.test(w)).filter((w, i) => !i || !SMALL.test(w))
  const note = all.findIndex((w, i) => i > 0 && (/^\P{L}/u.test(w) || (/^\P{L}*\p{Lu}/u.test(all[0]!) && !/\p{Lu}/u.test(w) && /^\p{Ll}/u.test(w))))
  return (note < 0 ? all : all.slice(0, note)).join(' ').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
}
// Two names of one person, by the look of them: "Nia" or "Nia (work)" or "Nia S" and "Nia Shah", "Shah, Nia" and "Nia Shah".
// Not "Sam Lee" and "Sam Cole": it takes more than a first name that many have.
export function alike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length) as [string[], string[]]
  const is = (w: string, v: string, last: boolean) => w === v || (last && (w.length < 2 || v.length < 2) && w[0] === v[0]) // an initial will do for a last name
  return x.length < 2 ? !!x[0] && x[0] === y[0] : x.every((w, i) => y.some((v, j) => is(w, v, i > 0 && j > 0)))
}
// Where a message shows the rest, one that shares the first name will do.
export const akin = (a: string, b: string): boolean => alike(a, b) || (words(a).length > 0 && words(a)[0] === words(b)[0])
// Where the address a chat is known by is one Apple or their company vouches for. On an email anyone can write any.
const KNOWS_ADDRESSES = new Set(['imessage', 'teams'])

export function decide(o: { code: string; name: string; email?: string; seen: string[]; sentIn: SentIn[] }): Verdict {
  const email = o.email?.trim().toLowerCase()
  // Of the messages it went out in there, the ones that came to them.
  const shown = (c: SentIn) => (c.to === undefined ? [] : c.ids.filter((id) => o.seen.includes(sealOf(o.code, 'seen', id, c.to))))
  const back = [...new Set(o.sentIn.flatMap((c) => (c.by === undefined ? [] : shown(c).map((id) => sealOf(o.code, 'back', id, c.by)))))]
  const word = back.length ? { back } : {}
  // A broadcast isn't between two people: everyone it went to has its id, and an app can be made to say any number.
  const only = (c: SentIn, id: string) => !o.sentIn.some((x) => x.to !== c.to && x.ids.includes(id))
  const theirs = o.sentIn.filter((c) => (!c.unsure && shown(c).some((id) => only(c, id))) || (!!email && c.email === email && KNOWS_ADDRESSES.has(c.network)))
  const free = theirs.filter((c) => !c.taken)
  if (free.length) return { answer: 'yes', chats: free.map((c) => c.chat), ...word }
  const left = o.sentIn.filter((c) => !c.taken), says = o.sentIn.filter((c) => shown(c).length)
  const has = theirs[0] ?? says.find((c) => c.taken), taken = has ?? (left.length ? undefined : o.sentIn.at(-1))
  if (taken) return { answer: 'ask', taken: taken.chat, ...(has ? { shown: true as const } : {}), ...word }
  // The one whose number they say it came to. Or else the one that goes by their name, but not where they have it from
  // another message.
  const open = left.filter((c) => !(o.seen.length && c.ids.length && c.to !== undefined))
  const named = (says.length ? says : open).filter((c) => alike(c.name, o.name)), exactly = named.filter((c) => c.name.toLowerCase() === o.name.toLowerCase())
  const likely = [says, exactly, named].find((x) => x.length === 1)?.[0]
  if (likely) return { answer: 'ask', chat: likely.chat, ...word }
  return { answer: 'ask', ...(left.length === 1 ? { [open.length ? 'only' : 'passed']: left[0]!.chat } : {}), ...word }
}
