// What is pressed in the window, for the desktop app's reports (node/src/used.ts): that the window was opened, for how
// long somebody was busy in it, which button, and what didn't work. Only the button's own name goes to the engine on
// this computer, never what is written on it, which chat it was or who is in it. The engine and the app both hold it to
// the words of shared/reports.json, and nothing leaves unless "Share usage data" is on.
// Only where the engine serves the page itself: the app's window, or a browser. In an AI app's panel `waffles mcp` counts.

// By the data attribute the button carries (ui.js, desktop.js, chats-picker.js): the first that it has.
const BUTTONS = [
  ['chats', 'choose_chats'], ['gpSave', 'save_chats'], ['prov', 'source_filter'], ['moreChats', 'more_chats'], ['archived', 'archived'], ['older', 'older_messages'],
  ['dm', 'message_someone'], ['invite', 'invite'], ['inviteGroup', 'invite'], ['invTier', 'invite_level'], ['invGroup', 'invite_group'], ['invCancel', 'take_back_invite'], ['doubt', 'not_them'], ['account', 'account'], ['acctSure', 'account_change'], ['acct', 'account_change'], ['copy', 'copy'], ['rx', 'react'], ['reply', 'reply'], ['sees', 'ai_sees'],
  ['file', 'open_file'], ['photo', 'open_photo'], ['attach', 'attach'], ['digest', 'digest'], ['approve', 'approve'], ['dismiss', 'dismiss'], ['observe', 'watch_agent'],
  ['observeMsg', 'watch_agent'], ['search', 'search'], ['slackUnlink', 'disconnect_slack'], ['slackMore', 'connect_slack'], ['person', 'person'], ['tier', 'change_level'],
  ['agentShare', 'agent_share'], ['desktopSet', 'setting_switched'], ['year', 'year'], ['agentOn', 'agent_switched'], ['gateOpen', 'sign_in'], ['gateCopy', 'copy'],
]
const DESKTOP = { install: 'install_update', check: 'check_update', pause: 'pause', resume: 'resume', connect: 'connect_ai', permissions: 'permissions' }
export function buttonName(d) {
  if (d.menu) return { settings: 'settings', requests: 'requests' }[d.menu] || 'new_chat'
  if (d.ask) return d.yes ? 'request_yes' : 'request_no'
  if (d.cal) return { read: 'calendar', remove: 'remove_calendar' }[d.cal] || null // the other two ask whether they are sure
  if (d.desktop) return DESKTOP[d.desktop] || null
  if (d.link) return `connect_${d.link}`
  if (d.url) return 'open_link'
  return BUTTONS.find(([k]) => k in d)?.[1] || null
}

// The app's own window, or a browser that `waffles open` sent here. The Linux app's page has no line to its app; it
// is a WebKit without a browser's name.
export const placeOf = (win) => (win.webkit?.messageHandlers?.desktop || win.chrome?.webview || (/Linux/.test(win.navigator?.userAgent || '') && /AppleWebKit/.test(win.navigator.userAgent) && !/Chrome|Android/.test(win.navigator.userAgent)) ? 'window' : 'browser')

// Which kind of invite the card is about, and how it goes out (ui.js, makeInvite).
const invited = (v) => { const group = v?.made?.kind === 'group'; return { kind: group ? 'group_link' : v?.tier || 'not_chosen', how: group ? 'group_link' : v?.made?.email ? 'email' : v?.chat ? 'chat' : 'link' } }

const IDLE = 60_000, VISIT = 30 * 60_000
/** `tell(event, facts)` hands it to the engine. Returns what else can be told: `failed` calls and `shown` pages. */
export function watchUse(win, root, tell, { now = Date.now, chatOf = () => null, inviting = () => null, settleMs = 1500 } = {}) {
  const doc = win.document, place = placeOf(win)
  let visit = null // { since, busy: ms somebody did something, last: when they last did, presses }
  const open = () => {
    if (visit || doc.visibilityState === 'hidden') return
    visit = { since: now(), busy: 0, last: now(), presses: 0 }
    tell('window_opened', { place })
  }
  const end = () => {
    if (!visit) return
    tell('visit', { place, at_least_seconds: Math.round(visit.busy / 1000), at_least_presses: visit.presses })
    visit = null
  }
  // Moving, typing, scrolling: the time since the last such sign counts, unless it was long ago.
  const alive = () => {
    if (!visit) return open()
    const t = now(), gap = t - visit.last
    if (gap < IDLE) visit.busy += gap
    visit.last = t
    if (t - visit.since > VISIT) { end(); visit = { since: t, busy: 0, last: t, presses: 0 } }
  }
  const press = (what) => { alive(); if (visit) visit.presses++; tell('pressed', { place, what }) }

  doc.addEventListener('visibilitychange', () => (doc.visibilityState === 'hidden' ? end() : open()))
  win.addEventListener('pagehide', end)
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel']) win.addEventListener(e, alive, { capture: true, passive: true })
  // Before the page's own handler, which may draw the button away.
  root.addEventListener('click', (e) => {
    const t = e.target.closest?.('button, a[data-url], [data-chat]')
    if (!t) return
    if (t.dataset.chat) {
      const c = chatOf(t.dataset.chat)
      alive(); if (visit) visit.presses++
      if (c) tell('chat_opened', { place, source: c.transport || 'waffles', kind: c.kind === 'dm' ? 'one' : 'group' })
      return
    }
    const what = buttonName(t.dataset)
    if (!what) return
    press(what)
    if (what === 'invite') tell('invite', { step: 'asked', kind: 'not_chosen', how: t.dataset.inviteGroup ? 'group_link' : t.dataset.invite === '1' ? 'not_chosen' : 'chat', by: 'person' })
    if ((t.dataset.copy || t.dataset.url) && t.closest('.inv-done')) tell('invite', { step: t.dataset.copy ? 'copied' : 'opened', ...invited(inviting()), by: 'person' })
  }, true)
  // A search that finds nothing, once they stop typing: only that, not what they looked for.
  let looking = null
  root.addEventListener('input', (e) => {
    if (!e.target.matches?.('.l-search')) return
    clearTimeout(looking)
    looking = setTimeout(() => { if (e.target.value.trim() && root.querySelector('.rows > .empty')) tell('shown', { what: 'nothing_found' }) }, settleMs)
  }, true)
  root.addEventListener('submit', (e) => {
    if (e.target.closest?.('.composer')) press('send')
    if (e.target.closest?.('.cal-f')) press('add_calendar') // never the link, or whose calendar it is
  }, true)
  win.addEventListener('error', () => tell('page_error', {}))
  win.addEventListener('unhandledrejection', () => tell('page_error', {}))
  open()
  return { shown: (what) => tell('shown', { what }) }
}

// The engine on this computer; null in an AI app's panel and in the demo.
export function teller(cfg) {
  if (!cfg) return null
  const headers = { 'content-type': 'application/json', 'x-waffles-token': cfg.token || '' }
  return (event, facts) => { try { void fetch(`${cfg.base || ''}/rpc`, { method: 'POST', headers, keepalive: true, body: JSON.stringify({ method: 'used', params: { event, facts } }) }).catch(() => {}) } catch {} }
}
