// When an iCalendar file (RFC 5545) says its owner is busy, between two moments.
// Only times come out: never a title, a place or a person.
//
// Repeating events are worked out for the window asked about and no further, in
// their own time zone, so a 9:00 in New York stays 9:00 there across a clock change.
// Where a file is unclear, the answer leans to busy. What can't be worked out at all
// is counted (`unsure`), so whoever reads the times can say they aren't certain.

import { WINDOWS_ZONES } from './windows-zones'

export type Busy = { start: number; end: number }
export type Calendar = { busy: Busy[]; unsure: number }

const HOUR = 3600_000
const DAY = 24 * HOUR
const NEAR = 2 * DAY // more than any clock on Earth is from any other

// A clock reading, kept as the UTC time that would read the same. The sums are done
// on these; a zone turns one into a real moment.
type Wall = number
type Zone = { utc(w: Wall): number; wall(t: number): Wall }
type Time = { wall: Wall; zone: Zone; date: boolean; floating: boolean }

// ── Lines and components ────────────────────────────────────────────────
type Prop = { name: string; params: Record<string, string>; value: string }
type Part = { type: string; props: Prop[]; parts: Part[] }

function parseLine(line: string): Prop | null {
  // The value starts at the first colon outside quotes: TZID="(UTC+00:00) London" has one inside.
  const m = line.match(/^([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/s)
  if (!m) return null
  const params: Record<string, string> = {}
  for (const p of m[2]!.match(/;(?:"[^"]*"|[^";])*/g) || []) {
    const i = p.indexOf('=')
    if (i > 0) params[p.slice(1, i).toUpperCase()] = p.slice(i + 1).replace(/"/g, '').trim()
  }
  return { name: m[1]!.toUpperCase(), params, value: m[3]!.trim() }
}

const WANTED = /^(DTSTART|DTEND|DURATION|RRULE|RDATE|EXDATE|RECURRENCE-ID|UID|TRANSP|STATUS|TZID|TZOFFSETFROM|TZOFFSETTO|FREEBUSY|X-MICROSOFT-CDO-BUSYSTATUS)[;:]/i

function components(text: string): { root: Part; cut: boolean } {
  const root: Part = { type: '', props: [], parts: [] }
  const open = [root]
  let cut = false
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r\n|\n|\r/)) {
    const edge = line.match(/^(BEGIN|END):\s*([\w-]+)\s*$/i)
    if (edge) {
      const type = edge[2]!.toUpperCase()
      if (edge[1]!.toUpperCase() === 'BEGIN') {
        const part: Part = { type, props: [], parts: [] }
        open.at(-1)!.parts.push(part)
        open.push(part)
        if (open.length > 20) throw new Error('not a calendar')
      } else {
        const i = open.findLastIndex((p) => p.type === type)
        if (i !== open.length - 1) cut = true
        if (i > 0) open.length = i
      }
    } else if (WANTED.test(line)) {
      const p = parseLine(line)
      if (p) open.at(-1)!.props.push(p)
      else cut = true
    }
  }
  return { root, cut: cut || open.length > 1 }
}

const all = (part: Part, type: string): Part[] => part.parts.flatMap((p) => (p.type === type ? [p] : p.type === 'VCALENDAR' ? all(p, type) : []))
const get = (part: Part, name: string) => part.props.find((p) => p.name === name)

// ── Times ───────────────────────────────────────────────────────────────
const utcDate = (y: number, m: number, d: number) => { const x = new Date(0); x.setUTCFullYear(y, m, d); return x.getTime() } // Date.UTC reads year 50 as 1950

function parseWall(v: string): { wall: Wall; date: boolean; z: boolean } | null {
  const m = v.trim().match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/i)
  if (!m) return null
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? 0, m[5] ?? 0, m[6] ?? 0].map(Number) as [number, number, number, number, number, number]
  const day = utcDate(y, mo - 1, d)
  if (new Date(day).getUTCMonth() !== mo - 1 || d < 1 || h > 24 || mi > 59 || s > 60) return null
  return { wall: day + h * HOUR + mi * 60_000 + s * 1000, date: m[4] === undefined, z: !!m[7] }
}

