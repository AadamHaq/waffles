// The wrong person is never answered by a press that was meant for somebody else, or for nothing.
import { expect, test } from 'bun:test'
import { careful } from '../src/careful.js'

// Rows of a list, top to bottom, each with a button; drawn again, every button is a new one, as with innerHTML.
function list(moment) {
  let shown = []
  const button = (dataset, top) => {
    const attrs = {}
    return { dataset, matches: () => true, getBoundingClientRect: () => ({ left: 40, top }), setAttribute: (k, v) => { attrs[k] = v }, removeAttribute: (k) => { delete attrs[k] }, getAttribute: (k) => attrs[k] ?? null }
  }
  const presses = careful({ querySelectorAll: () => shown }, moment)
  return { presses, draw: (...ids) => { shown = ids.map((ask, i) => button({ ask, yes: '1' }, 100 + i * 150)); presses.look() }, at: (i) => shown[i] }
}
const click = (n = 1) => ({ detail: n })
const plain = { matches: () => false }
const settled = () => Bun.sleep(1)

test('a double-click answers for one person, though the next has moved up under it', async () => {
  const l = list(0) // even when nothing has to wait
  l.draw('Tom', 'Priya', 'Marta'); await settled()
  expect(l.presses.press(l.at(0), click(1))).toBe(true)
  l.draw('Priya', 'Marta')
  expect(l.presses.press(l.at(0), click(2))).toBe(false)
  expect(l.presses.press(l.at(0), click(3))).toBe(false)
  await settled()
  expect(l.presses.press(l.at(0), click(1))).toBe(true) // a new press is meant
})

test('nor does the second half of one that opened, closed or pressed something else', () => {
  const l = list(0)
  l.draw('Tom')
  expect(l.presses.press(plain, click(1))).toBe(true)
  expect(l.presses.press(l.at(0), click(2))).toBe(false)
  expect(l.presses.press(null, click(1))).toBe(true) // beside a card, which closes it
  expect(l.presses.press(l.at(0), click(2))).toBe(false)
  expect(l.presses.press(plain, click(2))).toBe(true) // everything else takes both halves, as ever
})

test('when someone new asks as you press, the press is nobody\'s, and a moment later it counts', async () => {
  const l = list(40)
  l.draw('Marta', 'Sam'); await Bun.sleep(60)
  l.draw('Stranger', 'Marta', 'Sam')
  expect(l.at(0).getAttribute('aria-disabled')).toBe('true') // and it shows
  expect(l.presses.press(l.at(0), click(1))).toBe(false)
  expect(l.presses.press(l.at(1), click(1))).toBe(false) // Marta is where Sam was
  await Bun.sleep(60)
  expect(l.at(1).getAttribute('aria-disabled')).toBe(null)
  expect(l.presses.press(l.at(1), click(2))).toBe(true) // still clicking: none of it had done anything yet
  expect(l.presses.press(l.at(0), click(3))).toBe(false) // and now it has
})

test('who stays in place can be answered at once, however often the list is drawn again', async () => {
  const l = list(40)
  l.draw('Marta', 'Sam'); await Bun.sleep(60)
  l.draw('Marta', 'Sam', 'Someone new')
  expect(l.at(0).getAttribute('aria-disabled')).toBe(null)
  expect(l.at(2).getAttribute('aria-disabled')).toBe('true')
  await Bun.sleep(20)
  l.draw('Marta', 'Sam', 'Someone new') // drawn again halfway: it waits for the rest, not from the start
  expect(l.at(2).getAttribute('aria-disabled')).toBe('true')
  await Bun.sleep(30)
  expect(l.at(2).getAttribute('aria-disabled')).toBe(null)
})

test('a list you opened yourself is ready at once; one that opened by itself waits', async () => {
  const l = list(40)
  l.presses.press(plain, click(1)) // the bell
  l.draw('Marta')
  expect(l.presses.press(l.at(0), click(1))).toBe(true)
  await settled()
  const other = list(40)
  other.draw('Marta')
  expect(other.presses.press(other.at(0), click(1))).toBe(false)
  // A press that drew nothing doesn't excuse what comes later.
  const third = list(40)
  third.presses.press(plain, click(1)); await settled()
  third.draw('Marta')
  expect(third.presses.press(third.at(0), click(1))).toBe(false)
})
