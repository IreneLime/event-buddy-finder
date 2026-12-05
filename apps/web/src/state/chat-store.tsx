import { notificationHref, notificationTitle } from '../lib/notification-display'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatServerEvents, ConversationMessage, ConversationSummary, NotificationItem } from '@event-buddy/contracts'
import { chatError, createChatApi, createChatSocket } from '../lib/chat-api'
import { ChatContext } from './chat-context'
import { useAuth } from './auth-store'
import { useEventStore } from './event-store'

type MessageDeletion = Parameters<ChatServerEvents['message:deleted']>[0]

interface PreviewChanges {
  messages: Map<string, ConversationMessage>
  deleted: Set<string>
}

function mergeAlerts(current: NotificationItem[], incoming: NotificationItem[]) {
  const items = new Map(current.map((item) => [item.id, item]))
  for (const item of incoming) {
    items.set(item.id, { ...item, readAt: item.readAt ?? items.get(item.id)?.readAt })
  }
  return [...items.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id, undefined, { numeric: true }))
}

function browserPermission() { return typeof Notification === 'undefined' ? 'unsupported' as const : Notification.permission }

function latestMessage(a: ConversationMessage | undefined, b: ConversationMessage | undefined) {
  if (!a) return b
  if (!b) return a
  return (a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id, undefined, { numeric: true })) >= 0 ? a : b
}

function sortConversations(items: ConversationSummary[]) {
  return items.sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt))
}

export function ChatStoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return <ChatSession key={user?.id ?? 'signed-out'} userId={user?.id}>{children}</ChatSession>
}