// "PT1H30M", "P1D", "P2W". Days are days on the clock; the rest is time passing.
function parseDuration(v: string): { days: number; ms: number } | null {
  const m = v.trim().toUpperCase().match(/^\+?P(?=.)(?:(\d{1,6})W)?(?:(\d{1,6})D)?(?:T(?=.)(?:(\d{1,7})H)?(?:(\d{1,8})M)?(?:(\d{1,9})S)?)?$/)
  if (!m) return null
  const n = (i: number) => Number(m[i] ?? 0)
  return { days: n(1) * 7 + n(2), ms: n(3) * HOUR + n(4) * 60_000 + n(5) * 1000 }
}

// ── Zones ───────────────────────────────────────────────────────────────
const UTC: Zone = { utc: (w) => w, wall: (t) => t }
const zoneBy = (offset: (t: number) => number): Zone => ({
  wall: (t) => t + offset(t),
  utc(w) {
    // Either side of a clock change. A time that happens twice is the first one; one that is
    // skipped is read as if the clocks hadn't changed yet (RFC 5545, 3.3.5).
    const before = offset(w - DAY), after = offset(w + DAY)
    if (offset(w - before) === before || before === after) return w - before
    return offset(w - after) === after ? w - after : w - before
  },
})
// This computer's own, for all-day events and times with no zone.
const LOCAL: Zone = zoneBy((t) => -new Date(t).getTimezoneOffset() * 60_000)

const known = new Map<string, Zone | null>()
function namedZone(id: string): Zone | null {
  let z = known.get(id)
  if (z !== undefined) return z
  z = null
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: id, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    const seen = new Map<number, number>()
    z = zoneBy((t) => {
      const quarter = Math.floor(t / (15 * 60_000)) // no zone changes its clocks off the quarter hour
      let o = seen.get(quarter)
      if (o === undefined) {
        const at = quarter * 15 * 60_000
        const p: Record<string, number> = {}
        for (const x of f.formatToParts(at)) p[x.type] = Number(x.value)
        o = utcDate(p.year!, p.month! - 1, p.day!) + p.hour! * HOUR + p.minute! * 60_000 + p.second! * 1000 - at
        if (seen.size > 20_000) seen.clear()
        seen.set(quarter, o)
      }
      return o
    })
  } catch {} // no such zone
  if (known.size > 500) known.clear()
  known.set(id, z)
  return z
}

// A zone the file describes itself (VTIMEZONE), for names nobody else knows: Outlook's
// "Customized Time Zone", or "(UTC+00:00) Dublin, Edinburgh, Lisbon, London".
function describedZone(part: Part): Zone | null {
  const off = (p?: Prop) => { const m = p?.value.match(/^([+-])(\d\d)(\d\d)(\d\d)?$/); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * HOUR + Number(m[3]) * 60_000 + Number(m[4] ?? 0) * 1000) : null }
  const spans: { from: number; to: number; start: Wall; rules: Rule[]; extra: Wall[] }[] = []
  for (const p of part.parts) {
    if (p.type !== 'STANDARD' && p.type !== 'DAYLIGHT') continue
    const start = parseWall(get(p, 'DTSTART')?.value ?? ''), to = off(get(p, 'TZOFFSETTO'))
    const from = off(get(p, 'TZOFFSETFROM')) ?? to
    if (!start || to === null || from === null) return null
    const rules = p.props.filter((x) => x.name === 'RRULE').map((x) => parseRule(x.value))
    const extra = p.props.filter((x) => x.name === 'RDATE').flatMap((x) => x.value.split(',')).map((x) => parseWall(x)?.wall ?? NaN)
    if (rules.some((r) => !r || r.freq !== 'YEARLY' || r.count) || extra.some(Number.isNaN) || spans.length > 500) return null
    spans.push({ from, to, start: start.wall, rules: rules as Rule[], extra })
  }
  if (!spans.length) return null
  const seen = new Map<number, number>()
  const at = (w: Wall): number => { // the offset when the clock there reads w: whichever change came last before it
    const minute = Math.floor(w / 60_000)
    let o = seen.get(minute)
    if (o !== undefined) return o
    let last = -Infinity
    for (const s of spans) {
      const until = (r: Rule) => (r.until ? r.until.wall + (r.until.z ? s.from : 0) : Infinity)
      const changes = [s.start, ...s.extra, ...s.rules.flatMap((r) => expand(r, s.start, until(r), w - 800 * DAY, w, () => true) || [])]
      for (const c of changes) if (c <= w && c > last) { last = c; o = s.to }
    }
    o ??= spans.reduce((a, b) => (b.start < a.start ? b : a)).from
    if (seen.size > 20_000) seen.clear()
    seen.set(minute, o)
    return o
  }
  return { utc: (w) => w - at(w), wall: (t) => t + at(t + at(t)) }
}

