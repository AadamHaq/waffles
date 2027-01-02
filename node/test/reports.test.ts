// What the desktop apps report while "Share usage data" is on: what is on the list (shared/reports.json), whoever asks
// and with whatever, and nothing at all while it is off. The switch says "Never your messages".
// Each app has its own code for it: win-app/Reports.cs, mac-app/Sources/Reports.swift and linux-app/waffles-app.py. All
// three get the same questions here, as they are, wherever there is a compiler for them (Swift: on a Mac).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import list from '../../shared/reports.json'
import type { BridgeStatus } from '../src/bridges'
import { endings } from '../src/ended'
import { login } from '../src/login'
import { startNode } from '../src/node'
import { saveConfig } from '../src/paths'
import { fakeServer } from './fake-server'
import { dts, fakeDesktopState, writeSlackDesktop } from './fake-slack-desktop'
import { fakeTelegram } from './fake-telegram'
import { fakeWhatsAppWindows, takeKey } from './fake-wa-windows'

const NODE = resolve(import.meta.dir, '..'), SHARED = resolve(NODE, '../shared/reports.json')
const events = Object.entries(list.events).map(([name, e]) => ({ name, facts: e.facts as Record<string, (string | number)[]> }))
type Ask = { share?: boolean; before?: true /* the switch is on from 0.3.0 */; seen?: true /* and now they have seen that it tells more */; elsewhere?: boolean; build?: unknown; system?: object; send?: string; facts?: object; status?: object; wait?: false
  post?: string /* from here on, reports really go out, to this address */; stall?: true /* or whoever takes them never answers */
  engine?: (null | [code: string, seconds: number, at: number])[] /* on Linux, look by look: null while the engine answers, else how it last ended */
  look?: number /* how often the app looks for an update, on WAFFLES_UPDATE_SERVER */
  window?: (string | number)[] /* what is wrong with the open window, second by second ('': nothing), or for how many seconds its thread hangs; then it is closed */ }
type Report = { to: string; line: string; body: { api_key: string; event: string; distinct_id: string; properties: Record<string, unknown> } }

