// The owner's calendar, read as Google, Outlook and Apple write it. Everything in these files is invented.
// The names (SUMMARY and so on) are there to show that they never come out.
import { describe, expect, test } from 'bun:test'
import { parseIcs } from '../src/agent/ics'
import { freeBusyForDays, freeBusyText, loadCalendar } from '../src/agent/calendar'

const utc = (s: string) => Date.parse(s + ':00Z')
const day = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime() // on this computer's clock
const file = (...parts: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...parts, 'END:VCALENDAR', ''].join('\r\n')
const event = (...lines: string[]) => ['BEGIN:VEVENT', 'SUMMARY:Secret thing', ...lines, 'END:VEVENT'].join('\r\n')
// Starts in the window as UTC, to the minute.
const starts = (text: string, from: string, to: string) => parseIcs(text, utc(from), utc(to))!.busy.map((b) => new Date(b.start).toISOString().slice(0, 16))
const unsure = (...lines: string[]) => parseIcs(file(event(...lines)), utc('2027-01-04T00:00'), utc('2027-01-11T00:00'))!.unsure

const GOOGLE = file(
  'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:maya@example.test', 'X-WR-TIMEZONE:Europe/London',
  'BEGIN:VTIMEZONE\r\nTZID:Europe/London\r\nX-LIC-LOCATION:Europe/London\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0000\r\nTZOFFSETTO:+0100\r\nTZNAME:BST\r\nDTSTART:19700329T010000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0000\r\nTZNAME:GMT\r\nDTSTART:19701025T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE',
  // Every Monday and Thursday; one Thursday taken out, one moved to Friday, one cancelled.
  event('DTSTART;TZID=Europe/London:20260903T140000', 'DTEND;TZID=Europe/London:20260903T150000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TH', 'EXDATE;TZID=Europe/London:20260910T140000', 'DTSTAMP:20261230T010000Z', 'UID:standup@google.com', 'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=Theo\r\n  Lindqvist;X-NUM-GUESTS=0:mailto:theo@example.test', 'STATUS:CONFIRMED', 'TRANSP:OPAQUE',
    'BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-P0DT0H10M0S\r\nDURATION:P9D\r\nEND:VALARM'),
  event('DTSTART;TZID=Europe/London:20260918T160000', 'DTEND;TZID=Europe/London:20260918T170000', 'UID:standup@google.com', 'RECURRENCE-ID;TZID=Europe/London:20260917T140000', 'STATUS:CONFIRMED', 'TRANSP:OPAQUE'),
  event('DTSTART;TZID=Europe/London:20260921T140000', 'DTEND;TZID=Europe/London:20260921T150000', 'UID:standup@google.com', 'RECURRENCE-ID;TZID=Europe/London:20260921T140000', 'STATUS:CANCELLED', 'TRANSP:OPAQUE'),
  // A birthday every year: all day, and free.
  event('DTSTART;VALUE=DATE:19900908', 'DTEND;VALUE=DATE:19900909', 'RRULE:FREQ=YEARLY', 'UID:bday@google.com', 'TRANSP:TRANSPARENT'),
  // A one-off, in UTC as Google writes them.
  event('DTSTART:20260904T090000Z', 'DTEND:20260904T093000Z', 'UID:one@google.com', 'STATUS:CONFIRMED', 'TRANSP:OPAQUE'),
)