function zonesOf(root: Part): (id: string) => Zone | null {
  const described = new Map(all(root, 'VTIMEZONE').map((p) => [get(p, 'TZID')?.value ?? '', p]))
  const found = new Map<string, Zone | null>()
  const look = (id: string): Zone | null => {
    if (/^(etc\/)?(utc|gmt|z|zulu)$/i.test(id)) return UTC
    const windows = WINDOWS_ZONES[id.toLowerCase()]
    // "/mozilla.org/20050126_1/Europe/London": the name is at the end.
    const parts = id.split('/').filter(Boolean)
    const names = windows ? [windows] : parts.length < 2 ? [] : [id, parts.slice(-3).join('/'), parts.slice(-2).join('/')]
    for (const n of names) { const z = namedZone(n); if (z) return z }
    const own = described.get(id)
    return own ? describedZone(own) : null
  }
  return (id) => {
    let z = found.get(id)
    if (z === undefined) found.set(id, (z = look(id)))
    return z
  }
}

// ── Repeating ───────────────────────────────────────────────────────────
type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'; interval: number; count: number | null
  until: { wall: Wall; date: boolean; z: boolean } | null
  days: { n: number; dow: number }[] | null; dates: number[] | null; months: number[] | null; pos: number[] | null; weekStart: number
}
const DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

// Null for a rule this doesn't work out in full (HOURLY, BYWEEKNO, a typo): better counted than half right.
function parseRule(v: string): Rule | null {
  const p: Record<string, string> = {}
  for (const part of v.toUpperCase().split(';')) {
    if (!part.trim()) continue
    const [k, x, more] = part.split('=').map((s) => s.trim())
    if (!k || !x || more !== undefined || k in p || !/^(FREQ|INTERVAL|COUNT|UNTIL|BYDAY|BYMONTHDAY|BYMONTH|BYSETPOS|WKST)$/.test(k)) return null
    p[k] = x
  }
  const ints = (k: string, max: number, min = -max) => {
    if (!p[k]) return null
    const l = p[k].split(',').map((x) => (/^[+-]?\d{1,3}$/.test(x) ? Number(x) : NaN))
    return l.every((n) => n >= min && n <= max && n !== 0) ? l : undefined
  }
  const whole = (k: string) => (p[k] === undefined ? null : /^\d{1,9}$/.test(p[k]) && Number(p[k]) > 0 ? Number(p[k]) : undefined)
  const dates = ints('BYMONTHDAY', 31), months = ints('BYMONTH', 12, 1), pos = ints('BYSETPOS', 366), interval = whole('INTERVAL'), count = whole('COUNT')
  const until = p.UNTIL ? parseWall(p.UNTIL) : null
  const days = p.BYDAY ? p.BYDAY.split(',').map((x) => { const m = x.trim().match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/); return m && Number(m[1] ?? 1) !== 0 ? { n: Number(m[1] ?? 0), dow: DOW.indexOf(m[2]!) } : null }) : null
  const weekStart = DOW.indexOf(p.WKST ?? 'MO')
  if (!/^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(p.FREQ ?? '') || dates === undefined || months === undefined || pos === undefined || interval === undefined || count === undefined) return null
  if ((p.UNTIL && !until) || (until && count) || days?.includes(null) || weekStart < 0) return null
  const freq = p.FREQ as Rule['freq']
  const nth = days?.some((d) => d!.n)
  if (nth && (freq === 'DAILY' || freq === 'WEEKLY' || (freq === 'YEARLY' && dates))) return null // "the 2nd Monday" of what?
  if (dates && freq === 'WEEKLY') return null
  return { freq, interval: interval ?? 1, count, until, days: days as Rule['days'], dates, months, pos, weekStart }
}

