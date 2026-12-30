// "Your calendar" in the window: what is there, who hears what, and that nothing is removed on one press.
import { expect, test } from 'bun:test'
import { agentRow, calendarHTML, calendarLine, cantRun } from '../src/calendar.js'

const none = { on: false, calendar: null }, has = { on: true, calendar: 'a Google Calendar link' }

test('without one: a place for the link that hides it, where to find it, and who hears what', () => {
  const html = calendarHTML({ data: none })
  expect(html).toContain('type="password"')
  expect(html).toContain('Secret address in iCal format')
  expect(html).toContain('Who hears what')
  expect(html).toContain('Close and Team contacts’ agents')
  expect(html).toContain('What an event is')
  expect(html).not.toContain('data-cal="')
  expect(calendarHTML({ data: none, busy: 'add' })).toContain('Checking…')
  expect(calendarHTML({ data: none, error: 'That link opens a web page' })).toMatch(/role="alert">That link opens/)
})

test('with one: its name, no field, and Remove asks twice', () => {
  const html = calendarHTML({ data: has })
  expect(html).toContain('<b>Google Calendar</b>')
  expect(html).not.toContain('<input')
  expect(html).not.toContain('data-cal="remove"')
  expect(calendarHTML({ data: has, sure: true })).toContain('data-cal="remove"')
  expect(calendarHTML({ data: has, broken: true })).toContain('Can’t be read right now')
})

test('the agent’s switch says which way it goes', () => {
  expect(agentRow(none)).toMatch(/aria-checked="false" data-agent-on="1"/)
  expect(agentRow(has)).toMatch(/aria-checked="true" data-agent-on=""/)
  expect(calendarHTML({ data: { ...has, on: false } })).toContain('It’s off')
  expect(calendarHTML({ data: has })).not.toContain('It’s off')
})

test('the line in the menu; a file is its name, not its folder', () => {
  expect(calendarLine(none)).toContain('when you’re free')
  expect(calendarLine(has)).toBe('Added: Google Calendar')
  expect(calendarLine({ ...has, calendarBroken: true })).toBe('Can’t be read right now')
  expect(calendarLine({ calendar: 'a calendar link' })).toBe('Added: Calendar')
  expect(calendarLine({ calendar: '/home/leo/me.ics' })).toBe('Added: me.ics')
  expect(calendarLine({ calendar: 'C:\\Users\\leo\\me.ics' })).toBe('Added: me.ics')
})

test('no one is sent to a terminal; other reasons are said as they are', () => {
  expect(cantRun({ code: 'cannot_run', message: 'Open Terminal, run `claude`, and sign in.' })).not.toMatch(/terminal/i)
  expect(cantRun({ code: 'calendar_unreadable', message: 'x' })).toBe('')
})

test('names that are not markup', () => {
  const bad = '"><img src=x onerror=alert(1)>'
  expect(calendarHTML({ data: { on: true, calendar: bad }, error: bad })).not.toContain('<img src=x')
})
