// What has just happened here, for the desktop app: how connecting a source went, a source's first import, and what was
// used (used.ts). The app passes it on if the person shares usage data; shared/reports.json is all it can say then, and
// the app checks that. Codes and numbers, nothing from a chat. The last ten minutes, in memory: the app asks every few
// seconds (`status`).

import type { BridgeStatus, Network } from './bridges'

export type Ended = { at: number; event: string; [fact: string]: string | number }
const MOST = 300, KEPT_MS = 10 * 60_000

export function endings(now: () => number = Date.now) {
  const list: Ended[] = []
  const connecting = new Map<Network, number>() // being connected, since when
  const signingIn = new Set<Network>() // of those, the ones that wait for the person to sign in on the web
  const importing = new Map<Network, number>() // connected with nothing here yet, since when
  const linked = new Set<Network>()
  let last = 0
  function tell(event: string, facts: Record<string, string | number>, since?: number) {
    // Each has a moment of its own: the app remembers the last one it saw.
    last = Math.max(now(), last + 1)
    list.push({ ...facts, at: last, event, ...(since === undefined ? {} : { since }) })
    while (list.length > MOST || list[0].at < now() - KEPT_MS) list.shift()
  }
  const add = ({ event, ...facts }: { event: string; [fact: string]: string | number }, since: number) => tell(event, { ...facts, at_least_seconds: (now() - since) / 1000 })
  const connect = {
    start(source: Network) { signingIn.delete(source); connecting.set(source, now()) },
    signIn(source: Network) { signingIn.add(source) },
    end(source: Network, result: string) {
      const since = connecting.get(source)
      if (since === undefined) return
      connecting.delete(source); signingIn.delete(source)
      add({ event: 'connect', source, result }, since)
    },
    fail(source: Network, e: unknown) { connect.end(source, (e as { code?: string }).code || 'bridge_failed') },
  }
  return {
    list,
    tell,
    connect,
    // How a source is: `first` as this node starts, then whenever it changes. `optIn`: nothing comes in from it before the
    // person switches a chat on, so its first import counts from there.
    status(s: BridgeStatus, first = false, optIn = false) {
      const source = s.network
      if (s.status !== 'linked') {
        linked.delete(source); importing.delete(source)
        if (signingIn.has(source) && s.status === 'unlinked') connect.fail(source, s.error || (source === 'telegram' ? { code: 'telegram_cancelled' } : {})) // its card was closed
        return
      }
      if (!linked.has(source)) {
        linked.add(source)
        if (!s.imported && !optIn) importing.set(source, now())
        // WhatsApp on a Mac switches itself on: nobody pressed anything, and it was connected all the same.
        if (!first && !connecting.has(source)) connect.start(source)
        connect.end(source, 'linked')
      }
      if (optIn && !s.imported && s.importing && !importing.has(source)) importing.set(source, now())
      const since = importing.get(source)
      if (since === undefined || !s.imported || s.importing) return
      importing.delete(source)
      add({ event: 'first_import', source, at_least_messages: s.imported.messages }, since)
    },
  }
}
