// People waiting for a yes, and inviting someone: what the bell opens, and the
// invite card. The node writes each question's words (node/src/requests.ts);
// names and addresses in them come from other people, so everything is escaped.
import { netGlyph } from './icons.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// What the badge counts: questions, and news not yet looked at. (Waiting for someone else is neither.)
export const waitingCount = (items = []) => items.filter((x) => x.kind !== 'waiting').length

const answers = (x, busy) => x.yes ? `<button class="btn-dark" data-ask="${esc(x.id)}" data-yes="1" ${busy ? 'disabled' : ''}>${esc(x.yes)}</button><button class="btn-line" data-ask="${esc(x.id)}" ${busy ? 'disabled' : ''}>${esc(x.no)}</button>`
  : x.kind === 'joined' ? `<button class="btn-line" data-ask="${esc(x.id)}" data-yes="1" ${busy ? 'disabled' : ''}>OK</button>` : ''

// The same question in the chat it is about, over its foot: with what a yes changes, as it can be answered here.
export const askLine = (x, busy) => `<div class="ask-line"><span><b>${esc(x.title)}</b> ${esc([x.detail, x.note].filter(Boolean).join(' '))}</span><span class="ask-a">${answers(x, busy)}</span></div>`

export function askHTML(x, { av, busy } = {}) {
  const chat = x.chat ? ` data-chat="${esc(x.chat.id)}"` : ''
  const answer = answers(x, busy)
  const see = x.chat ? `<button class="btn-text"${chat}>See chat</button>` : ''
  return `<li class="ask ask-${esc(x.kind)}">${av ? av(x.user, 32) : ''}<div class="ask-b">
      <b class="ask-t">${esc(x.title)}${x.chat ? `<span class="ask-net">${netGlyph(x.chat.network, 13)}</span>` : ''}</b>
      ${x.detail ? `<p>${esc(x.detail)}</p>` : ''}${x.note ? `<small>${esc(x.note)}</small>` : ''}
      ${answer || see ? `<div class="ask-a">${answer}${see}</div>` : ''}</div></li>`
}

export function requestsHTML({ items = [] } = {}, o = {}) {
  if (!items.length) return '<div class="mn-k">Waiting for you</div><p class="ask-none">Nothing right now. When someone asks to connect, or opens an invite you sent, it shows up here.</p>'
  return `<div class="mn-k">Waiting for you</div><ul class="asks">${items.map((x) => askHTML(x, { ...o, busy: o.busy?.has(x.id) })).join('')}</ul>`
}

// The first few, in the card inside an AI app: there is no bell there, so the others are one press away.
export function cardAsksHTML(items, o = {}, max = 3) {
  const more = items.length - max
  return `<ul class="asks">${items.slice(0, max).map((x) => askHTML(x, { ...o, busy: o.busy?.has(x.id) })).join('')}</ul>${more > 0 ? `<button class="cp-more asks-more" data-open-all="requests">${more} more waiting for you</button>` : ''}`
}

// ── the invite card ──
// v: { phase: 'form'|'busy'|'done', kind: 'person'|'group', email, tier, chat?: {id, name, network, netName}, made?, error? }
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

const levels = (tiers, on) => `<div class="pc-tiers" role="radiogroup" aria-label="How do you know them?">${tiers.map(([t, name, , line, who]) => `<button type="button" class="pc-t ${on === t ? 'on' : ''}" role="radio" aria-checked="${on === t}" data-inv-tier="${t}"><b>${name}</b><small>${who}. ${line}</small></button>`).join('')}</div>`

