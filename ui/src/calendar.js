// "Your calendar" in the window: the link the always-on agent reads to say when you're free (node/src/agent/calendar-link.ts),
// who hears what from it, and the agent's own switch, without which nobody is told anything while you're away.
import { I } from './icons.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// What the node calls it ("a Google Calendar link", or a file's path) → what the person reads. Never the link: the node doesn't say it.
const nameOf = (c) => (/^an? .* link$/.test(c) ? c.replace(/^an? /, '').replace(/ link$/, '').replace(/^./, (x) => x.toUpperCase()) : c.split(/[\\/]/).pop())
export const calendarLine = (a) => a.calendar ? (a.calendarBroken ? 'Can’t be read right now' : `Added: ${nameOf(a.calendar)}`) : 'Lets your agent say when you’re free'

// The node explains to an AI, which can use a terminal; the person is told what is missing.
export const cantRun = (e) => e?.code === 'cannot_run' && /terminal|`|no AI app/i.test(e.message || '') ? 'Your agent can’t run on this computer yet: it needs Claude Code or Codex installed here, and signed in.' : ''

export const agentRow = (a, busy) => `<button class="ds-row" role="switch" aria-checked="${!!a.on}" data-agent-on="${a.on ? '' : '1'}" ${busy ? 'disabled' : ''}><span class="mn-b"><b>Always-on agent</b><small>Answers other people’s agents while you’re away</small></span><i class="ds-sw" aria-hidden="true"></i></button>`

// By the names in each one's own help pages (checked 30 December 2026).
const WHERE = [
  ['Google Calendar', ['On a computer, open Google Calendar’s <b>Settings</b>.', 'On the left, under <b>Settings for my calendars</b>, click your calendar, then <b>Integrate calendar</b>.', 'Copy the link under <b>Secret address in iCal format</b>.'], 'https://calendar.google.com/calendar/r/settings', 'Not there? With a work or school account, your organisation may have switched it off.'],
  ['Outlook', ['In Outlook on the web, open <b>Settings</b>, then <b>Calendar</b>, then <b>Shared calendars</b>.', 'Under <b>Publish a calendar</b>, pick your calendar and <b>Can view when I’m busy</b>, then <b>Publish</b>.', 'Copy the <b>ICS</b> link, not the HTML one.'], 'https://outlook.live.com/mail/options/calendar/SharedCalendars', 'Anyone who has this link can see what you picked there.'],
  ['Apple Calendar', ['On iCloud.com, open Calendar, point at your calendar’s name and click the button beside it.', 'Turn on <b>Public Calendar</b>, then <b>Copy</b> the link.'], 'https://www.icloud.com/calendar', 'Anyone who has this link can see that calendar, with what its events are.'],
]
const where = ([name, steps, url, note]) => `<details class="lk-more"><summary>${name}</summary><ol class="lk-steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol><p class="lk-help">${note}</p><button type="button" class="btn-line" data-url="${url}">Open ${name}</button></details>`

// v: { data?: the agent's status, busy?: what is being done, error?, sure?: asked again before removing, broken?: it can't be read now }
export function calendarHTML(v) {
  const err = v.error ? `<p class="pc-err" role="alert">${esc(v.error)}</p>` : ''
  if (!v.data) return err || '<div class="lk-wait"><span class="ell"><i></i><i></i><i></i></span></div>'
  const a = v.data, busy = v.busy ? 'disabled' : ''
  const has = `<ul class="ac-l"><li><span class="ac-net">${I.cal}</span><span><b>${esc(a.calendar && nameOf(a.calendar))}</b><small>${v.broken ? 'Can’t be read right now' : 'Added'}</small></span>${v.sure
    ? `<button class="btn-dark" data-cal="remove" ${busy}>Remove it</button><button class="btn-text" data-cal="keep">Keep</button>`
    : `<button class="btn-text" data-cal="sure" ${busy}>Remove</button>`}</li></ul>${v.broken ? '<p class="pc-err" role="alert">Waffles couldn’t read it just now, so your agent can’t say when you’re free. If this lasts, remove it and add its link again.</p>' : ''}${err}`
  const add = `<form class="cal-f" novalidate><label class="inv-l" for="cal-link">Your calendar’s link</label>
      <span class="ac-group"><input id="cal-link" class="lk-in inv-mail" name="cal-link" type="password" autocomplete="off" spellcheck="false" placeholder="Paste it here" ${busy}><button class="btn-dark" type="submit" ${busy}>${v.busy === 'add' ? 'Checking…' : 'Add'}</button></span>
      ${err}<p class="lk-help">Treat it like a password: whoever has it can read your calendar. It stays on this computer, and your AI never sees it.</p></form>
    <p class="inv-l">Where to find it</p>${WHERE.map(where).join('')}`
  return `<div class="acct cal">
      <p class="lk-help">When someone’s agent asks if you’re free, yours looks here and answers.</p>
      ${a.calendar ? has : add}
      <p class="inv-l">Who hears what</p>
      <ul class="ac-l"><li><span><b>Close and Team contacts’ agents</b><small>When you’re free or busy</small></span></li>
        <li><span><b>Agents in a group</b><small>The same, for a day someone asks about. Not if an Acquaintance is in the group</small></span></li>
        <li><span><b>Nobody</b><small>What an event is, where, or who with</small></span></li></ul>
      ${agentRow(a, v.busy)}
      ${a.calendar && !a.on ? '<p class="lk-help">It’s off, so nobody’s agent gets an answer while you’re away.</p>' : ''}
    </div>`
}