// ── The three apps ───────────────────────────────────────────────────────
let work: string
beforeAll(() => { work = mkdtempSync(join(tmpdir(), 'waffles-reports-')) })
afterAll(() => rmSync(work, { recursive: true, force: true }))
const ran = (cmd: string[], env: Record<string, string> = {}) => {
  const r = Bun.spawnSync(cmd, { cwd: work, env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(`${cmd.join(' ')}\n${r.stdout}${r.stderr}`)
}
// A compiler is there when it answers, not merely when its name is found: Windows has a python3
// that only offers the Microsoft Store, and a dotnet without an SDK can't build.
const answers = (cmd: string[]) => {
  try { const r = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' }); return r.exitCode === 0 && r.stdout.toString().trim() !== '' } catch { return false }
}
type App = { system: string; compiler: string[]; watch?: true; build?: () => void; run: (id?: string) => string[] }
const APPS: Record<string, App> = {
  Linux: { system: 'linux', compiler: ['python3', '--version'], watch: true, run: () => ['python3', join(import.meta.dir, 'reports/linux.py'), join(NODE, 'linux-app/waffles-app.py')] },
  Windows: {
    system: 'windows', compiler: ['dotnet', '--list-sdks'],
    build: () => {
      const files = [join(NODE, 'win-app/Reports.cs'), join(NODE, 'win-app/Onboarding.cs'), join(import.meta.dir, 'reports/windows.cs'), join(work, 'win/look.cs')]
      mkdirSync(join(work, 'win'))
      // How it looks for updates: that class out of the app as it is, by another name (windows.cs has a stand-in for it).
      const all = readFileSync(join(NODE, 'win-app/Program.cs'), 'utf8'), looks = all.slice(all.indexOf('  sealed class Updater {'), all.indexOf('  sealed class App : ApplicationContext {'))
      writeFileSync(join(work, 'win/look.cs'), `${all.slice(0, all.indexOf('namespace Waffles')).replace(/^using (System\.Drawing|System\.Windows|Microsoft).*$/gm, '')}namespace Waffles {\n${looks.replaceAll('Updater', 'Looks')}}\n`)
      writeFileSync(join(work, 'win/reports.csproj'), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net$(BundledNETCoreAppTargetFrameworkVersion)</TargetFramework><UseAppHost>false</UseAppHost><EnableDefaultItems>false</EnableDefaultItems><Version>0.2.5</Version></PropertyGroup>
<ItemGroup><Compile Include="${files.join(';')}" /><EmbeddedResource Include="${SHARED}" LogicalName="reports.json" /></ItemGroup></Project>`)
      ran(['dotnet', 'build', 'win/reports.csproj', '-v', 'quiet', '-nologo', '-o', join(work, 'win/out'), '-p:UseSharedCompilation=false'], { DOTNET_CLI_HOME: work, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', MSBUILDDISABLENODEREUSE: '1' })
    },
    run: () => ['dotnet', join(work, 'win/out/reports.dll')],
  },
  Mac: {
    system: 'mac', compiler: ['swiftc', '--version'], watch: true,
    build: () => {
      for (const id of ['start', 'copy']) {
        // The app's own code looks for the list beside itself.
        mkdirSync(join(work, id)); writeFileSync(join(work, id, 'reports.json'), JSON.stringify({ ...list, id }))
        if (id === 'copy') copyFileSync(join(work, 'start/reports'), join(work, 'copy/reports'))
        else ran(['swiftc', '-swift-version', '5', '-parse-as-library', '-o', join(work, 'start/reports'), join(NODE, 'mac-app/Sources/Reports.swift'), join(import.meta.dir, 'reports/mac.swift')])
      }
    },
    run: (id = 'start') => [join(work, id, 'reports')],
  },
}

/** Start the app's reports in a home of its own, do these things in order, and see what would have left. */
const reported = async (app: App, asks: Ask[]) => (await start(app, asks)).reports
async function start(app: App, asks: Ask[], o: { home?: string; id?: string; env?: Record<string, string>; until?: Promise<unknown> } = {}): Promise<{ reports: Report[]; took: number[] }> {
  const home = o.home ?? mkdtempSync(join(work, 'home-'))
  mkdirSync(join(home, '.waffles'), { recursive: true }) // as the app finds it
  const p = Bun.spawn(app.run(o.id), { env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home /* the Mac's own word for it */, USERPROFILE: home /* and Windows', where Python's ~ is */, WAFFLES_HOME: join(home, '.waffles'), DOTNET_CLI_HOME: home, ...(o.id ? { REPORTS_ID: o.id } : {}), ...o.env }, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  p.stdin.write(asks.map((a) => `${JSON.stringify(a)}\n`).join(''))
  await o.until
  p.stdin.end()
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
  const lines = out.split(/\r?\n/).filter(Boolean), took = lines.filter((l) => l.startsWith('done ')).map((l) => Number(l.slice(5)))
  if (took.length !== asks.length) throw new Error(`it stopped halfway:\n${err}`)
  return { took, reports: lines.filter((l) => !l.startsWith('done ')).map((line) => { const [to, body] = line.split('\t'); return { to, line, body: JSON.parse(body) } }) }
}

// ── What must never get out ──────────────────────────────────────────────
const SECRETS = [
  'Rosa Delgado', 'are you coming on Sunday, Rosa?', 'C:\\Users\\Rosa\\.waffles\\daemon.log', '/home/rosa/.waffles/node.db', 'rosa.delgado@example.com',
  '+44 7700 900123', '447700900123', 'https://example.com/i/rosa?code=WAF-ROSA', '12 Rosa Street', '家族 Rosa 👋', 'xoxp-rosa',
]
const LEAK = /rosa|sunday|7700|900123|example|家族|xoxp/i
// Every way somebody could try to get a text through a place where a word or a number belongs.
const attempts = (can: (string | number)[]): unknown[] => [
  ...SECRETS, 447700900123, -447700900123, 1e308, null, true, [SECRETS[0]], { [SECRETS[0]]: SECRETS[1] },
  `${can[0]} ${SECRETS[0]}`, `${SECRETS[0]}\n${can[0]}`, `${can[0]}\n`, String(can[0]).toUpperCase() + SECRETS[4],
]
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** All that a report may be: this event's own facts with values of the list, and beside them only what the app says of itself. */
function onTheList(r: Report) {
  expect(r.line).not.toMatch(LEAK)
  expect(r.to).toBe(list.to)
  expect(Object.keys(r.body).sort()).toEqual(['api_key', 'distinct_id', 'event', 'properties'])
  expect(r.body.api_key).toBe(list.key)
  expect(r.body.distinct_id).toMatch(ID)
  const e = events.find((x) => x.name === r.body.event)
  expect(e).toBeDefined()
  const { $process_person_profile, $geoip_disable, version, build, system, system_version, linux, ...facts } = r.body.properties
  expect([$process_person_profile, $geoip_disable]).toEqual([false, true])
  expect(version).toMatch(/^(\d+\.\d+\.\d+|unknown)$/)
  expect(build).toMatch(/^(20\d{10}|unknown)$/)
  expect(system).toMatch(/^(windows|mac|linux)$/)
  expect(system_version).toMatch(/^(\d+(\.\d+){0,2}|unknown)$/)
  if (system === 'linux') expect(list.linux).toContain(linux as string); else expect(linux).toBeUndefined()
  expect(Object.keys(facts).sort()).toEqual(Object.keys(e!.facts).sort())
  for (const [fact, value] of Object.entries(facts)) expect(e!.facts[fact]).toContain(value as string)
}

for (const [name, app] of Object.entries(APPS)) describe.skipIf(!answers(app.compiler))(`the ${name} app's reports`, () => {
  beforeAll(() => app.build?.(), 180_000)
  const all = (send: string, facts: object = {}): Ask => ({ send, facts })
  const plain = events.map((e) => all(e.name, Object.fromEntries(Object.entries(e.facts).map(([f, can]) => [f, can[0]]))))

  test('with the switch on: the event, its facts, the version, the build and the system', async () => {
    const got = await reported(app, [{ share: true }, ...plain])
    got.forEach(onTheList)
    expect(got.map((r) => r.body.event)).toEqual(events.map((e) => e.name))
    expect(new Set(got.map((r) => r.body.distinct_id)).size).toBe(1)
    const stuck = got.find((r) => r.body.event === 'window_stuck')!.body.properties
    expect(stuck).toMatchObject({ how: 'starting', at_least_seconds: 5, version: '0.2.5', build: '202612250600', system: app.system })
    expect(stuck.system_version).toMatch(/^\d/)
  })

  test('this copy of the app keeps one ID; with "start" in the list it is new at each start', async () => {
    const twice = async (id?: string) => {
      const home = mkdtempSync(join(work, 'home-')), one = async () => { const [r] = (await start(app, [{ share: true }, plain[0]], { home, id })).reports; onTheList(r); return r.body.distinct_id }
      return [await one(), await one(), join(home, '.waffles/usage-id')]
    }
    const [a, b, file] = await twice('start')
    expect(b).not.toBe(a)
    expect(existsSync(file)).toBe(false)
    const [c, d, kept] = await twice('copy')
    expect(d).toBe(c)
    // Whatever else is in that file never goes out.
    writeFileSync(kept, SECRETS[0])
    const [r] = (await start(app, [{ share: true }, plain[0]], { home: join(kept, '../..'), id: 'copy' })).reports
    onTheList(r)
    expect(r.body.distinct_id).not.toBe(c)
    // Where it can't be kept, each start has one all the same.
    rmSync(kept); mkdirSync(kept)
    const all = (await start(app, [{ share: true }, plain[0], plain[1]], { home: join(kept, '../..'), id: 'copy' })).reports
    all.forEach(onTheList)
    expect(all.map((x) => x.body.distinct_id)).toEqual([all[0].body.distinct_id, all[0].body.distinct_id])
  })

  test('nothing goes along with a report that says something about the person, such as their language', async () => {
    const sent = Promise.withResolvers<Headers>()
    const site = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch(q) { sent.resolve(q.headers); return new Response('{}') } })
    try {
      await start(app, [{ share: true }, { post: String(site.url) }, plain[0]], { until: sent.promise })
      const along = [...(await sent.promise)].filter(([k]) => !/^(host|connection|content-type|content-length)$/.test(k)).map((h) => h.join(': '))
      expect(along.filter((h) => !/^(accept: \*\/\*|accept-encoding: [a-z, ]+|accept-language: \*|user-agent: Waffles-(Mac|Linux))$/.test(h))).toEqual([])
    } finally { site.stop(true) }
  })

  // Looked for a minute after each start and every six hours. With "Update automatically" off it waits to be put in.
  // (The Mac's looks for no other while one waits.)
  test.skipIf(name === 'Mac')('a new version is told once, however often it is found, also after the next start', async () => {
    const home = mkdtempSync(join(work, 'home-')), dir = join(home, '.waffles')
    mkdirSync(join(dir, 'bin'), { recursive: true })
    for (const f of ['bin/waffles', 'bin/waffles-app']) writeFileSync(join(dir, f), 'the one that is here')
    writeFileSync(join(dir, 'app-settings.json'), '{"autoUpdate":false}')
    writeFileSync(join(dir, 'installed.json'), JSON.stringify({ build: 202612250600, setupSha256: 'x' }))
    let build = 202612260100
    const site = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch(q) {
      const path = new URL(q.url).pathname
      if (!path.endsWith('.json')) return new Response('the new one')
      const file = { file: 'the-new-one', sha256: new Bun.CryptoHasher('sha256').update('the new one').digest('hex') }
      return Response.json({ version: '0.2.6', build, setup: file, x64: file, arm64: file, app: file })
    } })
    const looks = async () => (await start(app, [{ share: true }, { look: 2 }], { home, env: { WAFFLES_UPDATE_SERVER: String(site.url) } })).reports.map((r) => r.body.event)
    try {
      expect({ first: await looks(), next: await looks() }).toEqual({ first: ['update_found'], next: [] })
      build = 202612270100
      expect(await looks()).toEqual(['update_found'])
    } finally { site.stop(true) }
  }, 60_000)

  test('nothing waits for a report, also when nobody takes them', async () => {
    const { took } = await start(app, [{ share: true }, { stall: true }, ...Array.from({ length: 40 }, () => ({ ...all('page_ended', { why: 'crashed' }), wait: false as const }))])
    expect(Math.max(...took.slice(2))).toBeLessThan(100)
  })

  test('with the switch off, never switched, or in another home: nothing', async () => {
    expect(await reported(app, plain)).toEqual([])
    expect(await reported(app, [{ share: true }, { share: false }, ...plain, { status: { ended: [{ at: 9e15, event: 'connect', source: 'whatsapp', result: 'linked', at_least_seconds: 1 }] } }])).toEqual([])
    expect(await reported(app, [{ share: true }, { elsewhere: true }, ...plain])).toEqual([])
  })

  // On Linux 0.3.0 had no such switch.
  test.skipIf(name === 'Linux')('who had it on in 0.3.0 tells what 0.3.0 told, until they have seen that it is more', async () => {
    const at = Date.now() + 60_000, used = (n: number, since: number) => ({ at: at + n, event: 'pressed', place: 'window', what: 'invite', at_least_times: 1, since })
    const old = ['windows_setup_completed', 'mac_setup_completed', 'windows_app_started', 'mac_app_started', 'windows_overlay_toggled', 'mac_overlay_toggled']
    const lots = [plain.slice(0, 40), plain.slice(40)]
    const got = await reported(app, [{ before: true }, ...lots.flat(), { status: { ended: [used(1, at)] } }, { seen: true }, all('update_found'), { status: { ended: [used(2, 1000), used(3, at)] } }])
    const before = got.slice(0, -2), after = got.slice(-2)
    expect(before.map((r) => r.body.event).sort()).toEqual([...old].sort())
    for (const r of before) expect(r.body.properties).toEqual({ $process_person_profile: false, $geoip_disable: true, version: '0.2.5' })
    expect(after.map((r) => r.body.event)).toEqual(['update_found', 'pressed'])
    after.forEach(onTheList)
    expect(before[0].body.distinct_id).toMatch(ID)
    expect(after[0].body.distinct_id).not.toBe(before[0].body.distinct_id) // nothing ties the two
    expect(new Set(got.map((r) => r.body.distinct_id)).size).toBe(2)
  })

  test('what was counted from before the switch was on stays here', async () => {
    const at = Date.now() + 60_000, used = (n: number, since?: number) => ({ at: at + n, event: 'pressed', place: 'window', what: 'invite', at_least_times: n, ...(since ? { since } : {}) })
    const got = await reported(app, [{ share: false }, { share: true }, { status: { ended: [used(1, 1000), used(2, at), used(3)] } }])
    // The tests' stand-in for the Mac's settings puts its switch on by another way.
    expect(got.map((r) => r.body.properties.at_least_times)).toEqual(name === 'Mac' ? [1, 2, 3] : [2, 3])
  })

  test('no text gets out, wherever it is put', async () => {
    let tried = 0
    const got = (await Promise.all(events.flatMap((e) => Object.entries(e.facts).flatMap(([fact, can]) => {
      const good = Object.fromEntries(Object.entries(e.facts).map(([f, c]) => [f, c.at(-1)!]))
      const asks = attempts(can).map((v) => all(e.name, { ...good, [fact]: v }))
      tried += asks.length
      // Twenty of each event is the most the app sends in one go: each lot its own start.
      return [asks.slice(0, 15), asks.slice(15)].map((lot) => reported(app, [{ share: true }, ...lot]))
    })))).flat()
    got.forEach(onTheList)
    expect(tried).toBeGreaterThan(250)
    expect(got.length).toBeGreaterThan(80) // a word it does not know goes out as "other"
    // Beside the facts, in the names, and in what the app says of itself.
    const beside = await reported(app, [
      { share: true },
      ...SECRETS.map((s) => all(s, { step: 'done' })),
      ...SECRETS.map((s) => all('setup_step', { step: 'done', [s]: s, note: s, event: s, distinct_id: s, version: s, build: s, system: s, linux: s, $set: { name: s }, $current_url: s })),
      { status: { ended: SECRETS.map((s, i) => ({ at: 9e15 + i, event: s, source: s, result: s })) } },
      { status: { ended: SECRETS.map((s, i) => ({ at: 9e15 + 100 + i, event: 'connect', source: 'whatsapp', result: s, at_least_seconds: 3, message: s })) } },
      ...[...SECRETS, 447700900123, '447700900123', '202613320600', '202612250600 Rosa'].flatMap((s) => [{ build: s, system: { ID: s, VERSION_ID: s, NAME: s, PRETTY_NAME: s } }, all('update_found')]),
    ])
    beside.forEach(onTheList)
    expect(beside.map((r) => r.body.event)).toEqual([...SECRETS.map(() => 'setup_step'), ...SECRETS.map(() => 'connect'), ...Array(SECRETS.length + 4).fill('update_found')])
    expect(new Set(beside.filter((r) => r.body.event === 'connect').map((r) => r.body.properties.result))).toEqual(new Set(['other']))
    expect(new Set(beside.filter((r) => r.body.event === 'update_found').slice(0, -2).map((r) => r.body.properties.build))).toEqual(new Set(['unknown']))
  })

  test('a number goes out as the highest of the list that it reached; under the first, nothing does', async () => {
    const stuck = async (...seconds: number[]) => (await reported(app, [{ share: true }, ...seconds.map((s) => all('window_stuck', { how: 'page', at_least_seconds: s }))])).map((r) => r.body.properties.at_least_seconds)
    expect(await stuck(0, 4.9, 5, 14.99, 15, 40.2, 60, 86_400)).toEqual([5, 5, 15, 15, 60, 60])
  })

  test('what goes wrong over and over says so twenty times', async () => {
    const got = await reported(app, [{ share: true }, ...Array.from({ length: 50 }, () => all('page_ended', { why: 'crashed' })), all('update_found')])
    expect(got.map((r) => r.body.event)).toEqual([...Array(20).fill('page_ended'), 'update_found'])
  })

  // The Windows app's needs Windows' own clock.
  test.skipIf(!app.watch)('a window that is stuck for more than five seconds is told once, with what was wrong the longest', async () => {
    const s = (what: string, n: number) => Array<string>(n).fill(what)
    const told = async (...window: (string | number)[]) => (await reported(app, [{ share: true }, { window }])).map((r) => r.body.properties).map(({ how, at_least_seconds }) => [how, at_least_seconds])
    const [waited, brief, hung, both, closed] = await Promise.all([told('', ...s('starting', 7), ''), told(...s('blank', 3), ''), told('', 7, ''), told('page', ...s('blank', 7), '', ''), told(...s('page', 7))])
    expect(waited).toEqual([['starting', 5]])
    expect(brief).toEqual([])
    expect(hung).toEqual([['app', 5]])
    expect(both).toEqual([['blank', 5]])
    expect(closed).toEqual([['page', 5]]) // the person gave up
  }, 30_000)

  test("what the engine says has ended is told once, and not what ended before the app started", async () => {
    const at = Date.now() + 60_000, connect = (n: number, result: string) => ({ at: at + n, event: 'connect', source: 'discord', result, at_least_seconds: 12.4 })
    const got = await reported(app, [{ share: true }, { status: { ended: [{ ...connect(0, 'linked'), at: 5 }, connect(1, 'discord_not_found')] } }, { status: { ended: [connect(1, 'discord_not_found'), connect(2, 'linked')] } }, { status: {} }])
    expect(got.map((r) => r.body.properties)).toMatchObject([{ source: 'discord', result: 'discord_not_found', at_least_seconds: 10 }, { source: 'discord', result: 'linked', at_least_seconds: 10 }])
  })
})

// systemd tries an engine whose file is gone again and again (the Windows app does so itself: windows-engine.test.ts).
test.skipIf(!answers(APPS.Linux.compiler))('on Linux, an engine that is missing is told once for as long as it lasts, and one that ends each time', async () => {
  const told = async (...engine: Ask['engine'] & {}) => (await reported(APPS.Linux, [{ share: true }, { engine }])).map(({ body: { event, properties: p } }) => [event, p.code, p.times])
  expect(await told(['missing', 0, 1], ['missing', 0, 2], ['missing', 0, 2], ['missing', 0, 3], ['missing', 0, 4])).toEqual([['engine_ended', 'missing', 1]])
  // It is back, and then gone again; and what ends for another reason meanwhile is news.
  expect(await told(['missing', 0, 1], ['missing', 0, 2], null, ['missing', 0, 3], ['missing', 0, 4], ['1', 2, 5], ['1', 2, 6], ['missing', 0, 7]))
    .toEqual([['engine_ended', 'missing', 1], ['engine_ended', 'missing', 2], ['engine_ended', '1', 3], ['engine_ended', '1', 3], ['engine_ended', 'missing', 3]])
}, 60_000)

// ── The window ───────────────────────────────────────────────────────────
// What the page puts into the window (ui/src/ui.js): a frame, and in it, once the engine has answered, the chats; or the
// page that asks to sign in.
const { gateHTML, SKELETON } = await (async () => {
  const had = globalThis.location
  globalThis.location ??= { search: '' } as Location
  try { return await import('../../ui/src/ui.js') } finally { if (!had) delete (globalThis as { location?: Location }).location }
})()
const inPage = (html: string) => `<div id="waffles">${html}</div>`
const SIGN_IN = inPage(gateHTML({ code: 'not_signed_in', data: { url: 'https://example.org/link?code=DEMO-1234' } }))

test('each app asks its page for more than an empty frame, and the page that asks to sign in has it', () => {
  for (const app of ['win-app/Program.cs', 'mac-app/Sources/Window.swift', 'linux-app/waffles-app.py']) {
    const [, asked] = /!!document\.querySelector\('([^']+)'\)/.exec(readFileSync(join(NODE, app), 'utf8'))!
    const has = (html: string) => { let it = false; for (const part of asked.split(', ')) new HTMLRewriter().on(part, { element() { it = true } }).transform(html); return it }
    const chats = SKELETON.replace('<div class="rows">', '<div class="rows"><p class="empty">No chats yet</p>')
    expect({ app, nothing: has(inPage('')), frame: has(inPage(SKELETON)), chats: has(inPage(chats)), signIn: has(SIGN_IN) }).toEqual({ app, nothing: false, frame: false, chats: true, signIn: true })
  }
})

