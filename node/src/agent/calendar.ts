// Free/busy from an iCalendar (.ics) file or link the owner chose
// (`waffles agent calendar <path-or-url>`; Google Calendar's "secret address in
// iCal format" works). Only times leave this file: never titles, places or
// people. Reading the format, repeating events and time zones: ics.ts.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { type Busy, type Calendar, parseIcs } from './ics'

// "Mon 12 Oct": some versions of Bun write "Mon, 12 Oct".
const fmtDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
const fmtTime = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

const dayAfter = (d: number) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + 1); return x.getTime() }
// What is taken in one day (from its midnight, or from now), merged: "10:00–11:30", or "all day".
function takenOn(busy: Busy[], day: number, from: number, to = Infinity): string[] {
  const end = dayAfter(day)
  const merged: Busy[] = []
  for (const b of busy) {
    if (b.end <= Math.max(day, from) || b.start >= Math.min(end, to)) continue
    const last = merged.at(-1), start = Math.max(b.start, day), stop = Math.min(b.end, end)
    if (last && start <= last.end) last.end = Math.max(last.end, stop)
    else merged.push({ start, end: stop })
  }
  return merged.map((b) => (b.start === day && b.end === end ? 'all day' : `${fmtTime(b.start)}–${b.end === end ? '24:00' : fmtTime(b.end)}`))
}
// Said with the times whenever something in the calendar couldn't be worked out.
const unsureNote = (n?: number) => (n ? `IMPORTANT: ${n === 1 ? '1 entry' : `${n} entries`} in this calendar couldn't be worked out and may clash with any time that looks free here. Never say a time is free for certain: say it looks free but the calendar couldn't be read in full, so it needs checking. The owner doesn't know this either: suggest no reply for them that accepts or offers a time, unless it says they still have to check.` : '')

type Shown = { now: number; workHours: { start: number; end: number }; unsure?: number }
const heading = (o: Shown) => `Times are ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Working hours ${String(o.workHours.start).padStart(2, '0')}:00–${String(o.workHours.end).padStart(2, '0')}:00 on weekdays`

// Busy blocks in the next `days`, merged, a line for each day's, that a model can read.
export function freeBusyText(busy: Busy[], o: Shown & { days?: number }): string {
  const n = o.days ?? 7
  const until = o.now + n * 86400_000
  const lines: string[] = []
  const today = new Date(o.now); today.setHours(0, 0, 0, 0)
  for (let d = today.getTime(); d < until; d = dayAfter(d)) for (const t of takenOn(busy, d, o.now, until)) lines.push(`- busy ${fmtDay(d)} ${t}`)
  const rest = o.unsure ? 'looks free' : 'is free'
  return [
    `${heading(o)}; outside those, assume not free for work things.`,
    lines.length ? `Busy in the next ${n} days (everything else in working hours ${rest}):\n${lines.join('\n')}` : `Nothing ${o.unsure ? 'else ' : ''}in the calendar for the next ${n} days: ${o.unsure ? 'looks ' : ''}free in working hours.`,
    unsureNote(o.unsure),
  ].filter(Boolean).join('\n')
}

// Read the owner's calendar for the next `days`: a path, or an http(s) link (cached for ten minutes).
// Null: it couldn't be read, or isn't a calendar.
const MOST_BYTES = 40_000_000
let cache: { src: string; at: number; text: string } | null = null
export async function loadCalendar(src: string | undefined, now = Date.now(), days = 8): Promise<Calendar | null> {
  if (!src) return null
  try {
    let text: string
    if (cache && cache.src === src && now - cache.at < 10 * 60_000) text = cache.text
    else if (/^https?:\/\//.test(src)) {
      const res = await fetch(src, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok || !res.body) return null
      const parts: Uint8Array[] = []
      let size = 0
      for await (const p of res.body as unknown as AsyncIterable<Uint8Array>) { if ((size += p.length) > MOST_BYTES) return null; parts.push(p) }
      text = Buffer.concat(parts).toString('utf8')
      if (text.includes('BEGIN:VCALENDAR')) cache = { src, at: now, text }
    } else {
      if (!existsSync(src) || statSync(src).size > MOST_BYTES) return null
      text = readFileSync(src, 'utf8')
    }
    const today = new Date(now); today.setHours(0, 0, 0, 0)
    return parseIcs(text, today.getTime(), now + days * 86400_000)
  } catch {
    return null
  }
}

// The days a message names ("thursday", "tomorrow", "today", "Mon"), as local
// day starts. A weekday is its next occurrence (today counts).
const WEEKDAYS: [RegExp, number][] = [[/\bsun(day)?\b/i, 0], [/\bmon(day)?\b/i, 1], [/\btue(s|sday)?\b/i, 2], [/\bwed(nesday)?\b/i, 3], [/\bthu(r|rs|rsday)?\b/i, 4], [/\bfri(day)?\b/i, 5], [/\bsat(urday)?\b/i, 6]]
export function daysNamed(text: string, now: number): number[] {
  const t = String(text || '')
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const out = new Set<number>()
  const plus = (n: number) => { const d = new Date(start); d.setDate(d.getDate() + n); return d.getTime() }
  if (/\btoday|tonight\b/i.test(t)) out.add(plus(0))
  if (/\b(tomorrow|tmrw)\b/i.test(t)) out.add(plus(1))
  for (const [re, dow] of WEEKDAYS) if (re.test(t)) out.add(plus((dow - start.getDay() + 7) % 7))
  return [...out].sort((a, b) => a - b)
}

// Free/busy for just these days (a group gets no more than the day it asked about).
export function freeBusyForDays(busy: Busy[], days: number[], o: Shown): string {
  const lines = days.map((d) => {
    const taken = takenOn(busy, d, o.now)
    const free = `${o.unsure ? 'looks ' : ''}free`
    return `- ${fmtDay(d)}: ${taken[0] === 'all day' ? 'busy all day' : taken.length ? `busy ${taken.join(', ')}; ${free} otherwise in working hours` : `${free} in working hours`}`
  })
  return [`${heading(o)}.`, ...lines, unsureNote(o.unsure)].filter(Boolean).join('\n')
}