// By email it goes out as you press; without one there is only a link to send.
export const goLabel = (email) => (String(email || '').trim() ? 'Send the invite' : 'Get a link')
export function inviteHTML(v, { tiers, sent = [] }) {
  if (v.phase === 'done') return doneHTML(v, tiers)
  const chat = v.chat
  const busy = v.phase === 'busy'
  return `<form class="inv-f" novalidate>
      ${chat ? `<p class="lk-help">You'll get a link to send ${esc(chat.name)} on ${esc(chat.netName)}. It only works for them.</p>`
        : `<label class="inv-l" for="inv-mail">Their email on Waffles</label>
      <input id="inv-mail" class="lk-in inv-mail" name="email" type="email" autocomplete="off" spellcheck="false" placeholder="name@example.com" value="${esc(v.email)}">
      <p class="lk-help">Leave it empty to get a link you can send them.</p>`}
      <p class="inv-l">How do you know them?</p>
      <p class="lk-help">It decides what your AIs share, both ways. They see it before they accept.</p>
      ${levels(tiers, v.tier)}
      ${v.error ? `<p class="pc-err" role="alert">${esc(v.error)}</p>` : ''}
      <button class="btn-dark lk-go" type="submit" ${v.tier && !busy ? '' : 'disabled'}>${busy ? 'One moment…' : goLabel(v.email)}</button>
    </form>
    ${chat ? '' : `<button class="btn-text lk-alt" data-inv-group="1" ${busy ? 'disabled' : ''}>Get a link for a whole group chat instead</button>`}
    ${chat ? '' : sentHTML(sent, tiers)}`
}

function doneHTML(v, tiers) {
  const m = v.made
  const level = (tiers.find(([t]) => t === m.tier) || [])[1] || 'Team'
  const c = v.chat
  const [head, body] = m.email
    ? [`Asked ${m.email}`, 'If they use Waffles, it\'s in their app now, and you\'re connected when they accept. If they don\'t yet, send them this link: it works once they sign up with that address.']
    : m.kind === 'group'
    ? ['A link for the group chat', 'Post it in the group. Everyone who opens it joins you, up to 100 people, for 30 days.']
    : [c ? `Send this to ${c.name}` : 'Send this to one person', `In a private chat${c ? ` on ${c.netName}` : ' with them'}. It only works for them: if Waffles can't tell that it's them, it asks you here.`]
  // Their chat with the words typed in; WhatsApp asks who to send to when it isn't one chat.
  const open = m.email ? `mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent('Join me on Waffles')}&body=${encodeURIComponent(m.text || m.url)}`
    : m.open || (!c || c.network === 'whatsapp' ? `https://wa.me/?text=${encodeURIComponent(m.text || m.url)}` : '')
  return `<div class="inv-done"><p class="inv-h">${esc(head)}</p><p class="lk-help">${esc(body)}</p>
      <span class="invite-url"><code>${esc(m.url)}</code></span>
      <div class="lk-a inv-a">${open ? `<button class="btn-dark" data-url="${esc(open)}">${m.email ? 'Write an email' : c ? 'Open it in WhatsApp' : 'Send on WhatsApp'}</button>` : ''}<button class="${open ? 'btn-line' : 'btn-dark'}" data-copy="${esc(m.email || m.kind === 'group' || !m.text ? m.url : m.text)}">Copy</button></div>
      <p class="pc-note">You'll have each other as <b>${esc(level)}</b>.</p></div>`
}

function sentHTML(all, tiers) {
  const sent = all.filter((i) => i.kind === 'group' || !i.uses) // a personal one that was taken has done its job
  if (!sent.length) return ''
  const name = (t) => (tiers.find(([x]) => x === t) || [])[1] || ''
  return `<div class="inv-sent"><p class="inv-l">Invites you've sent</p><ul>${sent.map((i) => `<li><span><b>${esc(i.email || i.label || i.for || (i.kind === 'group' ? 'Group link' : 'Link'))}</b><small>${esc(name(i.tier))} · ${esc(day(i.at))}${i.uses ? ` · ${i.uses} joined` : ''}</small></span><button class="btn-text" data-inv-cancel="${esc(i.code)}">Take back</button></li>`).join('')}</ul></div>`
}
