// Starts the panel on a backend: main.js (what people get) passes the real
// connect(); dev.js passes the demo.
import { mount, SKELETON, gateHTML } from './ui.js'
import { teller, watchUse } from './used.js'

export async function run(connect) {
  const params = new URLSearchParams(location.search)
  // Headless screenshots can't advance entrance animations; show end states.
  if (/HeadlessChrome/.test(navigator.userAgent)) document.documentElement.classList.add('shot')

  const root = document.getElementById('waffles')
  root.innerHTML = SKELETON

  // Waffles is light only, whatever the host or the system says.
  const de = document.documentElement
  de.dataset.theme = 'light'
  de.style.colorScheme = 'light'

  // Signed out, or the node can't be reached: a proper screen that waits and
  // gets out of the way by itself once Waffles answers.
  let gateLink = null
  let conn, view
  const tell = teller(window.__WAFFLES__)
  const use = tell && watchUse(window, root, tell, { chatOf: (id) => conn?.state?.chats?.find((c) => c.id === id), inviting: () => view?.ui.link?.invite })
  let shown = null // the page there is instead of the chats, told once for as long as it is there
  function onWaiting(err, { openLink } = {}) {
    const what = err?.code === 'not_signed_in' ? 'sign_in' : 'not_answering'
    if (shown !== what) use?.shown(shown = what)
    gateLink = openLink || null
    root.dataset.layout = 'gate'
    root.innerHTML = gateHTML(err)
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gate-open],[data-gate-copy]')
    if (!b) return
    if (b.dataset.gateOpen) {
      const url = b.dataset.gateOpen
      if (gateLink) gateLink(url)
      else window.open(url, '_blank', 'noopener')
    } else {
      const text = b.dataset.gateCopy
      navigator.clipboard?.writeText(text).then(() => { b.textContent = 'Copied' }, () => {})
    }
  })

  try {
    conn = await connect({ onWaiting })
  } catch (e) {
    root.dataset.layout = 'gate'
    root.innerHTML = gateHTML(e, { fatal: true })
    use?.shown('other')
    throw e
  }
  if (root.dataset.layout === 'gate') { root.dataset.layout = 'panel'; root.innerHTML = SKELETON }
  view = mount(root, conn)
  window.__waffles = { conn, view }
  return { conn, view, params }
}