function ChatSession({ userId, children }: { userId: string | undefined; children: ReactNode }) {
  const { events, refresh: refreshEvents } = useEventStore()
  const [chatApi] = useState(() => createChatApi(userId))
  const [socket] = useState(() => createChatSocket(userId))
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const conversationList = useRef<ConversationSummary[]>([])
  const pendingPreviews = useRef<PreviewChanges | null>(null)
  const replaceConversations = useCallback((items: ConversationSummary[]) => {
    conversationList.current = items
    setConversations(items)
  }, [])
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [nextNotificationCursor, setNextNotificationCursor] = useState<string>()
  const inboxWindow = useRef<{ nextCursor?: string; oldestLoadedId?: string }>({})
  const inboxRevision = useRef(0)
  const [liveAlerts, setLiveAlerts] = useState<NotificationItem[]>([])
  const [permission, setPermission] = useState(browserPermission)
  const preferenceKey = `event-buddy-browser-alerts:${userId ?? ''}`
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(() => {
    try { return browserPermission() === 'granted' && window.localStorage.getItem(preferenceKey) === 'true' }
    catch { return false }
  })
  const browserAlerts = useRef(browserAlertsEnabled)
  browserAlerts.current = browserAlertsEnabled
  const seenAlerts = useRef(new Set<string>())
  const [connected, setConnected] = useState(false)
  const [loading, setLoading] = useState(Boolean(userId))
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const generation = useRef(0)

  const refreshInbox = useCallback(async (request: number) => {
    while (request === generation.current) {
      const revisionAtStart = inboxRevision.current
      const { oldestLoadedId } = inboxWindow.current
      const first = await chatApi.notifications()
      const items = [...first.items]
      let page = first
      // Refresh through the oldest displayed page so new alerts cannot push
      // already loaded items out of the inbox or leave a gap between pages.
      while (oldestLoadedId && page.nextCursor && !page.items.some(({ id }) => id === oldestLoadedId)) {
        if (request !== generation.current || revisionAtStart !== inboxRevision.current) break
        page = await chatApi.notifications(page.nextCursor)
        items.push(...page.items)
      }
      if (request !== generation.current) return
      // The inbox and its unread count come from the same refresh. If a live
      // alert or a read arrived mid-request, fetch a current snapshot.
      if (revisionAtStart !== inboxRevision.current) continue
      let next = page.nextCursor
      const boundary = oldestLoadedId ? items.findIndex(({ id }) => id === oldestLoadedId) : -1
      if (boundary >= 0 && boundary < items.length - 1) {
        // The inbox API accepts the last displayed notification ID as its cursor.
        items.length = boundary + 1
        next = oldestLoadedId
      }
      inboxWindow.current = { nextCursor: next, oldestLoadedId: oldestLoadedId ? items.at(-1)?.id : undefined }
      for (const item of items) seenAlerts.current.add(item.id)
      setNotifications(mergeAlerts([], items))
      setUnreadCount(first.unreadCount)
      setNextNotificationCursor(next)
      return
    }
  }, [chatApi])

  const refresh = useCallback(async () => {
    if (!userId) return
    const request = ++generation.current
    const changes: PreviewChanges = { messages: new Map(), deleted: new Set() }
    pendingPreviews.current = changes
    try {
      await Promise.all([
        chatApi.ListGroupChats().then((chats) => {
          if (request !== generation.current) return
          replaceConversations(sortConversations(chats.items.map((item) => {
            const saved = item.lastMessage && !changes.deleted.has(item.lastMessage.id) ? item.lastMessage : undefined
            return { ...item, lastMessage: latestMessage(saved, changes.messages.get(item.id)) }
          })))
        }).finally(() => {
          if (pendingPreviews.current === changes) pendingPreviews.current = null
        }),
        refreshInbox(request),
      ])
      if (request === generation.current) setError('')
    } catch (error) { if (request === generation.current) setError(chatError(error)) }
    finally { if (request === generation.current) setLoading(false) }
  }, [chatApi, refreshInbox, replaceConversations, userId])

  // RSVP/event changes from the events API invalidate chat membership as well.
  useEffect(() => {
    if (!userId) return
    setRevision((value) => value + 1)
    void refresh()
  }, [events, refresh, userId])

  async function markNotificationRead(id: string) {
    const updated = await chatApi.readNotification(id)
    inboxRevision.current += 1
    setLiveAlerts((current) => current.filter((item) => item.id !== id))
    setNotifications((current) => mergeAlerts(current, [updated]))
    await refresh()
  }

  async function markAllNotificationsRead() {
    await chatApi.readAllNotifications()
    await refresh()
  }

  async function loadMoreNotifications() {
    let before = inboxWindow.current.nextCursor
    while (before) {
      const revisionAtStart = inboxRevision.current
      const page = await chatApi.notifications(before)
      const current = inboxWindow.current
      if (before === current.nextCursor && revisionAtStart === inboxRevision.current) {
        inboxRevision.current += 1
        inboxWindow.current = {
          nextCursor: page.nextCursor,
          oldestLoadedId: page.items.at(-1)?.id ?? current.oldestLoadedId,
        }
        for (const item of page.items) seenAlerts.current.add(item.id)
        setNotifications((items) => mergeAlerts(items, page.items))
        setNextNotificationCursor(page.nextCursor)
        return
      }
      before = current.nextCursor
    }
  }

  async function setBrowserAlerts(enabled: boolean) {
    const result = enabled && browserPermission() !== 'unsupported' ? await Notification.requestPermission() : browserPermission()
    setPermission(result)
    const allowed = enabled && result === 'granted'
    setBrowserAlertsEnabled(allowed)
    try { window.localStorage.setItem(preferenceKey, String(allowed)) } catch { /* Preference remains available in this tab. */ }
  }

  useEffect(() => {
    if (!userId) return
    const connect = () => { setConnected(true); setRevision((value) => value + 1); void refresh() }
    const disconnect = () => setConnected(false)
    const failure = (error: Error) => { setConnected(false); setError(chatError(error)); setLoading(false) }
    const changed = () => { setRevision((value) => value + 1); void refresh() }
    const message = (incoming: ConversationMessage) => {
      const pending = pendingPreviews.current
      if (pending?.deleted.has(incoming.id)) return
      const current = conversationList.current
      if (!current.some((item) => item.id === incoming.conversationId)) { void refresh(); return }
      if (pending) {
        const previous = pending.messages.get(incoming.conversationId)
        pending.messages.set(incoming.conversationId, latestMessage(previous, incoming) ?? incoming)
      }
      replaceConversations(sortConversations(current.map((item) => item.id === incoming.conversationId
        ? { ...item, lastMessage: latestMessage(item.lastMessage, incoming) } : item)))
    }
    const messageDeleted = ({ conversationId, messageId }: MessageDeletion) => {
      const pending = pendingPreviews.current
      pending?.deleted.add(messageId)
      if (pending?.messages.get(conversationId)?.id === messageId) pending.messages.delete(conversationId)
      const current = conversationList.current
      if (current.some((item) => item.id === conversationId && item.lastMessage?.id === messageId)) {
        replaceConversations(sortConversations(current.map((item) => item.id === conversationId
          ? { ...item, lastMessage: undefined } : item)))
      }
    }
    const notificationsChanged = () => { inboxRevision.current += 1; void refresh() }
    const notificationCreated = (notification: NotificationItem) => {
      if (!seenAlerts.current.has(notification.id)) {
        seenAlerts.current.add(notification.id)
        inboxRevision.current += 1
        setNotifications((current) => mergeAlerts(current, [notification]))
        setLiveAlerts((current) => [...current, notification].slice(-3))
        if (!notification.readAt) setUnreadCount((count) => count + 1)
        if (browserAlerts.current && browserPermission() === 'granted') {
          try {
            const alert = new Notification(notificationTitle(notification), { body: notification.message, tag: notification.id })
            alert.onclick = () => { window.focus(); window.location.assign(notificationHref(notification)); alert.close() }
          } catch { /* The saved in-app alert still works if the browser rejects desktop notifications. */ }
        }
      }
      if (notification.kind !== 'chat_message') {
        void refresh()
        void refreshEvents()
      }
    }
    socket.on('connect', connect).on('disconnect', disconnect).on('connect_error', failure)
    socket.on('conversations:changed', changed).on('message:created', message).on('message:deleted', messageDeleted)
    socket.on('notification:created', notificationCreated).on('notifications:changed', notificationsChanged)
    socket.connect()
    return () => {
      generation.current += 1
      pendingPreviews.current = null
      socket.off('connect', connect).off('disconnect', disconnect).off('connect_error', failure)
      socket.off('conversations:changed', changed).off('message:created', message).off('message:deleted', messageDeleted)
      socket.off('notification:created', notificationCreated).off('notifications:changed', notificationsChanged)
      socket.disconnect()
    }
  }, [refresh, refreshEvents, replaceConversations, socket, userId])

  return <ChatContext.Provider value={{ userId, api: chatApi, socket, conversations, notifications, unreadCount,
    nextNotificationCursor, liveAlerts, dismissAlert: (id) => setLiveAlerts((current) => current.filter((item) => item.id !== id)),
    markNotificationRead, markAllNotificationsRead, loadMoreNotifications, browserAlertsEnabled,
    browserPermission: permission, setBrowserAlerts, connected, loading, error, revision, refresh }}>{children}</ChatContext.Provider>
}
