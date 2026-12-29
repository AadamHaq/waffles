// "Your account" in the window: what is there, and that nothing is removed on one press.
import { expect, test } from 'bun:test'
import { accountHTML } from '../src/account.js'

const data = {
  name: 'Leo', email: 'leo@example.com',
  computers: [{ id: 'd1', name: 'Laptop', this: true, online: true }, { id: 'd2', name: 'Old one', online: false, lastSeen: Date.now() - 12 * 86400_000 }],
  knownAs: [{ channel: 'email', app: 'Email', value: 'leo@example.com', checked: true }, { channel: 'whatsapp', app: 'WhatsApp', value: '+44', checked: false }],
  canLink: ['Slack', 'Discord', 'Microsoft'],
  groups: [{ id: 'g1', title: 'Mine', people: 1, link: 'https://x/g/1', yours: true }, { id: 'g2', title: 'Theirs', people: 3, link: 'https://x/g/2' }],
  pages: { link: 'https://x/account#linked', sign_in: 'https://x/account#signing-in', delete: 'https://x/contact?topic=delete' },
}

test('this computer has no Remove; another one asks twice', () => {
  const html = accountHTML({ data })
  expect(html).toContain('This computer')
  expect(html).toContain('Last seen 12 days ago')
  expect(html).not.toContain('remove_computer:d1')
  expect(html).toContain('data-acct-sure="remove_computer:d2"')
  expect(html).not.toContain('data-acct="') // nothing that acts at once
  const sure = accountHTML({ data, sure: 'remove_computer:d2' })
  expect(sure).toContain('data-acct="remove_computer:d2"')
  expect(sure.match(/data-acct="/g)).toHaveLength(1)
})

test('only what the website can link is offered, and only a group\'s maker can replace its link', () => {
  expect(accountHTML({ data })).toContain('Link Slack, Discord or Microsoft')
  expect(accountHTML({ data: { ...data, canLink: [] } })).not.toContain('Link ')
  expect(accountHTML({ data })).toContain('group_link:g1')
  expect(accountHTML({ data })).not.toContain('group_link:g2')
  expect(accountHTML({ data })).toContain('Only you so far')
})

test('loading, failing, and names that are not markup', () => {
  expect(accountHTML({})).toContain('lk-wait')
  expect(accountHTML({ error: 'Couldn\'t reach it' })).toContain('role="alert"')
  const bad = '"><img src=x onerror=alert(1)>'
  const html = accountHTML({ data: { ...data, name: bad, email: bad, canLink: [bad], computers: [{ id: bad, name: bad }], knownAs: [{ channel: bad, app: bad, value: bad }], groups: [{ id: bad, title: bad, people: bad, link: bad, yours: true }], pages: { link: bad, sign_in: bad, delete: bad } }, error: bad, made: { title: bad, link: bad } })
  expect(html).not.toContain('<img src=x')
})