// Every start the rule gives between `from` and `to`, given the first. Stops at `to` whatever the
// rule says, and skips straight to `from` unless it has to count. Null: `spend` ran out.
function expand(r: Rule, first: Wall, until: Wall, from: Wall, to: Wall, spend: (n: number) => boolean): Wall[] | null {
  const clock = ((first % DAY) + DAY) % DAY
  const day0 = first - clock
  const at0 = new Date(day0)
  const [y0, m0, d0] = [at0.getUTCFullYear(), at0.getUTCMonth(), at0.getUTCDate()]
  const week0 = day0 - ((at0.getUTCDay() - r.weekStart + 7) % 7) * DAY
  const dowOf = (d: Wall) => new Date(d).getUTCDay()
  const monthOk = (d: Wall) => !r.months || r.months.includes(new Date(d).getUTCMonth() + 1)
  // Is day i (from 1) of `len` days one that BYDAY names? "2MO" is the 2nd Monday in them, "-1FR" the last Friday.
  const dayOk = (d: Wall, i: number, len: number) => !r.days || r.days.some((x) => x.dow === dowOf(d) && (!x.n || x.n === (x.n > 0 ? Math.ceil(i / 7) : -Math.ceil((len - i + 1) / 7))))
  const inMonth = (y: number, m: number): Wall[] => {
    const start = utcDate(y, m, 1), len = (utcDate(y, m + 1, 1) - start) / DAY
    const dates = r.dates ? r.dates.map((d) => (d < 0 ? len + 1 + d : d)) : r.days ? null : [d0]
    const out: Wall[] = []
    for (let i = 1; i <= len; i++) if ((!dates || dates.includes(i)) && dayOk(start + (i - 1) * DAY, i, len)) out.push(start + (i - 1) * DAY)
    return out
  }
  const n = r.interval
  const [startOf, daysIn, cost, passed]: [(i: number) => Wall, (p: Wall) => Wall[], number, number] =
    r.freq === 'DAILY' ? [(i) => day0 + i * n * DAY, (p) => (monthOk(p) && dayOk(p, 1, 1) && (!r.dates || inMonth(new Date(p).getUTCFullYear(), new Date(p).getUTCMonth()).includes(p)) ? [p] : []), r.dates ? 31 : 1, (from - day0) / DAY]
    : r.freq === 'WEEKLY' ? [(i) => week0 + i * n * 7 * DAY, (p) => [0, 1, 2, 3, 4, 5, 6].map((i) => p + i * DAY).filter((d) => monthOk(d) && (r.days ? r.days.some((x) => x.dow === dowOf(d)) : dowOf(d) === dowOf(day0))), 7, (from - week0) / (7 * DAY)]
    : r.freq === 'MONTHLY' ? [(i) => utcDate(y0, m0 + i * n, 1), (p) => (monthOk(p) ? inMonth(new Date(p).getUTCFullYear(), new Date(p).getUTCMonth()) : []), 31, (from - day0) / (31 * DAY)]
    : [(i) => utcDate(y0 + i * n, 0, 1), (p) => {
        const y = new Date(p).getUTCFullYear()
        if (r.days && !r.months && !r.dates) { // days of the whole year
          const len = (utcDate(y + 1, 0, 1) - p) / DAY
          return Array.from({ length: len }, (_, i) => p + i * DAY).filter((d, i) => dayOk(d, i + 1, len))
        }
        const months = r.months ? r.months.map((m) => m - 1) : r.dates ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [m0]
        return months.flatMap((m) => inMonth(y, m))
      }, 366, (from - day0) / (366 * DAY)]
  const out: Wall[] = []
  let left = r.count ?? Infinity
  for (let i = r.count ? 0 : Math.max(0, Math.floor(passed / n) - 1); ; i++) {
    const p = startOf(i)
    if (!(p <= to)) return out // also when the sum ran off the end of time
    if (!spend(cost)) return null
    let set = [...new Set(daysIn(p))].sort((a, b) => a - b)
    if (r.pos) set = set.filter((_, k) => r.pos!.includes(k + 1) || r.pos!.includes(k - set.length))
    for (const d of set) {
      const w = d + clock
      if (w < first) continue
      if (w > until || left-- <= 0 || w > to) return out
      if (w >= from) out.push(w)
    }
  }
}

