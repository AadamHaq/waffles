// Which chat in another app is with which Waffles contact.
//
// It is what lets the two agents help in the chat people already have: the
// overlay knows whose conversation is open, the always-on agent knows who a
// WhatsApp message went to, an answer about someone finds their chat.
//
// Set when an invite that was sent in the chat is taken by the person in it,
// or when this computer's person says two people are the same (./requests.ts).
// They can say that it isn't them after all, too.
// It stays on this computer: the server learns neither the chat nor its number.

import type { Json, Store } from './store'

const KEY = (userId: string, network: string) => `chat_of:${userId}:${network}`

export function chatLinks(store: Store) {
  // Before 25 Dec 2026 only WhatsApp chats were linked, under names of their own.
  for (const { key, value } of store.keys('wa_chat:')) { store.set(KEY(key.slice('wa_chat:'.length), 'whatsapp'), value); store.del(key) }
  for (const { key } of store.keys('wa_person:')) store.del(key)

  return {
    // Their chat on a network, or undefined.
    chatOf: (userId: string, network: string): string | undefined => store.get(KEY(userId, network)),
    // A chat is with one contact, and one chat on each network with them: it takes both from whatever was there.
    set: (userId: string, chat: Json) => {
      for (const { key, value } of store.keys('chat_of:')) if (value === chat.id) store.del(key)
      store.set(KEY(userId, chat.transport), chat.id)
    },
    drop: (chatId: string) => { for (const { key, value } of store.keys('chat_of:')) if (value === chatId) store.del(key) },
    // Every linked chat → the contact it is with. A person's id is their chat's on WhatsApp, Teams and iMessage.
    all: (): Map<string, string> => new Map(store.keys('chat_of:').map(({ key, value }) => [value, key.split(':')[1]])),
  }
}
export type ChatLinks = ReturnType<typeof chatLinks>