const OUTLOOK = file(
  'PRODID:Microsoft Exchange Server 2010', 'METHOD:PUBLISH', 'X-WR-CALNAME:Calendar',
  'BEGIN:VTIMEZONE\r\nTZID:Eastern Standard Time\r\nBEGIN:STANDARD\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE',
  'BEGIN:VTIMEZONE\r\nTZID:(UTC+05:30) Chennai\\, Kolkata: our own\r\nBEGIN:STANDARD\r\nDTSTART:16010101T000000\r\nTZOFFSETFROM:+0530\r\nTZOFFSETTO:+0530\r\nEND:STANDARD\r\nEND:VTIMEZONE',
  event('RRULE:FREQ=WEEKLY;UNTIL=20270630T130000Z;INTERVAL=1;BYDAY=TU;WKST=SU', 'EXDATE;TZID=Eastern Standard Time:20261103T090000', 'UID:040000008200E00074C5B7101A82E00800000000', 'CLASS:PUBLIC', 'DTSTART;TZID=Eastern Standard Time:20260106T090000', 'DTEND;TZID=Eastern Standard Time:20260106T100000', 'TRANSP:OPAQUE', 'STATUS:CONFIRMED', 'SEQUENCE:2', 'X-MICROSOFT-CDO-BUSYSTATUS:BUSY'),
  // "The last weekday of every month", the way Outlook says it.
  event('RRULE:FREQ=MONTHLY;COUNT=24;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'UID:040000008200E00074C5B7101A82E00800000001', 'DTSTART;TZID=Eastern Standard Time:20260130T160000', 'DTEND;TZID=Eastern Standard Time:20260130T170000', 'TRANSP:OPAQUE', 'X-MICROSOFT-CDO-BUSYSTATUS:BUSY'),
  event('UID:040000008200E00074C5B7101A82E00800000002', 'DTSTART;TZID="(UTC+05:30) Chennai\\, Kolkata: our own":20261028T120000', 'DTEND;TZID="(UTC+05:30) Chennai\\, Kolkata: our own":20261028T123000', 'X-MICROSOFT-CDO-BUSYSTATUS:TENTATIVE'),
  event('UID:040000008200E00074C5B7101A82E00800000003', 'DTSTART;VALUE=DATE:20261029', 'DTEND;VALUE=DATE:20261030', 'TRANSP:TRANSPARENT', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE'),
)

const APPLE = file(
  'PRODID:-//Apple Inc.//macOS 26.1//EN', 'CALSCALE:GREGORIAN', 'X-APPLE-CALENDAR-COLOR:#1BADF8',
  // Another country's zone; DURATION; the last Friday; an extra date; and an EXDATE in UTC.
  event('CREATED:20260101T120000Z', 'UID:8A1F0C52-0001', 'DTSTART;TZID=Australia/Sydney:20260130T083000', 'DURATION:PT1H30M', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR', 'EXDATE:20260924T223000Z', 'RDATE;TZID=Australia/Sydney:20261007T083000', 'SEQUENCE:0', 'TRANSP:OPAQUE',
    'BEGIN:VALARM\r\nX-WR-ALARMUID:1\r\nTRIGGER:-PT15M\r\nACTION:AUDIO\r\nEND:VALARM'),
  // Three days away, all day: no TRANSP, which means busy.
  event('UID:8A1F0C52-0002', 'DTSTART;VALUE=DATE:20261012', 'DTEND;VALUE=DATE:20261015'),
)

describe('as the calendars write it', () => {
  test('Google: a weekly meeting with one taken out, one moved and one cancelled, across the clock change', () => {
    expect(starts(GOOGLE, '2026-09-01T00:00', '2026-09-26T00:00')).toEqual(['2026-09-03T13:00', '2026-09-04T09:00', '2026-09-07T13:00', '2026-09-14T13:00', '2026-09-18T15:00', '2026-09-24T13:00'])
    expect(starts(GOOGLE, '2026-10-22T00:00', '2026-10-27T00:00')).toEqual(['2026-10-22T13:00', '2026-10-26T14:00']) // still 14:00 in London
    expect(starts(GOOGLE, '2031-01-06T00:00', '2031-01-07T00:00')).toEqual(['2031-01-06T14:00']) // no end: years on
    const r = parseIcs(GOOGLE, utc('2026-09-03T00:00'), utc('2026-09-04T00:00'))!
    expect(r).toEqual({ busy: [{ start: utc('2026-09-03T13:00'), end: utc('2026-09-03T14:00') }], unsure: 0 }) // the alarm's DURATION isn't the event's
  })
  test('Outlook: Windows zone names, a zone only the file knows, the last weekday of the month', () => {
    // 9:00 in New York is 13:00 UTC until 1 November and 14:00 after; London changes a week earlier.
    expect(starts(OUTLOOK, '2026-10-26T00:00', '2026-11-12T00:00')).toEqual(['2026-10-27T13:00', '2026-10-28T06:30', '2026-10-30T20:00', '2026-11-10T14:00'])
    expect(starts(OUTLOOK, '2027-06-28T00:00', '2027-07-08T00:00')).toEqual(['2027-06-29T13:00', '2027-06-30T20:00']) // UNTIL
    expect(starts(OUTLOOK, '2028-01-01T00:00', '2028-03-01T00:00')).toEqual([]) // COUNT
    expect(parseIcs(OUTLOOK, utc('2026-10-26T00:00'), utc('2026-11-12T00:00'))!.unsure).toBe(0)
  })
  test('Apple: DURATION, the last Friday, an extra date, and days away', () => {
    expect(starts(APPLE, '2026-08-25T00:00', '2026-10-09T00:00')).toEqual(['2026-08-27T22:30', '2026-10-06T21:30'])
    const { busy } = parseIcs(APPLE, day(2026, 10, 11), day(2026, 10, 17))!
    expect(busy).toEqual([{ start: day(2026, 10, 12), end: day(2026, 10, 15) }])
  })
})

describe('repeating', () => {
  const at = (rule: string, from: string, to: string, first = '20260105T090000Z', ...more: string[]) => starts(file(event('UID:1', `DTSTART:${first}`, 'DURATION:PT1H', `RRULE:${rule}`, ...more)), from, to).map((s) => s.slice(0, 10))
  test('every other week counts weeks from WKST', () => {
    // RFC 5545's own example, 3.8.5.3
    expect(at('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO', '1997-08-01T00:00', '1997-10-01T00:00', '19970805T090000Z')).toEqual(['1997-08-05', '1997-08-10', '1997-08-19', '1997-08-24'])
    expect(at('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU', '1997-08-01T00:00', '1997-10-01T00:00', '19970805T090000Z')).toEqual(['1997-08-05', '1997-08-17', '1997-08-19', '1997-08-31'])
  })
  test('2nd Monday, last Friday, the 31st, the last day, 29 February', () => {
    expect(at('FREQ=MONTHLY;BYDAY=2MO,-1FR', '2027-01-01T00:00', '2027-02-01T00:00')).toEqual(['2027-01-11', '2027-01-29'])
    expect(at('FREQ=MONTHLY', '2026-02-01T00:00', '2026-06-01T00:00', '20260131T090000Z')).toEqual(['2026-03-31', '2026-05-31'])
    expect(at('FREQ=MONTHLY;BYMONTHDAY=-1', '2027-02-01T00:00', '2027-04-01T00:00')).toEqual(['2027-02-28', '2027-03-31'])
    expect(at('FREQ=YEARLY', '2025-01-01T00:00', '2029-01-01T00:00', '20240229T090000Z')).toEqual(['2028-02-29'])
    expect(at('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', '2026-01-10T00:00', '2028-01-01T00:00')).toEqual(['2026-11-26', '2027-11-25'])
    expect(at('FREQ=DAILY;INTERVAL=10;COUNT=3', '2026-01-01T00:00', '2027-01-01T00:00')).toEqual(['2026-01-05', '2026-01-15', '2026-01-25'])
  })
  test('the last one is on UNTIL itself; the first counts even when it is off the rule', () => {
    expect(at('FREQ=DAILY;UNTIL=20260107T090000Z', '2026-01-01T00:00', '2026-02-01T00:00')).toEqual(['2026-01-05', '2026-01-06', '2026-01-07'])
    expect(at('FREQ=WEEKLY;UNTIL=20260113;BYDAY=TU', '2026-01-01T00:00', '2026-02-01T00:00')).toEqual(['2026-01-05', '2026-01-06', '2026-01-13'])
  })
  test('one that started before the window and is still going', () => {
    const r = parseIcs(file(event('UID:1', 'DTSTART:20260105T220000Z', 'DURATION:PT10H', 'RRULE:FREQ=DAILY')), utc('2026-03-04T06:00'), utc('2026-03-04T07:00'))!
    expect(r.busy).toEqual([{ start: utc('2026-03-03T22:00'), end: utc('2026-03-04T08:00') }])
  })
  test('one moved from far away into the window is there, and its old place is free', () => {
    const f = file(event('UID:1', 'DTSTART:20260105T090000Z', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY'), event('UID:1', 'RECURRENCE-ID:20260302T090000Z', 'DTSTART:20260109T110000Z', 'DURATION:PT1H'))
    expect(starts(f, '2026-01-06T00:00', '2026-01-12T00:00')).toEqual(['2026-01-09T11:00'])
    expect(starts(f, '2026-02-28T00:00', '2026-03-10T00:00')).toEqual(['2026-03-09T09:00'])
  })
  test('all day, every week: days on this computer', () => {
    const { busy } = parseIcs(file(event('UID:1', 'DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=WEEKLY', 'EXDATE;VALUE=DATE:20260112')), day(2026, 1, 10), day(2026, 1, 25))!
    expect(busy).toEqual([{ start: day(2026, 1, 19), end: day(2026, 1, 20) }])
  })
})

describe('zones', () => {
  const one = (tz: string, t: string) => starts(file(event(`DTSTART;TZID=${tz}:${t}`, 'DURATION:PT1H')), '2026-01-01T00:00', '2027-01-01T00:00')[0]
  test('by the usual name, the Windows name, and with a prefix', () => {
    expect(one('America/New_York', '20260701T090000')).toBe('2026-07-01T13:00')
    expect(one('Romance Standard Time', '20260701T090000')).toBe('2026-07-01T07:00')
    expect(one('GMT Standard Time', '20260701T090000')).toBe('2026-07-01T08:00') // London in summer isn't GMT
    expect(one('/mozilla.org/20050126_1/Asia/Kolkata', '20260701T090000')).toBe('2026-07-01T03:30')
    expect(one('UTC', '20260701T090000')).toBe('2026-07-01T09:00')
  })
  test('a time the clocks skip, and one they pass twice', () => {
    expect(one('Europe/London', '20260329T013000')).toBe('2026-03-29T01:30')
    expect(one('Europe/London', '20261025T013000')).toBe('2026-10-25T00:30')
  })
})

describe('what can\'t be worked out is counted, never taken for free', () => {
  test('rules and zones it doesn\'t know', () => {
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:FREQ=HOURLY')).toBe(1)
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:FREQ=YEARLY;BYWEEKNO=1')).toBe(1)
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:FREQ=WEEKLY;BYDAY=XX')).toBe(1)
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:')).toBe(1)
    expect(unsure('DTSTART:20260105T090000Z', 'RDATE:soon')).toBe(1)
    expect(unsure('DTSTART;TZID=Our Office:20260105T090000', 'RRULE:FREQ=WEEKLY')).toBe(1)
    expect(unsure('DTSTART;TZID=Our Office:20270105T090000')).toBe(1)
    expect(unsure('DTSTART:next week')).toBe(1)
    expect(unsure('UID:1', 'RECURRENCE-ID;RANGE=THISANDFUTURE:20260105T090000Z', 'DTSTART:20260105T100000Z')).toBe(1)
  })
  test('but not when it is over, not yet, cancelled or marked free', () => {
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:FREQ=HOURLY;UNTIL=20260201T000000Z')).toBe(0)
    expect(unsure('DTSTART:20280105T090000Z', 'RRULE:FREQ=HOURLY')).toBe(0)
    expect(unsure('DTSTART:20260105T090000Z', 'RRULE:FREQ=HOURLY', 'TRANSP:TRANSPARENT')).toBe(0)
    expect(unsure('DTSTART;TZID=Our Office:20260105T090000')).toBe(0)
  })
  test('a file cut short', () => {
    expect(parseIcs(GOOGLE.slice(0, GOOGLE.indexOf('UID:one')), utc('2026-09-01T00:00'), utc('2026-09-02T00:00'))!.unsure).toBeGreaterThan(0)
  })
  test('whoever reads the times is told, and nothing is called free outright', () => {
    const o = { now: day(2027, 1, 4, 8), workHours: { start: 9, end: 18 }, unsure: 2 }
    for (const t of [freeBusyText([], o), freeBusyForDays([], [day(2027, 1, 5)], o)]) {
      expect(t).toContain("2 entries in this calendar couldn't be worked out")
      expect(t).toContain('looks free')
      expect(t).not.toMatch(/: free|is free\)/)
    }
  })
  test('a strange file is given up on, not waited for', () => {
    const rule = event('DTSTART:00010101T090000Z', 'RRULE:FREQ=DAILY;BYMONTHDAY=31;COUNT=999999999')
    const from = performance.now()
    const r = parseIcs(file(...Array.from({ length: 500 }, () => rule), event('DTSTART:20270105T090000Z')), utc('2027-01-04T00:00'), utc('2027-01-11T00:00'))!
    expect(performance.now() - from).toBeLessThan(3000)
    expect(r.unsure).toBeGreaterThanOrEqual(500)
    expect(parseIcs(file(event('DTSTART:20200101T090000Z', 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31')), utc('2027-01-04T00:00'), utc('2027-01-11T00:00'))).toEqual({ busy: [], unsure: 0 })
  })
})

describe('as words for a model', () => {
  const o = { now: day(2026, 10, 12, 8), workHours: { start: 9, end: 18 } }
  test('days away and nights through read as they are, a line for each day', () => {
    const busy = [{ start: day(2026, 10, 12), end: day(2026, 10, 14) }, { start: day(2026, 10, 14, 22), end: day(2026, 10, 15, 6) }]
    const t = freeBusyText(busy, o)
    expect(t).toContain('- busy Mon 12 Oct all day\n- busy Tue 13 Oct all day\n- busy Wed 14 Oct 22:00–24:00\n- busy Thu 15 Oct 00:00–06:00')
    expect(freeBusyForDays(busy, [day(2026, 10, 13), day(2026, 10, 14)], o)).toContain('Tue 13 Oct: busy all day\n- Wed 14 Oct: busy 22:00–24:00; free otherwise')
  })
  test('no name, place or person comes out', () => {
    for (const f of [GOOGLE, OUTLOOK, APPLE]) expect(JSON.stringify(parseIcs(f, 0, utc('2030-01-01T00:00')))).not.toMatch(/Secret|Theo|mailto|google|Chennai/)
  })
})

test('a link that stops being a calendar is unreadable, not empty', async () => {
  let body = file(event('DTSTART:20270105T090000Z'))
  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response(body) })
  const link = (p: string) => `http://127.0.0.1:${site.port}/${p}`
  try {
    expect((await loadCalendar(link('ok')))!.unsure).toBe(0)
    let i = 0
    for (body of ['<!doctype html><title>Sign in</title>', '', 'Service unavailable', '{"error":"expired"}', 'x BEGIN:VCALENDAR']) expect(await loadCalendar(link(`bad${i++}`))).toBeNull()
    body = file() // a calendar with nothing in it is a calendar
    expect(await loadCalendar(link('empty'))).toEqual({ busy: [], unsure: 0 })
  } finally { site.stop(true) }
})
