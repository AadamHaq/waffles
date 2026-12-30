// What the engine counts of how Waffles is used (src/used.ts): which tool, command and button, and never a word of what
// was asked, read or answered. What leaves the computer is held to the same list once more by the app: reports.test.ts.
import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import list from '../../shared/reports.json'
import { TOOLS } from '../src/agent/mcp'
import type { BridgeStatus } from '../src/bridges'
import { login } from '../src/login'
import { createMcpServer } from '../src/mcp'
import { VERSION, startNode, type WafflesNode } from '../src/node'
import { saveConfig } from '../src/paths'
import { aiApp, commandUse, foundNothing, onList, retries, sourceState, toolUse, troubles, usage } from '../src/used'
import { fakeServer } from './fake-server'

const SECRET = 'Rosa Delgado, 12 Rosa Street'
const words = (event: keyof typeof list.events, fact: string) => (list.events[event].facts as Record<string, (string | number)[]>)[fact]

const undo: (() => unknown)[] = []
afterEach(async () => { for (const u of undo.splice(0).reverse()) await u() })

async function mcp(call: (m: string, p?: any) => Promise<any>, name = 'claude-ai') {
  const seen: Record<string, string | number>[] = [], retried: object[] = []
  const server = createMcpServer({ call, home: mkdtempSync(join(tmpdir(), 'waffles-used-')), origin: 'https://example.org', used: (e, f) => void (e === 'tool_used' ? seen : retried).push(f as any) })
  const client = new Client({ name, version: '1' }), [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  undo.push(() => client.close())
  return { client, seen, retried, server }
}

test('each tool an AI can call is on the list, by its own name and with nothing left as "other"', async () => {
  const { client, seen } = await mcp(async () => ({ items: [] }), 'claude-code')
  const { tools } = await client.listTools()
  expect(tools.length).toBeGreaterThan(20)
  for (const { name } of tools) {
    const u = toolUse(name, { op: 'link', network: 'slack' }, {})
    if (u) expect({ name, on: words('tool_used', 'tool').includes(u.tool) }).toEqual({ name, on: true })
  }
  for (const tool of Object.keys(TOOLS)) expect(words('tool_used', 'tool')).toContain(tool)
  await client.callTool({ name: 'waffles_inbox', arguments: { network: 'slack', unread_only: true } })
  expect(seen).toMatchObject([{ app: 'claude_code', tool: 'inbox', part: 'unread', source: 'slack', by: 'ai', result: 'ok' }])
})

test('a tool call is counted with its part and how it went, and nothing that was asked or answered', async () => {
  const { client, seen } = await mcp(async (m) => { if (m === 'send') throw Object.assign(new Error(SECRET), { code: 'no_chat' }); return { text: SECRET, items: [{ name: SECRET }] } })
  const call = (name: string, args: object) => client.callTool({ name: `waffles_${name}`, arguments: args as Record<string, unknown> })
  await call('inbox', { query: SECRET })
  await call('read', { chat: `wa:${SECRET}`, before: '2026-01-01' })
  await call('read', { chat: SECRET })
  await call('contacts', { who: SECRET })
  await call('send', { chat: SECRET, text: SECRET })
  await call('propose', { chat: 'sl:x', label: SECRET, action: 'Send', payload: { kind: 'link', url: SECRET } })
  await call('invite', { for: 'person', tier: 'close', name: SECRET })
  await call('invite', { take_back: SECRET }); await call('requests', {}); await call('requests', { id: SECRET, yes: true }); await call('account', { action: 'rename', name: SECRET })
  await call('settings', { action: 'change', changes: { chats: { network: 'telegram', connect: [SECRET] } } })
  expect(seen.map((f) => [f.tool, f.part, f.source, f.result])).toEqual([
    ['inbox', 'search', 'any', 'ok'], ['read', 'before', 'whatsapp', 'ok'], ['read', 'latest', 'other', 'ok'], ['contacts', 'person', 'waffles', 'ok'],
    ['send', 'new', 'waffles', 'no_chat'], ['propose', 'link', 'slack', 'ok'], ['invite', 'close', 'none', 'ok'],
    ['invite', 'take_back', 'none', 'ok'], ['requests', 'all', 'none', 'ok'], ['requests', 'yes', 'none', 'ok'], ['account', 'rename', 'none', 'ok'], ['settings', 'change_chats', 'telegram', 'ok'],
  ])
  expect(JSON.stringify(seen)).not.toMatch(/Rosa/)
  for (const f of seen) expect(onList('tool_used', { ...f, connection: 'current' })).toMatchObject({ ...f, at_least_ms: expect.any(Number) }) // all of it words of the list
})

test('why an invite was refused keeps its own word, for a tool and for the window', () => {
  for (const why of ['needs_confirm', 'choose_level', 'needs_person', 'own_email', 'bad_email', 'slow_down', 'already_connected']) {
    const refused = toolUse('waffles_invite', { tier: 'team' }, { isError: true, structuredContent: { error: { code: why } } })!
    expect(onList('tool_used', { ...refused, connection: 'current' })).toMatchObject({ result: why })
    expect(onList('window_failed', { doing: 'invite', why })).toMatchObject({ why })
  }
})

test('a calendar given to the agent, by an AI or typed as a command: that it was, and nothing of its link', () => {
  const said: unknown[] = []
  for (const link of ['https://calendar.google.com/calendar/ical/rosa%40example.com/private-0123/basic.ics', 'webcal://p12-caldav.icloud.com/published/2/Rosa', '/home/rosa/rosa.ics']) {
    for (const result of [{}, { isError: true, structuredContent: { error: { code: 'calendar_unreadable', message: link } } }]) said.push(onList('tool_used', { ...toolUse('waffles_settings', { action: 'change', changes: { calendar: link } }, result)!, connection: 'current' }))
    said.push(onList('command_used', commandUse(['settings', 'set', 'calendar', link], true, {}, true)!), onList('command_used', commandUse(['agent', link], true, {}, true)!), onList('window_failed', { doing: link, why: link }))
  }
  expect(said[0]).toMatchObject({ tool: 'settings', part: 'change_calendar', result: 'ok' })
  expect(said[1]).toMatchObject({ part: 'change_calendar', result: 'calendar_unreadable' })
  expect(JSON.stringify(said)).not.toMatch(/google|icloud|http|webcal|rosa|private|\.ics/i)
})

test('what the panel asks by itself is not use; opening it is', () => {
  expect(toolUse('waffles_sync', { since: 5, panel: 'k' }, {})).toBeNull()
  expect(toolUse('waffles_messages', { chat: 'wa:1', panel: 'k' }, {})).toBeNull()
  expect(toolUse('waffles_bridge', { op: 'status', panel: 'k' }, {})).toBeNull()
  expect(toolUse('waffles_sync', { since: 0, panel: 'k' }, {}, 'claude-ai')).toMatchObject({ tool: 'panel', by: 'panel', app: 'claude_desktop' })
  expect(toolUse('waffles_send_own', { chat: 'x', text: 'x', panel: 'k' }, {})).toMatchObject({ tool: 'send', by: 'panel' })
  expect(['Claude Code', 'claude-ai', 'codex-mcp-client', 'cursor-vscode', 'Visual Studio Code', SECRET].map(aiApp)).toEqual(['claude_code', 'claude_desktop', 'codex', 'cursor', 'copilot', 'other'])
})

test('a command: which, by whom, and not what was typed after it', () => {
  expect(commandUse(['slack', 'link'], true, {}, true)).toEqual({ command: 'slack', part: 'link', by: 'person', result: 'ok' })
  expect(commandUse(['invite', 'close'], false, { CLAUDECODE: '1' }, false)).toEqual({ command: 'invite', part: 'close', by: 'ai', result: 'failed' })
  expect(commandUse([], true, {}, false)).toEqual({ command: 'help', part: 'none', by: 'script', result: 'ok' })
  expect(onList('command_used', commandUse([SECRET, SECRET], false, {}, true)!)).toEqual({ command: 'other', part: 'other', by: 'person', result: 'failed' })
  for (const own of ['daemon', 'mcp', 'supervise', 'agent-mcp', '--version']) expect(commandUse([own], true, {}, true)).toBeNull()
  expect(commandUse(['service', 'restart'], true, { WAFFLES_APP: '1' }, false)).toBeNull()
})

test('the same thing many times is told once, with how often; what is not on the list is nothing', async () => {
  const told: [string, object][] = [], use = usage((e, f) => told.push([e, f]), 20)
  for (let i = 0; i < 7; i++) use.count('pressed', { place: 'window', what: 'invite', note: SECRET })
  use.count('pressed', { place: 'window', what: SECRET })
  use.count(SECRET, { what: SECRET })
  use.count('constructor')
  use.count('visit', { place: 'window', at_least_seconds: SECRET, at_least_presses: 1 })
  expect(told).toEqual([])
  await Bun.sleep(60)
  expect(told).toEqual([['pressed', { place: 'window', what: 'invite', at_least_times: 7 }]])
})

test('a source that stopped is told with the reason, once a day; one never connected or switched off is not', () => {
  const told: object[] = []; let day = '1'
  const t = troubles((_, f) => told.push(f), () => day), s = (x: Partial<BridgeStatus>) => ({ network: 'slack', status: 'linked', ...x }) as BridgeStatus
  const closed = s({ stalled: { code: 'slack_app_closed', message: SECRET } })
  t(closed); t(s({})); t(closed)
  t(s({ status: 'unlinked', reason: 'unlinked', error: { code: 'slack_offline', message: SECRET } }))
  t(s({ status: 'unlinked', reason: 'signed_out', error: { code: 'slack_signed_out', message: SECRET } }))
  day = '2'; t(closed)
  expect(told).toEqual([{ source: 'slack', why: 'slack_app_closed' }, { source: 'slack', why: 'slack_signed_out' }, { source: 'slack', why: 'slack_app_closed' }])
  expect([closed, s({}), s({ status: 'unlinked' }), s({ importing: { done: 1, total: 2 } })].map(sourceState)).toEqual(['app_closed', 'getting_messages', null, 'coming_in'])
})

type Said = { event: string; at?: number; [f: string]: unknown }
async function engine(signIn = true) {
  const fake = fakeServer(), home = mkdtempSync(join(tmpdir(), 'waffles-used-'))
  saveConfig(home, { server: fake.url, deviceName: 'friend-pc' })
  if (signIn) { fake.expectLogin({ id: 'u_friend', name: 'Friend' }); await login({ home, openUrl: () => {}, say: () => {}, intervalMs: 5 }) }
  const node: WafflesNode = await startNode({ home, bridges: { whatsapp: false }, openUrl: () => {}, usageMs: 20, usageDayMs: 20, loginPollMs: 20 })
  undo.push(async () => { await node.stop(); fake.stop(); rmSync(home, { recursive: true, force: true }) })
  return { node, fake, said: async () => { await Bun.sleep(120); return (((await node.call('status')) as { ended?: Said[] }).ended ?? []).map(({ at, since, ...x }) => x) } }
}

test('the engine: what the window, the AI and the day say, before the app holds it to the list', async () => {
  const { node, said } = await engine(), outside = { person: false }
  await node.call('used', { event: 'pressed', facts: { place: 'window', what: 'invite', chat: SECRET } }, outside)
  await node.call('used', { event: 'day', facts: { signed_in: 'no' } }, outside) // the engine's own to say
  await node.call('used', { event: SECRET, facts: SECRET }, outside)
  await node.call('invite', { tier: 'team', name: SECRET }).catch(() => {})
  await node.call('invite', { tier: 'close', email: 'rosa@example.com', by: 'terminal' }).catch(() => {})
  await node.call('invite', { tier: 'team', email: 'rosa@example.com' }, outside).catch(() => {}) // hasn't asked whether they are sure
  await node.call('invite', { name: SECRET }, outside).catch(() => {}) // hasn't asked how they know each other yet
  const got = await said()
  expect(got).toContainEqual({ event: 'pressed', place: 'window', what: 'invite', at_least_times: 1 })
  expect(got.filter((e) => e.event === 'day')).toEqual([{ event: 'day', signed_in: 'yes', agent: 'off', calendar: 'no', at_least_sources: 0, at_least_people: 0 }])
  expect(got.filter((e) => e.event === 'invite')).toMatchObject([{ kind: 'team', how: 'link', by: 'person' }, { kind: 'close', how: 'email', by: 'terminal' }])
  expect(JSON.stringify(got)).not.toMatch(/Rosa/)
})

test('signing in: from the first press until it is done, also when the press was in the window', async () => {
  const { node, fake, said } = await engine(false)
  fake.expectLogin({ id: 'u_friend', name: 'Friend' }, { manual: true })
  await node.call('sign_in', {})
  await node.call('used', { event: 'pressed', facts: { place: 'window', what: 'sign_in' } }, { person: false })
  await node.call('sign_in', { open: true })
  expect((await said()).filter((e) => e.event === 'stuck')).toEqual([])
  expect((await said()).find((e) => e.event === 'day')).toMatchObject({ signed_in: 'no' })
  fake.approveAll()
  for (let i = 0; i < 50 && !node.config.user; i++) await Bun.sleep(20)
  expect((await said()).filter((e) => e.event === 'stuck')).toMatchObject([{ on: 'sign_in', end: 'done', at_least_presses: 2 }])
})

test('an AI that finds nothing, and one that keeps trying: how often and why, not what it looked for', async () => {
  const { client, seen, retried, server } = await mcp(async (m, p) => {
    if (m === 'read') throw Object.assign(new Error(SECRET), { code: 'no_chat' })
    return m === 'inbox' ? { chats: p.query === 'found' ? [{ title: SECRET }] : [] } : m === 'person' ? { found: 0 } : { items: [1] }
  })
  const call = (name: string, args: object) => client.callTool({ name: `waffles_${name}`, arguments: args as Record<string, unknown> })
  await call('inbox', { query: SECRET }); await call('inbox', { query: 'Rosa' }); await call('inbox', { query: 'found' })
  await call('contacts', { who: SECRET }); await call('contacts', { query: 'x' }); await call('contacts', { query: 'x' }); await call('contacts', { query: 'y' })
  await call('read', { chat: SECRET }); await call('read', { chat: 'Rosa' })
  expect(seen.map((f) => f.found)).toEqual(['nothing', 'nothing', 'something', 'nothing', 'something', 'something', 'something', 'not_looking', 'not_looking'])
  server.flushRetries()
  expect(retried).toEqual([
    { app: 'claude_desktop', tool: 'contacts', why: 'nothing', ended: 'worked', at_least_calls: 3 },
    { app: 'claude_desktop', tool: 'inbox', why: 'nothing', ended: 'worked', at_least_calls: 3 },
    { app: 'claude_desktop', tool: 'read', why: 'failed', ended: 'failed', at_least_calls: 2 },
  ])
  for (const f of retried) expect(onList('ai_retried', f as Record<string, unknown>)).toEqual(f as Record<string, string>)
  expect(foundNothing('settings', { chats: [] })).toBe(false)
})

test('several calls at once, a pause, the panel and an invite that has to be asked about are no retries', () => {
  const told: object[] = [], r = retries((f) => told.push(f)), bad = { app: 'codex', tool: 'read', by: 'ai', result: 'offline', found: 'not_looking' }
  r.call(bad, {}, 0, 100); r.call(bad, {}, 10, 90); r.call(bad, {}, 20, 80)
  r.call(bad, {}, 100_000, 100_100)
  r.call({ ...bad, by: 'panel' }, {}, 100_200, 100_300)
  r.call({ ...bad, tool: 'invite', result: 'choose_level' }, {}, 1, 2); r.call({ ...bad, tool: 'invite', result: 'choose_level' }, {}, 3, 4)
  r.call({ ...bad, tool: 'requests', result: 'needs_confirm' }, {}, 1, 2); r.call({ ...bad, tool: 'requests', result: 'ok' }, {}, 3, 4)
  r.flush()
  expect(told).toEqual([])
})

test('about as long is told as one; and a connection from before an update says so', async () => {
  const told: object[] = [], use = usage((_, f) => told.push(f)), call = { app: 'codex', tool: 'read', part: 'latest', source: 'slack', by: 'ai', result: 'ok', found: 'something', connection: 'current' }
  for (const ms of [101, 150.5, 299]) use.count('tool_used', { ...call, at_least_ms: ms })
  use.flush()
  expect(told).toEqual([{ ...call, at_least_ms: 100, at_least_times: 3 }])
  const { node, said } = await engine(), facts = { ...call, at_least_ms: 5 }
  await node.call('used', { event: 'tool_used', facts, version: VERSION }, { person: false })
  await node.call('used', { event: 'tool_used', facts: { ...facts, tool: 'inbox' }, version: '0.0.1' }, { person: false })
  expect((await said()).filter((e) => e.event === 'tool_used').map((e) => [e.tool, e.connection])).toEqual([['read', 'current'], ['inbox', 'old']])
})
