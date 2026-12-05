import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChatServer } from '../../../services/chat-api/src/app'
import { HttpError } from '../../../services/chat-api/src/errors'
import { createDemoStore } from '../../../services/chat-api/src/seed'
import type { ConversationMessage, NotificationItem } from '@event-buddy/contracts'
import type { ChatState } from '../src/state/chat-context'

const server = createChatServer({ devMode: true })
let auth: typeof import('../src/state/auth-store')
let chat: typeof import('../src/state/chat-store')
let context: typeof import('../src/state/chat-context')
let pages: typeof import('../src/pages/chats-page')
let profiles: typeof import('../src/pages/profile-page')
let events: typeof import('../src/state/event-store')
let client: typeof import('../src/lib/chat-api')
let session: ChatState

beforeAll(async () => {
  await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve))
  const address = server.httpServer.address()
  if (!address || typeof address === 'string') throw new Error('Chat test server did not start')
  vi.stubEnv('VITE_CHAT_API_URL', `http://127.0.0.1:${address.port}`)
  auth = await import('../src/state/auth-store')
  chat = await import('../src/state/chat-store')
  context = await import('../src/state/chat-context')
  pages = await import('../src/pages/chats-page')
  profiles = await import('../src/pages/profile-page')
  events = await import('../src/state/event-store')
  client = await import('../src/lib/chat-api')
  // jsdom has no scrolling layout; the behavior under test is identity and messages.
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

beforeEach(() => {
  window.localStorage.clear()
  server.service.store = createDemoStore()
})

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await waitFor(() => expect(connectedUsers()).toEqual([]))
})

afterAll(async () => {
  vi.unstubAllEnvs()
  await new Promise<void>((resolve) => server.io.close(() => resolve()))
})

function connectedUsers() {
  return [...server.io.sockets.sockets.values()].map((socket) => socket.data.userId).sort()
}

function AccountControls() {
  const { signIn, signOut } = auth.useAuth()
  return <>
    {['cathy', 'mina', 'alex', 'nadia'].map((id) => <button key={id} onClick={() => signIn(`${id}@example.test`, '123')}>Log in as {id}</button>)}
    <button onClick={signOut}>Log out</button>
  </>
}

function SessionProbe() {
  session = context.useChatStore()
  return <button onClick={() => void session.refresh()}>Refresh chat</button>
}

function mountPage(detail = false, conversationId = 'mina-dm') {
  const { AuthProvider } = auth
  const { ChatStoreProvider } = chat
  const { EventStoreProvider } = events
  const { ChatPage, ChatsPage } = pages
  render(<StrictMode><AuthProvider>
    <AccountControls />
    <EventStoreProvider><MemoryRouter initialEntries={[`/chats/${conversationId}`]}>
      <ChatStoreProvider><SessionProbe /><Routes>
        <Route path="/chats/:conversationId" element={detail ? <ChatPage /> : <ChatsPage />} />
      </Routes></ChatStoreProvider>
    </MemoryRouter></EventStoreProvider>
  </AuthProvider></StrictMode>)
}

function mountProfile(userId = 'mina') {
  render(<StrictMode><auth.AuthProvider><AccountControls /><events.EventStoreProvider>
    <MemoryRouter initialEntries={[`/profile/${userId}`]}><chat.ChatStoreProvider><SessionProbe /><Routes>
      <Route path="/profile/:userId" element={<profiles.ProfilePage />} />
      <Route path="/chats/:conversationId" element={<pages.ChatPage />} />
    </Routes></chat.ChatStoreProvider></MemoryRouter>
  </events.EventStoreProvider></auth.AuthProvider></StrictMode>)
}

async function logIn(id: string) {
  fireEvent.click(screen.getByRole('button', { name: `Log in as ${id}` }))
  await waitFor(() => {
    expect(session.userId).toBe(id)
    expect(session.connected).toBe(true)
    expect(session.loading).toBe(false)
    expect(connectedUsers()).toEqual([id])
  })
}

function senderOf(body: string) {
  const bubble = within(screen.getByRole('log', { name: 'Conversation messages' })).getByText(body)
  return within(bubble.closest('article')!).getByText(/ · /).textContent
}

async function waitForMessage(body: string) {
  const log = await screen.findByRole('log', { name: 'Conversation messages' })
  return within(log).findByText(body)
}

async function deliver(message: ConversationMessage) {
  await act(async () => {
    const received = new Promise<void>((resolve) => session.socket.once('message:created', () => resolve()))
    server.io.to('user:cathy').emit('message:created', message)
    await received
  })
}

