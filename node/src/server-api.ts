// The server's HTTP API, from the node's side (docs/protocol.md).
// Nodes authenticate with `Authorization: Bearer <deviceToken>`.

import type { User } from './paths'
import type { Tier } from './policy'

export type ServerDevice = { deviceId: string; boxPub: string; signPub: string; name?: string; lastSeen?: number | string; online?: boolean }
export type Contact = { user: User; relationship?: Record<string, unknown>; identities?: unknown[] }

// Someone waiting for this person's yes, as the server tells it (./requests.ts says it in words).
//   invited  they invited an email this person signs in with
//   opened   they opened a personal link of this person's; `seen`: the messages that brought it to them, sealed (./invites.ts)
//   waiting  this person opened theirs, and they have still to answer
// The last two again once they are connected (`joined`): `back`, whoever made the invite says which of the messages this
// person has were theirs, sealed. `known`: they were contacts already.
export type ServerRequest = { id: string; user: User; tier: Tier; at: number; known?: boolean } & (
  | { kind: 'invited' }
  | { kind: 'waiting'; code: string; back?: string[] }
  | { kind: 'opened'; invite: { code: string; madeAt: number; label: string | null; email: string | null; uses: number }; seen: string[] })
export type SentInvite = { code: string; url: string; kind: 'person' | 'group'; tier: Tier; label: string | null; email: string | null; at: number; expiresAt: number; uses: number }
export type ServerGroup = { id: string; chat: string; title: string; url: string; owner: string; members: string[] }
export type InviteInfo = { kind: 'person' | 'group'; tier: Tier; inviter: { id: string; name: string; avatar: string | null }; status: 'open' | 'own' | 'connected' | 'waiting' | 'refused'; email?: string }

export class ServerError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

// What went wrong, in the server's words. A web page is none: that is a server without this route, or something in between.
function failed(res: Response, text: string) {
  let data: any
  try { data = JSON.parse(text) } catch { data = { error: /^\s*</.test(text) ? '' : text } }
  return Object.assign(new ServerError(res.status, data?.error?.message || data?.message || data?.error || `${res.status} ${res.statusText}`), { data })
}

export function serverApi(base: string, token?: string) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    if (!res.ok) throw failed(res, text)
    try { return (text ? JSON.parse(text) : {}) as T } catch { return { error: text } as T }
  }

  // Raw bytes, for blobs (encrypted file contents).
  async function bytes(method: 'GET' | 'POST', path: string, body?: Uint8Array): Promise<Response> {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/octet-stream' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body as BodyInit | undefined,
    })
    if (!res.ok) throw failed(res, await res.text())
    return res
  }

  return {
    putBlob: async (ciphertext: Uint8Array) => (await (await bytes('POST', '/api/blobs', ciphertext)).json()) as { id: string; size: number },
    getBlob: async (id: string) => new Uint8Array(await (await bytes('GET', `/api/blobs/${encodeURIComponent(id)}`)).arrayBuffer()),

    // Device-code sign-in (waffles login).
    deviceStart: (b: { name: string; boxPub: string; signPub: string }) =>
      call<{ deviceCode: string; userCode: string; verifyUrl: string; interval?: number; expiresIn?: number }>('POST', '/api/device/start', b),
    devicePoll: (deviceCode: string) =>
      call<{ deviceToken?: string; user?: User; deviceId?: string; pending?: boolean; error?: string }>('POST', '/api/device/poll', { deviceCode }),

    me: () => call<{ user: User; devices: ServerDevice[] }>('GET', '/api/me'),
    rename: (name: string) => call<{ user: User }>('PUT', '/api/me', { name }),
    removeDevice: (id: string) => call<{ ok: boolean }>('DELETE', `/api/devices/${encodeURIComponent(id)}`),
    myIdentities: () => call<{ identities: { channel: string; handle: string; display: string; assurance: string; how: string }[]; canLink?: string[] }>('GET', '/api/identities'),
    contacts: () => call<Contact[]>('GET', '/api/contacts'),
    feedback: (b: { text: string; context?: Record<string, unknown> }) => call<{ ok: boolean; id: string; delivered: string[]; note: string }>('POST', '/api/feedback', b),
    devices: (userId: string) => call<ServerDevice[]>('GET', `/api/users/${encodeURIComponent(userId)}/devices`),
    // kind 'group': one link for a group chat (many people, group tier). email: for whoever signs in with it.
    invite: (o: { kind?: 'person' | 'group'; tier?: string; label?: string; days?: number; maxUses?: number; email?: string } = {}) =>
      call<{ code: string; url: string; kind?: string; tier?: string; label?: string | null; email?: string | null; expiresAt?: number; maxUses?: number | null }>('POST', '/api/invites', o),
    inviteInfo: (code: string) => call<InviteInfo>('GET', `/api/invites/${encodeURIComponent(code)}`),
    // `seen`: ./invites.ts. Again with more of them adds those. `asked`: connected already, as `tier`; its maker says whether it makes them this.
    acceptInvite: (code: string, seen: string[] = []) => call<{ user: User; tier: Tier; status: 'connected' | 'waiting'; asked?: Tier }>('POST', `/api/invites/${encodeURIComponent(code)}/accept`, { seen }),
    cancelInvite: (code: string) => call<{ ok: boolean }>('DELETE', `/api/invites/${encodeURIComponent(code)}`),
    // `joined`: who got in by a personal invite lately, by this person's (opened) and this person by theirs (waiting). Oldest first.
    requests: () => call<{ requests: ServerRequest[]; sent: SentInvite[]; joined?: ServerRequest[] }>('GET', '/api/requests'),
    answer: (id: string, yes: boolean, back: string[] = []) => call<{ status: 'connected' | 'declined' | 'refused'; user?: User }>('POST', `/api/requests/${encodeURIComponent(id)}`, { yes, ...(back.length ? { back } : {}) }),
    // Which WhatsApp number this computer is signed in to: this person's own, never anyone else's.
    whatsappSelf: (phone: string) => call<{ ok: boolean }>('POST', '/api/identities/whatsapp/self', { phone }),
    setTier: (userId: string, tier: string) => call<{ tier: string }>('PUT', `/api/relationships/${encodeURIComponent(userId)}`, { tier }),
    groups: () => call<ServerGroup[]>('GET', '/api/groups'),
    makeGroup: (title: string) => call<ServerGroup>('POST', '/api/groups', { title }),
    joinGroup: (code: string) => call<ServerGroup>('POST', `/api/groups/${encodeURIComponent(code)}/join`),
    leaveGroup: (id: string) => call<{ ok: boolean }>('POST', `/api/groups/${encodeURIComponent(id)}/leave`),
    newGroupLink: (id: string) => call<ServerGroup>('POST', `/api/groups/${encodeURIComponent(id)}/reset`),
  }
}

export type ServerApi = ReturnType<typeof serverApi>

// http(s)://host → ws(s)://host/ws/node
export function wsUrl(base: string) {
  return base.replace(/^http/, 'ws') + '/ws/node'
}