// The Mac app's own window (mac-app/Sources/Window.swift), off the screen. The other two apps' were tried on real computers.
test.skipIf(!Bun.which('swiftc'))('on a Mac, a page that shows something is no blank window, also before anybody signs in', async () => {
  const dir = join(work, 'window'), src = join(NODE, 'mac-app/Sources')
  mkdirSync(dir)
  copyFileSync(SHARED, join(dir, 'reports.json'))
  ran(['swiftc', '-swift-version', '5', '-parse-as-library', '-suppress-warnings', '-o', join(dir, 'window'), join(import.meta.dir, 'reports/mac-window.swift'), ...readdirSync(src).filter((f) => f !== 'main.swift').map((f) => join(src, f))])
  const pages: Record<string, string> = { signIn: SIGN_IN, frame: inPage(SKELETON), late: SIGN_IN, hangs: `${SIGN_IN}<script>setTimeout(() => { for (const t = Date.now(); Date.now() - t < 8000;); }, 1000)</script>` }
  const site = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(q) {
    const page = new URL(q.url).pathname.slice(1)
    if (page === 'late') await Bun.sleep(7000)
    return new Response(pages[page], { headers: { 'content-type': 'text/html' } })
  } })
  const told = async (page: string) => {
    const p = Bun.spawn([join(dir, 'window'), `${site.url}${page}`, '11'], { env: { HOME: dir, CFFIXED_USER_HOME: dir }, stdout: 'pipe', stderr: 'ignore' })
    return (await new Response(p.stdout).text()).split('\n').filter(Boolean).map((l) => JSON.parse(l)).map(({ event, properties: { how, at_least_seconds } }) => [event, how, at_least_seconds])
  }
  try {
    const [signIn, frame, late, hangs] = await Promise.all(['signIn', 'frame', 'late', 'hangs'].map(told))
    expect({ signIn, frame, late, hangs }).toEqual({ signIn: [], frame: [['window_stuck', 'blank', 5]], late: [['window_stuck', 'blank', 5]], hangs: [['window_stuck', 'page', 5]] })
  } finally { site.stop(true) }
}, 180_000)