describe('chat follows the signed-in account', () => {
  it('opens a DM from a public profile once even when conversations:changed arrives before the response', async () => {
    mountProfile()
    await logIn('cathy')
    const revision = session.revision
    const realDirect = session.api.direct
    const direct = vi.spyOn(session.api, 'direct').mockImplementation(async (target) => {
      const conversation = await realDirect(target)
      await waitFor(() => expect(session.revision).toBeGreaterThan(revision))
      return conversation
    })
    fireEvent.click(screen.getByRole('button', { name: 'Message Mina' }))
    const composer = await screen.findByRole('textbox', { name: 'Write a message' })
    expect(direct).toHaveBeenCalledExactlyOnceWith('mina')
    const peer = client.createChatSocket('mina')
    try {
      peer.connect()
      await waitFor(() => expect(peer.connected).toBe(true))
      const received = new Promise<ConversationMessage>((resolve) => peer.once('message:created', resolve))
      fireEvent.change(composer, { target: { value: 'First message from your public profile' } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
      expect((await received).body).toBe('First message from your public profile')
      await waitForMessage('First message from your public profile')
      expect(direct).toHaveBeenCalledTimes(1)
    } finally { peer.disconnect() }
  })

  it('shows a failed DM initiation without looping and retries only when requested', async () => {
    mountProfile('nadia')
    await logIn('cathy')
    const errorMessage = 'The chat service is temporarily unavailable.'
    const direct = vi.spyOn(server.service, 'direct').mockImplementationOnce(() => {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', errorMessage)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Message Nadia' }))
    expect((await screen.findByRole('alert')).textContent).toBe(errorMessage)
    expect(direct).toHaveBeenCalledExactlyOnceWith('cathy', 'nadia')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('heading', { name: 'Message request sent' })
    expect(direct).toHaveBeenCalledTimes(2)
    expect(direct).toHaveBeenNthCalledWith(2, 'cathy', 'nadia')
  })

  it('updates and sorts known chat previews without fetching the list or inbox, including duplicate and older deliveries', async () => {
    for (let index = 0; index < 25; index++) server.service.CreateGroupChat(`preview-event-${index}`, `Event ${index}`, 'cathy')
    mountPage()
    await logIn('cathy')
    expect(session.conversations.length).toBeGreaterThanOrEqual(25)
    const list = vi.spyOn(session.api, 'ListGroupChats').mockRejectedValue(new Error('Known messages must not reload the chat list'))
    const inbox = vi.spyOn(session.api, 'notifications').mockRejectedValue(new Error('Chat messages must not reload the inbox'))
    const previous = session.conversations.find((item) => item.id === 'chat-night-market')!.lastMessage!
    const incoming = server.service.send('chat-night-market', 'mina', 'New preview from Mina')
    incoming.id = '8'
    await deliver(incoming)
    expect(session.conversations[0].id).toBe(incoming.conversationId)
    expect(session.conversations[0].lastMessage).toEqual(incoming)
    await deliver(incoming)
    await deliver(previous)
    expect(session.conversations[0].lastMessage).toEqual(incoming)
    // PostgreSQL timestamps are exposed with millisecond precision; numeric IDs
    // break ties so a delayed packet cannot replace a later message's preview.
    await deliver({ ...incoming, id: '10', body: 'Later tied message' })
    await deliver({ ...incoming, id: '9', body: 'Earlier tied message' })
    expect(session.conversations[0].lastMessage?.body).toBe('Later tied message')
    await act(async () => { await client.sendChatMessage(session.socket, 'mina-dm', 'My own live preview') })
    await waitFor(() => expect(session.conversations[0].lastMessage?.body).toBe('My own live preview'))
    expect(list).not.toHaveBeenCalled()
    expect(inbox).not.toHaveBeenCalled()
  })

  it('fetches the list for an unknown chat and removes withdrawn chats on membership changes', async () => {
    mountPage()
    await logIn('cathy')
    const list = vi.spyOn(session.api, 'ListGroupChats')
    list.mockResolvedValueOnce({ items: session.conversations.filter((item) => item.id !== 'chat-night-market') })
    await act(async () => { await session.refresh() })
    expect(session.conversations.some((item) => item.id === 'chat-night-market')).toBe(false)
    list.mockClear()
    const incoming = server.service.send('chat-night-market', 'mina', 'Discover this chat')
    await deliver(incoming)
    await waitFor(() => expect(session.conversations.find((item) => item.id === incoming.conversationId)?.lastMessage).toEqual(incoming))
    expect(list).toHaveBeenCalledTimes(1)

    list.mockClear()
    server.service.participate('night-market', 'cathy', 'withdrawn')
    await act(async () => { server.io.to('user:cathy').emit('conversations:changed') })
    await waitFor(() => expect(session.conversations.some((item) => item.id === incoming.conversationId)).toBe(false))
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('keeps a live preview when an older list response finishes afterward', async () => {
    mountPage()
    await logIn('cathy')
    const snapshot = await session.api.ListGroupChats()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(session.api, 'ListGroupChats').mockImplementationOnce(async () => { await gate; return snapshot })
    const refreshing = session.refresh()
    try {
      const incoming = server.service.send('chat-night-market', 'mina', 'Newer than the list snapshot')
      await deliver(incoming)
      expect(session.conversations[0].lastMessage).toEqual(incoming)
      await act(async () => { release(); await refreshing })
      expect(session.conversations[0].lastMessage).toEqual(incoming)
    } finally { await act(async () => { release(); await refreshing }) }
  })

  it('replaces a deleted latest message with the previous preview', async () => {
    mountPage(true)
    await logIn('cathy')
    const previous = session.conversations.find((item) => item.id === 'mina-dm')?.lastMessage
    let sent!: ConversationMessage
    await act(async () => { sent = await client.sendChatMessage(session.socket, 'mina-dm', 'Delete this preview') })
    await waitForMessage(sent.body)
    await waitFor(() => expect(session.conversations.find((item) => item.id === sent.conversationId)?.lastMessage).toEqual(sent))
    await act(async () => { await session.api.deleteMessage(sent.conversationId, sent.id) })
    await waitFor(() => {
      expect(screen.queryByText(sent.body)).toBeNull()
      expect(session.conversations.find((item) => item.id === sent.conversationId)?.lastMessage).toEqual(previous)
    })
  })

  it('uses the saved preview when a message was deleted during a disconnect', async () => {
    const previous = server.service.GetGroupChat('mina-dm', 'cathy').lastMessage
    const latest = server.service.send('mina-dm', 'mina', 'Deleted during a disconnect')
    mountPage()
    await logIn('cathy')
    expect(session.conversations.find((item) => item.id === latest.conversationId)?.lastMessage).toEqual(latest)
    await act(async () => { session.socket.disconnect() })
    server.service.deleteMessage(latest.conversationId, 'mina', latest.id)
    await act(async () => { session.socket.connect() })
    await waitFor(() => expect(session.conversations.find((item) => item.id === latest.conversationId)?.lastMessage).toEqual(previous))
  })

  for (const conversationId of ['mina-dm', 'chat-night-market']) {
    it(`${conversationId}: renders another user's live messages without reloading history or losing the draft`, async () => {
      mountPage(true, conversationId)
      await logIn('cathy')
      const transcript = await screen.findByRole('log', { name: 'Conversation messages' })
      const composer = screen.getByRole('textbox', { name: 'Write a message' })
      fireEvent.change(composer, { target: { value: 'My unsent plan' } })
      const history = vi.spyOn(session.api, 'GetGroupChat').mockRejectedValue(new Error('Live messages must arrive through the socket'))
      const peer = client.createChatSocket('mina')
      try {
        peer.connect()
        await waitFor(() => expect(peer.connected).toBe(true))
        const unrelatedId = conversationId === 'mina-dm' ? 'chat-night-market' : 'mina-dm'
        await act(async () => { await client.sendChatMessage(peer, unrelatedId, 'A different conversation') })
        let sent!: Awaited<ReturnType<typeof client.sendChatMessage>>
        await act(async () => { sent = await client.sendChatMessage(peer, conversationId, 'Meet me at the entrance') })
        await within(transcript).findByText('Meet me at the entrance')
        expect(within(transcript).queryByText('A different conversation')).toBeNull()
        // Repeat delivery must not render the same message twice.
        await act(async () => {
          const received = new Promise<void>((resolve) => session.socket.once('message:created', () => resolve()))
          server.io.to('user:cathy').emit('message:created', sent)
          await received
        })
        expect(within(transcript).getAllByText(sent.body)).toHaveLength(1)
        expect(history).not.toHaveBeenCalled()
        expect(screen.getByRole('log', { name: 'Conversation messages' })).toBe(transcript)
        expect(screen.getByRole('textbox', { name: 'Write a message' })).toBe(composer)
        expect(composer).toHaveProperty('value', 'My unsent plan')
      } finally { peer.disconnect() }
    })
  }

  it('reloads missed chat history on socket reconnect while keeping the same page open', async () => {
    mountPage(true)
    await logIn('cathy')
    const transcript = await screen.findByRole('log', { name: 'Conversation messages' })
    const socket = session.socket
    const list = vi.spyOn(session.api, 'ListGroupChats')
    await act(async () => { socket.disconnect() })
    await waitFor(() => expect(session.connected).toBe(false))
    const message = server.service.send('mina-dm', 'mina', 'Sent while Cathy was offline')
    expect(within(transcript).queryByText(message.body)).toBeNull()
    await act(async () => { socket.connect() })
    await within(transcript).findByText(message.body)
    await waitFor(() => expect(session.conversations[0].lastMessage).toEqual(message))
    expect(list).toHaveBeenCalledTimes(1)
    expect(session.socket).toBe(socket)
    expect(screen.getByRole('log', { name: 'Conversation messages' })).toBe(transcript)
  })

  it('uses the saved Mina login immediately after a page reload', async () => {
    server.service.send('mina-dm', 'cathy', 'Previously sent by Cathy')
    window.localStorage.setItem('event-buddy-demo-user', 'mina')
    mountPage(true)
    await screen.findByRole('heading', { name: 'Cathy Chen', level: 1 })
    expect(senderOf('Previously sent by Cathy')).toMatch(/^Cathy Chen · /)
    await waitFor(() => expect(connectedUsers()).toEqual(['mina']))
  })

  it('shows Cathy by name for Mina, and sends as Mina after switching accounts', async () => {
    server.service.send('mina-dm', 'cathy', 'A message from Cathy')
    mountPage(true)
    await logIn('cathy')
    await waitForMessage('A message from Cathy')
    expect(senderOf('A message from Cathy')).toMatch(/^You · /)
    const oldSocket = session.socket

    await logIn('mina')
    await screen.findByRole('heading', { name: 'Cathy Chen', level: 1 })
    expect(senderOf('A message from Cathy')).toMatch(/^Cathy Chen · /)
    expect(senderOf('See you at the market!')).toMatch(/^You · /)
    expect(oldSocket.connected).toBe(false)

    fireEvent.change(screen.getByRole('textbox', { name: 'Write a message' }), { target: { value: 'Now speaking as Mina' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(server.service.history('mina-dm', 'mina').items.at(-1)?.senderUserId).toBe('mina'))
    await waitForMessage('Now speaking as Mina')
    expect(senderOf('Now speaking as Mina')).toMatch(/^You · /)

    await logIn('cathy')
    await screen.findByRole('heading', { name: 'Mina Park', level: 1 })
    expect(senderOf('Now speaking as Mina')).toMatch(/^Mina Park · /)
    expect(senderOf('A message from Cathy')).toMatch(/^You · /)
  })

  it('loads each demo account\'s own conversations and notifications', async () => {
    server.service.updateEvent('night-market', 'Updated market', 'event_updated', 'mina')
    mountPage()
    for (const id of ['cathy', 'mina', 'alex', 'nadia']) {
      await logIn(id)
      expect(session.conversations.map((item) => item.id)).toEqual(server.service.ListGroupChats(id).map((item) => item.id))
      expect(session.notifications.map((item) => item.id)).toEqual(server.service.inbox(id).map((item) => item.id))
    }
    expect(session.conversations.map((item) => item.id)).toEqual(['chat-gallery-evening'])
    expect(session.notifications).toEqual([])
    expect(screen.queryByText('Mina Park')).toBeNull()
    expect(screen.getByText('First Thursday Gallery Hop')).toBeTruthy()
  })

  it('keeps multiline drafts on Shift+Enter and IME confirmation, then sends on Enter', async () => {
    mountPage(true)
    await logIn('cathy')
    await screen.findByRole('heading', { name: 'Mina Park', level: 1 })
    const input = screen.getByRole('textbox', { name: 'Write a message' })
    const send = vi.spyOn(client, 'sendChatMessage')
    const body = 'First line\nSecond line'
    fireEvent.change(input, { target: { value: body } })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(send).not.toHaveBeenCalled()
    expect(input).toHaveProperty('value', body)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      const message = server.service.history('mina-dm', 'cathy').items.at(-1)
      expect(message?.body).toBe(body)
      expect(message?.senderUserId).toBe('cathy')
      expect(input).toHaveProperty('value', '')
    })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('ignores an old account\'s delayed response and clears the session on logout', async () => {
    const realFetch = globalThis.fetch
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    let delayed = false
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
      const response = await realFetch(url, options)
      if (String(url).endsWith('/ListGroupChats') && new Headers(options?.headers).get('x-demo-user-id') === 'cathy') {
        delayed = true
        await gate
      }
      return response
    })
    mountPage()
    fireEvent.click(screen.getByRole('button', { name: 'Log in as cathy' }))
    await waitFor(() => expect(delayed).toBe(true))
    const oldSocket = session.socket
    await logIn('mina')
    await act(async () => { release(); await gate })
    expect(session.userId).toBe('mina')
    expect(session.conversations.map((item) => item.title)).toContain('Cathy Chen')
    expect(session.conversations.map((item) => item.title)).not.toContain('Mina Park')
    expect(oldSocket.connected).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    await waitFor(() => expect(connectedUsers()).toEqual([]))
    expect(session.userId).toBeUndefined()
    expect(session.conversations).toEqual([])
    expect(session.notifications).toEqual([])
    const requests = fetchSpy.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Refresh chat' }))
    expect(fetchSpy.mock.calls.length).toBe(requests)
    expect(screen.queryByText('Cathy Chen')).toBeNull()
  })

  it('does not fall back to Cathy when no account is signed in', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await expect(client.createChatApi(undefined).ListGroupChats()).rejects.toThrow('Please sign in')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('inbox refresh', () => {
  function alert(id: number): NotificationItem {
    return { id: String(id), kind: 'chat_message', message: 'New chat alert', createdAt: new Date(id * 1_000).toISOString() }
  }

  it('keeps a live alert and its unread count when an older refresh finishes', async () => {
    mountPage()
    await logIn('cathy')
    const notification = alert(1)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const inbox = vi.spyOn(session.api, 'notifications')
      .mockImplementationOnce(async () => { await gate; return { items: [], unreadCount: 0 } })
      .mockResolvedValueOnce({ items: [notification], unreadCount: 1 })
    const pending = session.refresh()
    try {
      await act(async () => {
        const received = new Promise<void>((resolve) => session.socket.once('notification:created', () => resolve()))
        server.io.to('user:cathy').emit('notification:created', notification)
        await received
      })
      expect(session.notifications).toEqual([notification])
      expect(session.unreadCount).toBe(1)
      await act(async () => { release(); await pending })
      expect(inbox).toHaveBeenCalledTimes(2)
      expect(session.notifications).toEqual([notification])
      expect(session.unreadCount).toBe(1)
    } finally { await act(async () => { release(); await pending }) }
  })

  it('refreshes through earlier pages after a read, including when new alerts shift the pages', async () => {
    mountPage()
    await logIn('cathy')
    const read = { ...alert(5), readAt: new Date().toISOString() }
    const inbox = vi.spyOn(session.api, 'notifications')
      .mockResolvedValueOnce({ items: [alert(5), alert(4)], unreadCount: 5, nextCursor: '4' })
      .mockResolvedValueOnce({ items: [alert(3), alert(2)], unreadCount: 5, nextCursor: '2' })
      .mockResolvedValueOnce({ items: [alert(6), read], unreadCount: 5, nextCursor: '5' })
      .mockResolvedValueOnce({ items: [alert(4), alert(3)], unreadCount: 5, nextCursor: '3' })
      .mockResolvedValueOnce({ items: [alert(2), alert(1)], unreadCount: 5 })
      .mockResolvedValueOnce({ items: [alert(1)], unreadCount: 5 })
    vi.spyOn(session.api, 'readNotification').mockResolvedValueOnce(read)
    await act(async () => { await session.refresh() })
    await act(async () => { await session.loadMoreNotifications() })
    expect(session.notifications.map((item) => item.id)).toEqual(['5', '4', '3', '2'])
    await act(async () => { await session.markNotificationRead('5') })
    expect(inbox.mock.calls).toEqual([[], ['4'], [], ['5'], ['3']])
    expect(session.notifications).toEqual([alert(6), read, alert(4), alert(3), alert(2)])
    expect(session.unreadCount).toBe(5)
    expect(session.nextNotificationCursor).toBe('2')
    await act(async () => { await session.loadMoreNotifications() })
    expect(inbox).toHaveBeenLastCalledWith('2')
    expect(session.notifications.at(-1)).toEqual(alert(1))
    expect(session.nextNotificationCursor).toBeUndefined()
  })
})
