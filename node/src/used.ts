// How Waffles is used on this computer, for the desktop app's reports: which tool, command or button, how often and
// whether it worked, and once a day what is connected. Never what was asked, read or written: a fact is one of the words
// or numbers of shared/reports.json, compared with it here and once more in the app, which alone sends anything, and
// only while "Share usage data" is on.

import list from '../../shared/reports.json'
import type { BridgeStatus, Network } from './bridges'

export type Facts = Record<string, string | number>
type Can = (string | number)[]
const EVENTS = list.events as Record<string, { facts: Record<string, Can> }>
const TIMES = 'at_least_times'

// The list's own words for these facts; null when it has none. Of a number, the highest of the
// list that it reached, as the app does: so calls that took about as long are counted together.
export function onList(event: string, facts: Record<string, unknown>): Facts | null {
  if (!Object.hasOwn(EVENTS, event)) return null
  const said: Facts = {}
  for (const [fact, can] of Object.entries(EVENTS[event].facts)) {
    if (fact === TIMES) continue
    const given = facts[fact]
    if (typeof can[0] === 'number') {
      const step = typeof given === 'number' ? (can as number[]).findLast((n) => given >= n) : undefined
      if (step === undefined) return null
      said[fact] = step
    } else {
      const word = can.includes(given as string) ? (given as string) : can.includes('other') ? 'other' : null
      if (word === null) return null
      said[fact] = word
    }
  }
  return said
}

// What programs outside the engine may count (`used` in node.ts): the window's page, `waffles mcp` and the commands.
export const FROM_OUTSIDE = new Set(['tool_used', 'command_used', 'pressed', 'chat_opened', 'visit', 'window_opened', 'shown', 'window_failed', 'page_error', 'invite', 'ai_retried'])

// `tell`: puts one event where the app finds it (ended.ts). What can happen often is counted for `everyMs` and told as
// one, with how often it was.
// `since`: when the first of them was. The app drops what began before the switch was on.
export function usage(tell: (event: string, facts: Facts, since?: number) => void, everyMs = 60_000) {
  const counts = new Map<string, { event: string; facts: Facts; n: number; since: number }>()
  let timer: ReturnType<typeof setTimeout> | null = null
  function flush() {
    if (timer) clearTimeout(timer)
    timer = null
    for (const { event, facts, n, since } of counts.values()) tell(event, { ...facts, [TIMES]: n }, since)
    counts.clear()
  }
  function count(event: string, given: Record<string, unknown> = {}) {
    const facts = onList(event, given)
    if (!facts) return
    if (!(TIMES in EVENTS[event].facts)) return tell(event, facts)
    const key = JSON.stringify([event, facts])
    const had = counts.get(key)
    if (had) had.n++
    else counts.set(key, { event, facts, n: 1, since: Date.now() })
    if (!timer) { timer = setTimeout(flush, everyMs); timer.unref?.() }
  }
  return { count, flush }
}

// Which AI app is calling, by the name it gives itself.
const AI_APPS: [RegExp, string][] = [
  [/claude[ -]?code/i, 'claude_code'], [/claude|anthropic/i, 'claude_desktop'], [/codex/i, 'codex'], [/chatgpt|openai/i, 'chatgpt'], [/cursor/i, 'cursor'],
  [/windsurf/i, 'windsurf'], [/opencode/i, 'opencode'], [/gemini/i, 'gemini'], [/copilot|visual studio code|vscode/i, 'copilot'], [/\bzed\b/i, 'zed'],
  [/goose/i, 'goose'], [/hermes/i, 'hermes'], [/openclaw/i, 'openclaw'], [/^pi$|^pi-|pi-agent/i, 'pi'],
]
export const aiApp = (clientName = '') => AI_APPS.find(([re]) => re.test(clientName))?.[1] ?? 'other'

const SOURCE: Record<string, string> = { wa: 'whatsapp', sl: 'slack', tm: 'teams', em: 'email', dc: 'discord', im: 'imessage', tg: 'telegram' }
// A chat's id starts with its app; anything else (a name, a Waffles chat) isn't looked at any further.
const sourceOf = (chat: unknown) => SOURCE[/^([a-z]{2}):/.exec(String(chat ?? ''))?.[1] ?? ''] ?? 'other'
const kindOf = (a: Record<string, unknown>) => (a.for === 'group' || a.kind === 'group' ? 'group_link' : typeof a.tier === 'string' ? a.tier : 'not_chosen')

