// "Your account": what the website's account page does, in the window (node/src/account.ts).
// What runs in the browser (linking Slack and the like, signing in, deleting) is a press away.
import { helpers } from '../../shared/shapes.js'
import { I, netGlyph } from './icons.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const last = (t) => { const d = Math.floor((Date.now() - t) / 86400_000); return d ? `Last seen ${d === 1 ? 'yesterday' : `${d} days ago`}` : `Last seen at ${helpers.time(t)}` }

// v: { data?, busy?: what is being done, error?, sure?: what is asked again before it is done, made?: a group's link }
export function accountHTML(v) {
  if (!v.data) return v.error ? `<p class="pc-err" role="alert">${esc(v.error)}</p>` : '<div class="lk-wait"><span class="ell"><i></i><i></i><i></i></span></div>'
  const a = v.data, busy = v.busy ? 'disabled' : ''
  // Twice for what can't be undone by pressing again.
  const twice = (id, label, sure) => v.sure === id ? `<button class="btn-dark" data-acct="${esc(id)}" ${busy}>${esc(sure)}</button><button class="btn-text" data-acct-sure="">Keep</button>` : `<button class="btn-text" data-acct-sure="${esc(id)}" ${busy}>${esc(label)}</button>`
  const computers = a.computers.map((c) => `<li><span><b>${esc(c.name)}</b><small>${c.this ? 'This computer' : c.online ? 'Online' : c.lastSeen ? esc(last(c.lastSeen)) : 'Never connected'}</small></span>${c.this ? '' : twice(`remove_computer:${c.id}`, 'Remove', 'Remove it')}</li>`).join('')
  const known = a.knownAs.map((k) => `<li><span class="ac-net">${k.channel === 'email' ? I.mail : netGlyph(k.channel, 15)}</span><span><b>${esc(k.value)}</b><small>${esc(k.app)}${k.checked ? '' : ' · from your app'}</small></span></li>`).join('')
  const missing = a.canLink || []
  const groups = a.groups.map((g) => `<li><span><b>${esc(g.title)}</b><small>${g.people === 1 ? 'Only you so far' : `${esc(g.people)} people`}</small></span><button class="btn-text" data-copy="${esc(g.link)}">Copy link</button>${g.yours ? twice(`group_link:${g.id}`, 'New link', 'Stop the old one') : ''}${twice(`leave_group:${g.id}`, 'Leave', 'Leave it')}</li>`).join('')
  return `<div class="acct">
      <form class="ac-name" novalidate><label class="inv-l" for="ac-name">Your name, as your contacts see it</label>
        <span><input id="ac-name" class="lk-in inv-mail" name="acct-name" maxlength="80" autocomplete="off" value="${esc(a.name)}"><button class="btn-dark" type="submit" ${busy}>Save</button></span></form>
      <p class="lk-help">Signed in as ${esc(a.email)}.</p>
      ${v.error ? `<p class="pc-err" role="alert">${esc(v.error)}</p>` : ''}
      <p class="inv-l">Your computers</p><ul class="ac-l">${computers}</ul>
      <p class="inv-l">Who you are to your contacts</p><p class="lk-help">Only they and their AIs see these.</p><ul class="ac-l">${known}</ul>
      ${missing.length ? `<button class="btn-line" data-url="${esc(a.pages.link)}">Link ${esc(missing.join(', ').replace(/, ([^,]*)$/, ' or $1'))}</button>` : ''}
      <p class="inv-l">Your Waffles groups</p><p class="lk-help">One link connects everyone who opens it with each other.</p>
      ${groups ? `<ul class="ac-l">${groups}</ul>` : ''}
      ${v.made ? `<p class="lk-help"><b>${esc(v.made.title)}</b> is ready. Send its link to the people in it.</p><span class="invite-url"><code>${esc(v.made.link)}</code><button class="btn-dark" data-copy="${esc(v.made.link)}">Copy</button></span>` : ''}
      <form class="ac-group" novalidate><input class="lk-in inv-mail" name="acct-group" maxlength="80" autocomplete="off" placeholder="A new group’s name" aria-label="A new group’s name"><button class="btn-line" type="submit" ${busy}>Make it</button></form>
      <div class="ac-web"><button class="btn-text" data-url="${esc(a.pages.sign_in)}">How you sign in</button><button class="btn-text" data-url="${esc(a.pages.delete)}">Delete your account</button></div>
    </div>`
}
