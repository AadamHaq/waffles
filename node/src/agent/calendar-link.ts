// The calendar the person gives Waffles, from the outside: what to call it, and whether it can be read, looked at
// once when it is added. The link is a secret (whoever has it can read the calendar): nothing here logs it, and no
// answer or error repeats it.

import { readFileSync } from 'node:fs'

type Service = 'google' | 'outlook' | 'apple' | null
function serviceOf(src: string): Service {
  let h: string
  try { h = new URL(src).hostname } catch { return null }
  const on = (d: string) => h === d || h.endsWith(`.${d}`)
  return on('calendar.google.com') ? 'google' : on('outlook.live.com') || on('outlook.com') || on('office365.com') || on('office.com') ? 'outlook' : on('icloud.com') ? 'apple' : null
}
export const isLink = (src: string) => /^https?:\/\//i.test(src)

// What stands for it wherever it is shown, to the person or to their AI. A file is on this computer: its path.
export function calendarName(src: string | undefined): string | null {
  if (!src) return null
  if (!isLink(src)) return /^[a-z]{2,}:/i.test(src) ? 'a calendar link' : src
  const s = serviceOf(src)
  return s === 'google' ? 'a Google Calendar link' : s === 'outlook' ? 'an Outlook link' : s === 'apple' ? 'an Apple Calendar link' : 'a calendar link'
}

// Which link to copy instead, by the names the services' own help pages use.
const RIGHT_ONE: Record<Exclude<Service, null>, string> = {
  google: 'In Google Calendar, copy the one under “Secret address in iCal format”.',
  outlook: 'In Outlook, copy the ICS link, not the HTML one.',
  apple: 'In Apple’s Calendar, check that Public Calendar is on, and copy the link again.',
}

// null: it is a calendar and can be read. Otherwise why not, in words for the person.
export async function calendarProblem(src: string): Promise<string | null> {
  const isCalendar = (t: string) => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(t)
  if (!isLink(src)) {
    try { return isCalendar(readFileSync(src, 'utf8')) ? null : 'That file isn’t a calendar (.ics) file.' } catch { return 'That file couldn’t be opened.' }
  }
  const s = serviceOf(src)
  const which = s ? RIGHT_ONE[s] : 'It has to be the calendar’s own link in iCal (.ics) format.'
  let res: Response, text: string
  try {
    res = await fetch(src, { signal: AbortSignal.timeout(10_000) })
    text = res.ok ? await res.text() : ''
  } catch {
    return 'That link couldn’t be reached. Check that it’s complete and that you’re online, then try again.'
  }
  if (res.status >= 500 || res.status === 429) return 'The calendar’s website isn’t answering properly just now. Try again in a few minutes.'
  if (!res.ok) return `That link doesn’t open a calendar: it may be incomplete, or no longer work. ${which}`
  return isCalendar(text) ? null : `That link opens a web page, not a calendar. ${which}`
}