// Which part of a tool a call used, and which chat app it was about.
export function toolPart(tool: string, a: Record<string, any> = {}): { part: string; source: string } {
  const none = { part: 'none', source: 'none' }
  switch (tool) {
    case 'inbox': return { part: a.query ? 'search' : a.unread_only ? 'unread' : a.since ? 'since' : 'all', source: a.network ?? 'any' }
    case 'contacts': return { part: a.who ? 'person' : a.query ? 'search' : 'all', source: a.network === 'all' ? 'any' : a.network ?? 'waffles' }
    case 'read': return { part: a.before && a.after ? 'between' : a.before ? 'before' : a.after ? 'after' : 'latest', source: sourceOf(a.chat) }
    case 'search': return { part: 'search', source: typeof a.network === 'string' && !a.network.includes(',') ? a.network : 'any' }
    case 'send': case 'agent_send': return { part: a.replyTo ? 'reply' : 'new', source: 'waffles' }
    case 'send_file': return { part: a.to === 'person' ? 'to_person' : 'to_agent', source: 'waffles' }
    case 'propose': return { part: a.payload?.kind ?? 'other', source: sourceOf(a.chat) }
    case 'requests': return { ...none, part: !a.id ? 'all' : a.yes === true ? 'yes' : a.yes === false ? 'no' : 'one' }
    case 'account': return { ...none, part: a.action ?? 'other' }
    case 'invite': return { ...none, part: a.take_back ? 'take_back' : kindOf(a) === 'not_chosen' ? 'none' : kindOf(a) }
    case 'bridge': return { part: a.op ?? 'other', source: a.network ?? 'none' }
    case 'settings': {
      if (a.action !== 'change') return { part: a.action === 'groups' ? 'chats' : a.action ?? 'other', source: a.action === 'chats' || a.action === 'groups' ? a.network ?? 'whatsapp' : 'none' }
      const what = Object.keys(a.changes && typeof a.changes === 'object' ? a.changes : {})
      const chats = a.changes?.chats ?? a.changes?.groups
      if (chats) return { part: 'change_chats', source: chats.network ?? 'whatsapp' }
      return { ...none, part: what.includes('calendar') ? 'change_calendar' : what.includes('alwaysOnAgent') ? 'change_agent' : what.some((w) => w.startsWith('overlay')) ? 'change_overlay' : 'change_more' }
    }
    default: return none
  }
}

// Panel calls that go by themselves or many times over, not because somebody pressed something.
const BY_ITSELF = new Set(['messages', 'mark_read', 'file_data'])
// Whether a tool that looks for something found it: only how many there are is looked at. `method`: the engine's own name.
export function foundNothing(method: string, r: any): boolean {
  const list = { inbox: r?.chats, read: r?.messages, search: r?.results, contacts: r?.items, person: r?.people ?? (r?.found === 0 ? [] : null), find_document: r?.found }[method]
  return Array.isArray(list) && !list.length
}
const LOOKS = new Set(['inbox', 'read', 'search', 'contacts', 'find_document'])
export const found = (tool: string, ok: boolean, nothing: boolean) => (!ok || !LOOKS.has(tool) ? 'not_looking' : nothing ? 'nothing' : 'something')

