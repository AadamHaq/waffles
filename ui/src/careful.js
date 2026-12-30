// Buttons that answer for someone, or undo something: Accept, Not them, Take back, Leave it.
// A press can land on one it was never meant for. The list moves up when somebody has been answered, so the second
// half of a double-click would answer for the next person too; and it moves by itself when someone new asks, or when
// a row goes, just as you press. So the second half of a double-click never presses one of these, and one that has
// come to where it is by itself can't be pressed for a moment.
const CAREFUL = '[data-ask], [data-inv-cancel], [data-acct], [data-cal="remove"]'

export function careful(root, moment = 600) {
  let since = new Map() // this button, in this place → since when
  let byHand = false // what is being drawn answers a press
  let refused = false // the clicks of this run have done nothing so far
  const place = (b) => { const r = b.getBoundingClientRect(); return `${JSON.stringify(b.dataset)} ${Math.round(r.left)} ${Math.round(r.top)}` }
  return {
    // After anything was drawn.
    look(now = Date.now()) {
      const next = new Map()
      for (const b of root.querySelectorAll(CAREFUL)) {
        const at = place(b), from = since.get(at) ?? (byHand ? 0 : now), wait = from + moment - now
        next.set(at, from)
        if (wait <= 0) continue
        b.setAttribute('aria-disabled', 'true')
        clearTimeout(b.waits)
        b.waits = setTimeout(() => b.removeAttribute('aria-disabled'), wait)
      }
      since = next
    },
    // Every click, on a button or not: may it go through?
    press(b, e) {
      const first = e.detail < 2 || refused
      const yes = !b?.matches(CAREFUL) || (first && b.getAttribute('aria-disabled') !== 'true')
      refused = first && !yes
      if (yes) { byHand = true; setTimeout(() => { byHand = false }) }
      return yes
    },
  }
}