// ── The answer ──────────────────────────────────────────────────────────
const MOST_WORK = 3_000_000 // days looked at for one file, so a strange one can't hold Waffles up
const MOST_PER_RULE = 1_000_000 // a daily event since the year 1 is 740,000

export function parseIcs(text: string, from: number, to: number): Calendar | null {
  if (!/^\uFEFF?BEGIN:VCALENDAR\s*$/im.test(text)) return null // a sign-in page, say: nothing known, which is not "free"
  const { root, cut } = components(text.replace(/^\uFEFF/, ''))
  const zoneOf = zonesOf(root)
  const time = (v: string, params: Record<string, string>): Time | null => {
    const w = parseWall(v)
    if (!w) return null
    const zone = w.z ? UTC : w.date || !params.TZID ? LOCAL : zoneOf(params.TZID)
    return zone && { wall: w.wall, date: w.date, zone, floating: !w.z && !params.TZID }
  }
  const timeOf = (p?: Prop) => (p ? time(p.value, p.params) : null)

  const busy: Busy[] = []
  let unsure = cut ? 1 : 0
  let work = MOST_WORK
  const add = (start: number, end: number) => { if (end > from && start < to) busy.push({ start, end }) }

  const events = all(root, 'VEVENT').map((part) => {
    const status = get(part, 'STATUS')?.value.toUpperCase()
    const transp = get(part, 'TRANSP')?.value.toUpperCase() ?? (get(part, 'X-MICROSOFT-CDO-BUSYSTATUS')?.value.toUpperCase() === 'FREE' ? 'TRANSPARENT' : 'OPAQUE')
    return { part, uid: get(part, 'UID')?.value, start: timeOf(get(part, 'DTSTART')), instead: get(part, 'RECURRENCE-ID'), cancelled: status === 'CANCELLED', free: status === 'CANCELLED' || transp === 'TRANSPARENT' }
  })
  // One occurrence of a repeating event, moved, changed or cancelled: by the event it belongs to.
  const changed = new Map<string, Prop[]>()
  for (const e of events) if (e.instead && e.uid && (e.start || e.cancelled)) changed.has(e.uid) ? changed.get(e.uid)!.push(e.instead) : changed.set(e.uid, [e.instead])

  for (const { part, uid, start, instead, free } of events) {
    if (free) continue
    const props = (name: string) => part.props.filter((p) => p.name === name)
    if (!start) {
      // No time, or in a zone nobody knows. Near enough to matter, or it can't be told?
      const w = parseWall(get(part, 'DTSTART')?.value ?? '')
      if (!w || (w.wall < to + NEAR && (props('RRULE').length || props('RDATE').length || w.wall > from - 31 * DAY))) unsure++
      continue
    }
    if (start.wall > to + NEAR && !props('RDATE').length) continue
    work -= 1 + ((!instead && uid && changed.get(uid)?.length) || 0)
    if (work <= 0) { unsure++; continue }
    let sure = true

    // How long it lasts, from any start.
    const endProp = get(part, 'DTEND'), end = timeOf(endProp), lasts = get(part, 'DURATION'), duration = lasts ? parseDuration(lasts.value) : null
    const whole = start.date ? DAY : 0
    const first = start.zone.utc(start.wall)
    let length = { wall: 0, exact: 0 }
    if (end) length = { wall: end.zone === start.zone ? end.wall - start.wall : 0, exact: end.zone.utc(end.wall) - first }
    if (endProp ? !end || length.exact < 0 : lasts && !duration) sure = false
    const endOf = (w: Wall, zone: Zone, s: number): number => {
      if (duration && !endProp) { const e = zone.utc(w + duration.days * DAY) + duration.ms; if (e > s) return e }
      if (start.date) return zone.utc(w + Math.max(whole, length.wall))
      if (length.exact <= 0) return s + HOUR // no end given: an hour
      // Through a clock change, an hour's difference between the clock and time passing: the later.
      return Math.max(s + length.exact, length.wall > 0 ? zone.utc(w + length.wall) : 0)
    }
    const span = endOf(start.wall, start.zone, first) - first

    // The occurrences taken out, or listed again on their own with a new time.
    const at = new Set<number>(), walls = new Set<Wall>(), dates = new Set<Wall>()
    const out = (t: Time | null) => {
      if (!t) return // unreadable: what it would have taken out stays busy
      if (t.date) dates.add(t.wall)
      else if (start.date) { dates.add(Math.floor(t.wall / DAY) * DAY); if (!t.floating) dates.add(Math.floor(start.zone.wall(t.zone.utc(t.wall)) / DAY) * DAY) }
      else if (t.floating) walls.add(t.wall)
      else at.add(t.zone.utc(t.wall))
    }
    if (!instead) {
      for (const p of props('EXDATE')) for (const v of p.value.split(',')) out(time(v, p.params))
      for (const p of (uid && changed.get(uid)) || []) out(timeOf(p))
    }
    const kept = (w: Wall, t: number) => !(at.has(t) || walls.has(w) || dates.has(Math.floor(w / DAY) * DAY))

    const starts = new Set<Wall>([start.wall])
    const [low, high] = [from - span - NEAR, to + NEAR]
    for (const p of instead ? [] : props('RRULE')) {
      const r = parseRule(p.value)
      if (!r) {
        const until = parseWall(p.value.match(/UNTIL=(\w+)/i)?.[1] ?? '')
        if (!until || until.wall > low) sure = false
        continue
      }
      let until = Infinity
      if (r.until) {
        const u = r.until
        until = u.date ? u.wall + DAY - 1 : u.z ? Math.max(start.zone.wall(u.wall), start.date ? u.wall : -Infinity) : u.wall
      }
      let own = MOST_PER_RULE
      const more = expand(r, start.wall, until, low, high, (n) => (own -= n) > 0 && (work -= n) > 0)
      if (more) for (const w of more) starts.add(w)
      else sure = false
    }
    for (const w of starts) {
      if (w < low || w > high) continue
      const s = start.zone.utc(w)
      if (kept(w, s)) add(s, endOf(w, start.zone, s))
    }
    for (const p of instead ? [] : props('RDATE')) for (const v of p.value.split(',')) {
      const [a, b] = v.split('/')
      const t = time(a!, p.params)
      if (!t) { sure = false; continue }
      const w = t.date && !start.date ? t.wall + (start.wall % DAY) : t.wall, zone = t.date ? start.zone : t.zone
      const s = zone.utc(w), till = b ? time(b, p.params) : null, d = b ? parseDuration(b) : null
      if (kept(start.zone.wall(s), s)) add(s, till ? till.zone.utc(till.wall) : d ? zone.utc(w + d.days * DAY) + d.ms : endOf(w, zone, s))
    }
    // "This one and all after it" moved: where the later ones went isn't spelled out.
    if (instead?.params.RANGE) sure = false
    // Doubt about one plain event matters only around its time.
    const repeats = props('RRULE').length || props('RDATE').length || instead?.params.RANGE
    if (!sure && (repeats || start.wall > from - 31 * DAY)) unsure++
  }

  // A calendar shared as free/busy only.
  for (const part of all(root, 'VFREEBUSY')) for (const p of part.props) {
    if (p.name !== 'FREEBUSY' || p.params.FBTYPE?.toUpperCase() === 'FREE') continue
    for (const v of p.value.split(',')) {
      const [a, b] = v.split('/')
      const s = time(a!, p.params), e = time(b ?? '', p.params), d = parseDuration(b ?? '')
      if (!s || (!e && !d)) { unsure++; continue }
      const t = s.zone.utc(s.wall)
      add(t, e ? e.zone.utc(e.wall) : t + d!.days * DAY + d!.ms)
    }
  }
  return { busy: busy.sort((a, b) => a.start - b.start), unsure }
}