// The same tool again, once the one before had answered, within a minute, because it failed, found nothing, or with the
// very same question: that AI is not getting on. Several at once, or another question after an answer, is ordinary work.
// The question is only compared with the one before, here in memory. Told when it is over.
type Run = { app: string; why: string; ended: string; calls: number; question: string | null; over: number; timer?: ReturnType<typeof setTimeout> }
export function retries(tell: (facts: Record<string, string | number>) => void, withinMs = 60_000) {
  const runs = new Map<string, Run>()
  const end = (tool: string) => {
    const r = runs.get(tool)
    if (!r) return
    clearTimeout(r.timer); runs.delete(tool)
    if (r.calls > 1) tell({ app: r.app, tool, why: r.why, ended: r.ended, at_least_calls: r.calls })
  }
  return {
    call(facts: Record<string, string | number>, args: unknown, began: number, over: number) {
      const tool = String(facts.tool)
      // Refused until the AI has asked the person (how they know somebody, or whether they are sure): that is how it goes.
      if (facts.by !== 'ai' || ['choose_level', 'needs_confirm'].includes(String(facts.result))) return
      const ended = facts.result !== 'ok' ? 'failed' : facts.found === 'nothing' ? 'nothing' : 'worked'
      const question = LOOKS.has(tool) ? JSON.stringify(args) : null, was = runs.get(tool)
      if (was && began < was.over) return // side by side
      const again = was && began - was.over < withinMs && (was.ended !== 'worked' ? was.ended : question !== null && question === was.question ? 'same_question' : null)
      if (!again) end(tool)
      else clearTimeout(was.timer)
      const run: Run = { app: String(facts.app), why: again ? (was.calls > 1 ? was.why : again) : '', ended, calls: again ? was.calls + 1 : 1, question, over }
      run.timer = setTimeout(() => end(tool), withinMs)
      run.timer.unref?.()
      runs.set(tool, run)
    },
    flush() { for (const tool of [...runs.keys()]) end(tool) },
  }
}

// What to count for one tool call; null for what only keeps the panel up to date.
export function toolUse(name: string, args: Record<string, any>, result: any, client?: string, nothing = false, ms = 0): Record<string, string | number> | null {
  let tool = name.replace(/^waffles_/, '')
  const byPanel = typeof args?.panel === 'string'
  if (BY_ITSELF.has(tool) || (tool === 'bridge' && args?.op === 'status') || (tool === 'digest' && args?.op !== 'seen')) return null
  if (tool === 'sync') { if (args?.since) return null; tool = 'panel' } // the panel loads everything as it opens
  else if (tool === 'waffles') return null // only asks for the panel, which then says so itself (sync)
  tool = { send_own: 'send', send_file_own: 'send_file' }[tool] ?? tool
  const code = result?.isError ? result.structuredContent?.error?.code ?? 'other' : 'ok'
  return { app: aiApp(client), tool, ...toolPart(tool, args), by: byPanel ? 'panel' : 'ai', result: code, found: found(tool, code === 'ok', nothing), at_least_ms: Math.round(ms) }
}

// `waffles <command> <part>`: an AI's shell says so in its environment; a person has a terminal.
export function commandUse(argv: string[], ok: boolean, env: Record<string, string | undefined> = process.env, terminal = !!process.stdout.isTTY): Record<string, string> | null {
  const [cmd, sub] = argv
  if (['daemon', 'mcp', 'supervise', 'agent-mcp', 'capabilities', 'version', '--version'].includes(cmd) || env.WAFFLES_APP) return null
  const ai = env.CLAUDECODE || env.CODEX_SANDBOX || env.CODEX_THREAD_ID || env.OPENCODE || env.CURSOR_AGENT || env.GEMINI_CLI
  return {
    command: !cmd || cmd === '-h' || cmd === '--help' ? 'help' : cmd,
    part: !sub || sub.startsWith('-') ? 'none' : sub,
    by: ai ? 'ai' : terminal ? 'person' : 'script', result: ok ? 'ok' : 'failed',
  }
}

// ── What is connected, once a day, and what has stopped ──────────────────
export function sourceState(s: BridgeStatus): string | null {
  if (s.status !== 'linked') return s.reason === 'signed_out' ? 'signed_out' : null
  if (s.error) return 'trouble'
  if (s.importing) return 'coming_in'
  if (s.stalled) return s.stalled.code.endsWith('_app_closed') ? 'app_closed' : 'trouble'
  return 'getting_messages'
}

// Why nothing new comes in from a source that was connected: each reason once a day.
export function troubles(count: (event: string, facts: Record<string, unknown>) => void, today: () => string) {
  const told = new Map<string, string>()
  return (s: BridgeStatus) => {
    const why = sourceState(s) && (s.error?.code ?? s.stalled?.code)
    if (!why || told.get(`${s.network} ${why}`) === today()) return
    told.set(`${s.network} ${why}`, today())
    count('source_trouble', { source: s.network satisfies Network, why })
  }
}
