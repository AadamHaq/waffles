// The person's own account, as the website's account page has it: their name,
// their computers, who they are to their contacts on each app, and their
// Waffles groups. For the window's "Your account" card, their AI
// (waffles_account) and `waffles account`.
//
// What needs a browser stays on the website, one press away: linking Slack,
// Discord or Microsoft and choosing how to sign in run in Clerk's own pages,
// and deleting the account is a request to a person.

import type { ServerApi } from './server-api'
import type { Json } from './store'

export const PAGES = {
  account: { path: '/account', what: 'the account page' },
  link: { path: '/account#linked', what: 'where they link their Slack, Discord, Microsoft or Google account' },
  sign_in: { path: '/account#signing-in', what: 'how they sign in: email, phone, passkeys' },
  delete: { path: '/contact?topic=delete', what: 'where they ask for their account to be deleted' },
} as const
export type Page = keyof typeof PAGES
export const isPage = (p: unknown): p is Page => typeof p === 'string' && Object.hasOwn(PAGES, p)

// What an agent asks the person about before doing it, and what it tells them then.
export const ACCOUNT_EFFECTS: Record<string, string> = {
  rename: 'Everyone connected with them sees the new name.',
  remove_computer: 'Removing a computer signs Waffles out on it: it stops sending and receiving until it is linked again.',
  new_group: 'It comes with a link, and whoever opens that is connected at once with everyone else in the group, as Group.',
  group_link: 'The group\'s present link stops working for anyone who has it.',
  leave_group: 'They stop getting the group\'s messages; the people in it stay contacts.',
}

const CHANNEL: Record<string, string> = { email: 'Email', phone: 'Phone', whatsapp: 'WhatsApp', slack: 'Slack', discord: 'Discord', microsoft: 'Microsoft', google: 'Google', apple: 'Apple' }

// Everything on the card, in one answer. `deviceId`: this computer's.
export async function readAccount(api: ServerApi, o: { server: string; deviceId?: string; me: string }): Promise<Json> {
  const [me, ids, groups] = await Promise.all([api.me(), api.myIdentities(), api.groups()])
  return {
    name: me.user.name, email: me.user.email,
    computers: me.devices.sort((a, b) => Number(b.deviceId === o.deviceId) - Number(a.deviceId === o.deviceId)).map((d) => ({
      id: d.deviceId, name: d.name || 'Computer',
      ...(d.deviceId === o.deviceId ? { this: true } : {}),
      online: !!d.online, ...(d.lastSeen ? { lastSeen: Number(d.lastSeen) } : {}),
    })),
    // What their contacts, and contacts' AIs, see. Nobody else can look them up.
    knownAs: ids.identities.map((i) => ({ channel: i.channel, app: CHANNEL[i.channel] || i.channel, value: i.display || i.handle, checked: i.assurance !== 'device' })),
    // What the website can link for them now, by the name of the app.
    canLink: (ids.canLink || []).map((c) => CHANNEL[c] || c),
    groups: groups.map((g) => ({ id: g.id, chat: g.chat, title: g.title, link: g.url, people: g.members.length, ...(g.owner === o.me ? { yours: true } : {}) })),
    pages: Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [k, o.server + p.path])),
  }
}