// ── The list ─────────────────────────────────────────────────────────────
describe('the list of what can be reported', () => {
  test('is words and rising numbers, and nothing else', () => {
    for (const { name, facts } of events) for (const [fact, can] of [[name, ['x']], ...Object.entries(facts)] as [string, (string | number)[]][]) {
      expect(fact).toMatch(/^[a-z][a-z_]*$/)
      expect(can.length).toBeGreaterThan(0)
      if (typeof can[0] === 'number') expect(can).toEqual([...new Set(can as number[])].sort((a, b) => a - b))
      else for (const w of can) expect(w).toMatch(/^[a-z0-9_]{1,32}$/)
      if (can.includes('other')) expect(can.at(-1)).toBe('other')
    }
  })

  test('every reason a source can stop for is in it', () => {
    for (const code of ['wa_app_closed', 'wa_quiet', 'slack_reconnecting', 'teams_throttled', 'mail_signed_out', ...list.events.connect.facts.result.filter((c) => /^(wa|slack|teams|discord|telegram)_/.test(c))]) expect(list.events.source_trouble.facts.why).toContain(code)
  })

  test('has every way that connecting a source can end', () => {
    // What a source says while it is on, or on the way there, not how connecting it ended.
    const WHILE_ON = /_app_closed$|^telegram_wrong_password$|^wa_(quiet|port_open|key_changed)$|^slack_(reconnecting|desktop_gone)$|^teams_throttled$|^mail_signed_out$/
    const src = join(NODE, 'src'), files = [...readdirSync(join(src, 'bridges'), { recursive: true }).map((f) => `bridges/${f}`), ...readdirSync(join(src, 'lib')).filter((f) => f.startsWith('wa-')).map((f) => `lib/${f}`), 'mac.ts'].filter((f) => f.endsWith('.ts'))
    const codes = new Set(files.flatMap((f) => [...readFileSync(join(src, f), 'utf8').matchAll(/'((?:wa|slack|teams|discord|telegram|gmail|mail|imessage)_[a-z_]+)'/g)].map((m) => m[1])))
    expect(codes.size).toBeGreaterThan(60)
    expect([...codes].filter((c) => !WHILE_ON.test(c) && !list.events.connect.facts.result.includes(c))).toEqual([])
  })

  test('is in the Mac app, with everything else that app looks for in itself', () => {
    const app = join(NODE, 'mac-app'), code = readdirSync(join(app, 'Sources')).map((f) => readFileSync(join(app, 'Sources', f), 'utf8')).join('\n')
    const wanted = [...code.matchAll(/url\(forResource: "([^"]+)", withExtension: "([^"]+)"/g)].map((m) => `${m[1]}.${m[2]}`)
    const put = readFileSync(join(app, 'build.sh'), 'utf8').split('\n').filter((l) => /^ +(cp|printf) .*\$APP\/Contents\/Resources\//.test(l)).join('\n')
    expect(wanted).toContain('reports.json')
    expect(wanted.filter((f) => !put.includes(f))).toEqual([])
  })

  test('has one way out in each app', () => {
    // Nothing else in the apps knows where reports go: the address and the key are in the list.
    const files = readdirSync(NODE, { recursive: true }).map(String).filter((f) => /^(win-app|mac-app|linux-app|src)\b.*\.(cs|swift|py|ts)$/.test(f))
    expect(files.length).toBeGreaterThan(50)
    expect(files.filter((f) => /posthog|phc_/i.test(readFileSync(join(NODE, f), 'utf8')))).toEqual([])
  })
})

// ── What the engine tells the app ────────────────────────────────────────
describe('what has ended in the engine', () => {
  const st = (network: BridgeStatus['network'], s: Partial<BridgeStatus>) => ({ network, status: 'unlinked', ...s }) as BridgeStatus
  const setUp = () => { let t = 1_000_000; const e = endings(() => t); return { e, wait: (s: number) => { t += s * 1000 }, said: () => e.list.map(({ at, ...x }) => x) } }

  test('a source that was on before is no news; one that switches itself on is', () => {
    const { e, wait, said } = setUp()
    e.status(st('slack', { status: 'linked', imported: { at: 1, messages: 9, chats: 1 } }), true)
    e.status(st('slack', { status: 'linked', imported: { at: 1, messages: 9, chats: 1 }, connected: true }))
    expect(said()).toEqual([])
    e.status(st('whatsapp', { status: 'linked' }))
    wait(70)
    e.status(st('whatsapp', { status: 'linked', importing: { done: 1, total: 2 } }))
    e.status(st('whatsapp', { status: 'linked', imported: { at: 2, messages: 93_413, chats: 40 } }))
    e.status(st('whatsapp', { status: 'linked', imported: { at: 3, messages: 95_000, chats: 40 } })) // read again: not the first
    expect(said()).toEqual([
      { event: 'connect', source: 'whatsapp', result: 'linked', at_least_seconds: 0 },
      { event: 'first_import', source: 'whatsapp', at_least_messages: 93_413, at_least_seconds: 70 },
    ])
  })

  test('signing in on the web ends when the person is done there, or gives up', () => {
    const { e, wait, said } = setUp()
    for (const end of [{ status: 'unlinked', error: { code: 'teams_cancelled', message: 'Rosa cancelled' } }, { status: 'linked' }] as Partial<BridgeStatus>[]) {
      e.connect.start('teams')
      e.status(st('teams', { status: 'linking' }))
      e.connect.signIn('teams')
      wait(45)
      e.status(st('teams', { status: 'linking' }))
      e.status(st('teams', end))
    }
    expect(said()).toEqual([{ event: 'connect', source: 'teams', result: 'teams_cancelled', at_least_seconds: 45 }, { event: 'connect', source: 'teams', result: 'linked', at_least_seconds: 45 }])
  })

  // An engine with somebody signed in, and what it says has ended.
  async function engine(bridges: object) {
    const fake = fakeServer(), home = mkdtempSync(join(tmpdir(), 'waffles-ended-'))
    saveConfig(home, { server: fake.url, deviceName: 'friend-pc' })
    fake.expectLogin({ id: 'u_friend', name: 'Friend' })
    await login({ home, openUrl: () => {}, say: () => {}, intervalMs: 5 })
    const node = await startNode({ home, readingMs: 50, bridges: { whatsapp: false, ...bridges } })
    return {
      status: async (network: string) => ((await node.call('status')) as { bridges: Record<string, object> }).bridges[network],
      ended: async () => ((await node.call('status')) as { ended?: { event: string; result?: string; at_least_seconds: number }[] }).ended ?? [],
      link: (network: string, more = {}) => node.call('bridge', { op: 'link', network, ...more }),
      call: (method: string, params: Record<string, unknown>) => node.call(method, params),
      stop: async () => { await node.stop(); fake.stop(); rmSync(home, { recursive: true, force: true }) },
    }
  }

  test('Slack read from its app on this computer: that it is connected, and what came in the first time', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'waffles-ended-slack-')), d = fakeDesktopState()
    d.state.members = { UME: { id: 'UME', name: 'me', real_name: 'Me Myself' }, UANA: { id: 'UANA', name: 'ana', real_name: 'Ana Lima' } }
    d.state.channels = { DANA: { id: 'DANA', is_im: true, user: 'UANA' } }
    for (let i = 0; i < 3; i++) d.msg('DANA', { user: 'UANA', text: `hello ${i}`, ts: dts(3600 - i) })
    writeSlackDesktop(dir, d.state)
    const e = await engine({ slack: { desktopDir: dir, desktopPollMs: 15, desktopMinGapMs: 0, appRunning: () => true } })
    try {
      await e.link('slack')
      for (let i = 0; i < 100 && (await e.ended()).length < 2; i++) await Bun.sleep(20)
      expect(await e.ended()).toMatchObject([{ event: 'connect', source: 'slack', result: 'linked' }, { event: 'first_import', source: 'slack', at_least_messages: 3 }])
    } finally { await e.stop() }
  })

  test('Telegram: a try goes from Connect to the last thing typed, or to the card being closed; and what came in counts from its first chat', async () => {
    const tg = fakeTelegram()
    tg.chat({ id: 111, title: 'Mum' })
    for (const text of ['hello', 'are you there?']) tg.message(111, text)
    const e = await engine({ telegram: { api: () => tg.api(), pauseMs: 1 } })
    const at = async (n: number) => { for (let i = 0; i < 200 && (await e.ended()).length < n; i++) await Bun.sleep(10); return (await e.ended()).slice(n - 1) }
    try {
      // Closed, with a code that was not scanned.
      await e.link('telegram')
      await e.call('bridge', { op: 'unlink', network: 'telegram' })
      expect(await at(1)).toMatchObject([{ event: 'connect', source: 'telegram', result: 'telegram_cancelled' }])
      // Scanned, and the two-step password typed half a second later: one try.
      tg.twoStep('hunter2')
      await e.link('telegram')
      tg.scan()
      await Bun.sleep(500)
      await e.link('telegram', { password: 'hunter2' })
      const [linked] = await at(2)
      expect(linked).toMatchObject({ event: 'connect', source: 'telegram', result: 'linked' })
      expect(linked.at_least_seconds).toBeGreaterThan(0.45)
      // Nothing comes in before a chat is chosen.
      await Bun.sleep(500)
      expect(await e.ended()).toHaveLength(2)
      await e.call('settings', { action: 'change', changes: { chats: { network: 'telegram', connect: ['Mum'] } }, confirm: true })
      const [came] = await at(3)
      expect(came).toMatchObject({ event: 'first_import', source: 'telegram', at_least_messages: 2 })
      expect(came.at_least_seconds).toBeLessThan(0.45)
    } finally { await e.stop() }
  })

  test('on a Mac, WhatsApp connects itself: told when that fails, and not when Waffles is kept from trying', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'waffles-ended-wa-')), local = { dataDir, openApp: async () => {} }
    writeFileSync(join(dataDir, 'ChatStorage.sqlite'), 'not a database')
    const kept = await engine({ platform: 'darwin', whatsapp: { local: { ...local, blocked: { code: 'wa_needs_access', message: 'waiting for you' } } } })
    const fails = await engine({ platform: 'darwin', whatsapp: { local } })
    try {
      expect(await fails.ended()).toMatchObject([{ event: 'connect', source: 'whatsapp', result: 'wa_db_unreadable' }])
      expect(await kept.ended()).toEqual([])
      await expect(kept.link('whatsapp')).rejects.toThrow('waiting for you') // somebody pressed Connect
      expect(await kept.ended()).toMatchObject([{ event: 'connect', source: 'whatsapp', result: 'wa_needs_access' }])
    } finally { await kept.stop(); await fails.stop() }
  })

  test('connecting WhatsApp: how it failed, then that it worked, then how much came in; never a word of why', async () => {
    const wa = fakeWhatsAppWindows(mkdtempSync(join(tmpdir(), 'waffles-ended-wa-')))
    let works = false
    const key = async () => { if (works) return takeKey(); throw Object.assign(new Error(`${wa.dir} wouldn't close`), { code: 'wa_capture_still_running' }) }
    const { ended, link, stop } = await engine({ platform: 'win32', whatsapp: { mode: 'local', local: { dataDir: wa.dir, pollMs: 20, takeKey: key } } })
    try {
      expect(await ended()).toEqual([])
      await expect(link('whatsapp')).rejects.toThrow("wouldn't close")
      expect(await ended()).toMatchObject([{ event: 'connect', source: 'whatsapp', result: 'wa_capture_still_running' }])
      works = true
      await link('whatsapp')
      for (let i = 0; i < 200 && (await ended()).length < 3; i++) await Bun.sleep(20)
      const all = await ended()
      expect(all).toMatchObject([{ result: 'wa_capture_still_running' }, { event: 'connect', source: 'whatsapp', result: 'linked' }, { event: 'first_import', source: 'whatsapp', at_least_messages: 6 }])
      expect(Object.keys(Object.assign({}, ...all)).sort()).toEqual(['at', 'at_least_messages', 'at_least_seconds', 'event', 'result', 'source'])
      // Asked for what is on already: only a look.
      await link('whatsapp')
      expect(await ended()).toHaveLength(3)
    } finally { await stop() }
  })
})
