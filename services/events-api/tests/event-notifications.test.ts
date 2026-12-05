import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import { io, type Socket } from 'socket.io-client'
import { createChatServer } from '../../chat-api/src/app.js'
import { PostgresNotifications } from '../../chat-api/src/notifications.js'

if (process.env.REQUIRE_EVENT_NOTIFICATION_TESTS === 'true' && !process.env.TEST_DATABASE_URL) {
  throw new Error('Set TEST_DATABASE_URL to run the persistent real-time notification tests.')
}

describe('persistent real-time event notifications', { skip: !process.env.TEST_DATABASE_URL }, () => {
  const databaseName = `event_buddy_notif_test_${process.pid}`
  const admin = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL })
  let database: pg.Pool
  let eventsPool: pg.Pool
  let eventsServer: Server
  let eventsOrigin: string
  let databaseUrl: string
  let chat: ReturnType<typeof createChatServer>
  let chatOrigin: string
  let eventId: string
  const sockets: Socket[] = []

  async function startChat() {
    chat = createChatServer({ devMode: true, notifications: new PostgresNotifications(databaseUrl, true) })
    chat.httpServer.listen(0, '127.0.0.1')
    await once(chat.httpServer, 'listening')
    chatOrigin = `http://127.0.0.1:${(chat.httpServer.address() as AddressInfo).port}`
  }

  before(async () => {
    await admin.query(`CREATE DATABASE ${databaseName}`)
    const url = new URL(process.env.TEST_DATABASE_URL!)
    url.pathname = `/${databaseName}`
    databaseUrl = url.toString()
    process.env.DATABASE_URL = databaseUrl
    process.env.ALLOW_DEV_AUTH = 'true'
    process.env.NODE_ENV = 'test'
    // Keep an explicitly empty value so Node's local .env loading cannot
    // restore a real Firebase project into this development-auth test.
    process.env.FIREBASE_PROJECT_ID = ''
    database = new pg.Pool({ connectionString: databaseUrl })
    for (const file of ['001_initial_schema.sql', '002_event_city_and_notes.sql', '003_realtime_event_notifications.sql', '004_consolidate_schema.sql', '005_chat_message_notifications.sql', '006_demo_image_object_keys.sql', '007_direct_message_requests.sql']) {
      await database.query(await readFile(new URL(`../../../database/migrations/${file}`, import.meta.url), 'utf8'))
    }
    await database.query(await readFile(new URL('../../../database/seeds/001_demo_data.sql', import.meta.url), 'utf8'))
    await database.query(`INSERT INTO app_users(firebase_uid, email, display_name) VALUES
      ('demo-former', 'former@example.test', 'Former attendee'),
      ('demo-declined', 'declined@example.test', 'Declined attendee')`)
    const { createEventsApp } = await import('../src/app.js')
    eventsPool = (await import('../src/db/pool.js')).pool
    eventsServer = createServer(createEventsApp())
    eventsServer.listen(0, '127.0.0.1')
    await once(eventsServer, 'listening')
    eventsOrigin = `http://127.0.0.1:${(eventsServer.address() as AddressInfo).port}`
  })

  beforeEach(async () => {
    const futureStart = new Date(Date.now() + 48 * 60 * 60_000).toISOString()
    const event = await eventApi('/events', 'POST', {
      title: 'Notification test event', description: 'A disposable event for notification integration tests.',
      startsAt: futureStart, locationName: 'Original venue', city: 'Toronto', categoryNames: ['Music'],
    }, 'mina', 201)
    eventId = event.id
    await database.query(`INSERT INTO event_participations(event_id, user_id, status) VALUES
      ($1, 'demo-mina', 'going'), ($1, 'demo-cathy', 'interested'), ($1, 'demo-alex', 'going'),
      ($1, 'demo-nadia', 'pending_approval'), ($1, 'demo-former', 'withdrawn'), ($1, 'demo-declined', 'declined')`, [eventId])
    await startChat()
  })

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect()
    await chat.close()
    await database.query('DELETE FROM events WHERE id = $1', [eventId])
  })

  after(async () => {
    await new Promise<void>((resolve) => eventsServer.close(() => resolve()))
    await eventsPool.end()
    await database.end()
    await admin.query(`DROP DATABASE ${databaseName}`)
    await admin.end()
  })

  async function eventApi(path: string, method = 'GET', body?: unknown, user = 'mina', expected = 200) {
    const response = await fetch(eventsOrigin + path, { method,
      headers: { Authorization: `Bearer dev:demo-${user}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined })
    const data = await response.json()
    assert.equal(response.status, expected, JSON.stringify(data))
    return data
  }

  async function inbox(user = 'cathy', path = '/me/notifications', method = 'GET', expected = 200) {
    const response = await fetch(chatOrigin + path, { method, headers: { 'x-demo-user-id': user } })
    const data = response.status === 204 ? undefined : await response.json()
    assert.equal(response.status, expected, JSON.stringify(data))
    return data
  }

  async function connect(user: string) {
    const socket = io(chatOrigin, { auth: { demoUserId: user }, transports: ['websocket'], reconnection: false, forceNew: true })
    sockets.push(socket)
    await once(socket, 'connect', { signal: AbortSignal.timeout(5_000) })
    return socket
  }

  async function alerts() {
    return (await database.query('SELECT * FROM notifications WHERE event_id = $1 ORDER BY id', [eventId])).rows
  }

  test('committed changes push saved alerts to interested, approved, and pending users', async () => {
    const cathy = await connect('cathy')
    const alex = await connect('alex')
    const nadia = await connect('nadia')
    const outsider = await connect('clay-club')
    const unrelated: unknown[] = []
    outsider.on('notification:created', (notification) => unrelated.push(notification))
    const delivery = once(cathy, 'notification:created', { signal: AbortSignal.timeout(5_000) })
    const approvedDelivery = once(alex, 'notification:created', { signal: AbortSignal.timeout(5_000) })
    const pendingDelivery = once(nadia, 'notification:created', { signal: AbortSignal.timeout(5_000) })
    await eventApi(`/events/${eventId}`, 'PATCH', {
      startsAt: new Date(Date.now() + 72 * 60 * 60_000).toISOString(),
      locationName: 'New venue',
    })
    const [notification] = await delivery
    assert.equal(notification.kind, 'event_updated')
    assert.equal(notification.eventId, eventId)
    assert.match(notification.message, /date or time/)
    assert.match(notification.message, /location/)
    for (const [alert] of await Promise.all([approvedDelivery, pendingDelivery])) {
      assert.equal(alert.eventId, eventId)
      assert.equal(alert.kind, 'event_updated')
    }
    assert.deepEqual((await alerts()).map((row) => row.recipient_user_id).sort(), ['demo-alex', 'demo-cathy', 'demo-nadia'])
    const saved = await database.query('SELECT recipient_user_id, kind FROM notifications WHERE id = $1', [notification.id])
    assert.deepEqual(saved.rows, [{ recipient_user_id: 'demo-cathy', kind: 'event_updated' }])
    // Wait for a later packet on the outsider's connection before asserting
    // non-delivery, rather than racing an in-flight WebSocket packet.
    const flushed = once(outsider, 'conversations:changed', { signal: AbortSignal.timeout(5_000) })
    chat.io.to(outsider.id!).emit('conversations:changed')
    await flushed
    assert.equal(unrelated.length, 0)
    const pendingInbox = await inbox('nadia')
    assert.equal(pendingInbox.items[0].eventId, eventId)
    assert.equal(pendingInbox.unreadCount, 1)
  })

  test('unauthorized, invalid, and unchanged saves create no alerts; category-only edits do', async () => {
    await eventApi(`/events/${eventId}`, 'PATCH', { title: 'Hijacked event' }, 'cathy', 403)
    await eventApi(`/events/${eventId}`, 'PATCH', { title: 'Notification test event', categoryNames: ['Music'] })
    assert.equal((await alerts()).length, 0)
    await eventApi(`/events/${eventId}`, 'PATCH', { title: 'Must roll back', categoryNames: ['Missing category'] }, 'mina', 400)
    assert.equal((await eventApi(`/events/${eventId}`)).title, 'Notification test event')
    assert.equal((await alerts()).length, 0)
    await eventApi(`/events/${eventId}`, 'PATCH', { categoryNames: ['Arts'] })
    assert.equal((await alerts()).length, 3)
    assert.match((await alerts())[0].message, /categories/)
  })

  test('a rolled-back event transaction cannot save or publish an alert', async () => {
    const transaction = await database.connect()
    try {
      await transaction.query('BEGIN')
      await transaction.query("SELECT set_config('app.actor_user_id', 'demo-mina', true)")
      await transaction.query("UPDATE events SET title = 'Uncommitted title' WHERE id = $1", [eventId])
      assert.equal((await alerts()).length, 0)
      await transaction.query('ROLLBACK')
      assert.equal((await alerts()).length, 0)
      assert.equal((await eventApi(`/events/${eventId}`)).title, 'Notification test event')
    } finally { transaction.release() }
  })

  test('cancellation notifies remaining attendees once, excluding withdrawn users and the actor', async () => {
    const alex = await connect('alex')
    const nadia = await connect('nadia')
    const deliveries = [alex, nadia].map((socket) => once(socket, 'notification:created', { signal: AbortSignal.timeout(5_000) }))
    await eventApi(`/events/${eventId}/participation`, 'PUT', { status: 'withdrawn' }, 'cathy')
    await eventApi(`/events/${eventId}`, 'DELETE')
    await eventApi(`/events/${eventId}`, 'DELETE', undefined, 'mina', 400)
    const rows = await alerts()
    assert.deepEqual(rows.map((row) => row.recipient_user_id).sort(), ['demo-alex', 'demo-nadia'])
    assert.ok(rows.every((row) => row.kind === 'event_cancelled'))
    for (const [notification] of await Promise.all(deliveries)) {
      assert.equal(notification.kind, 'event_cancelled')
      assert.equal(notification.eventId, eventId)
      assert.ok(rows.some((row) => String(row.id) === notification.id))
    }
    assert.equal((await inbox('cathy')).items.filter((item: { eventId: string }) => item.eventId === eventId).length, 0)
  })

  for (const kind of ['event_updated', 'event_cancelled'] as const) {
    test(`${kind}: disconnected users recover the PostgreSQL alert after reconnecting`, async () => {
      const cathy = await connect('cathy')
      const disconnected = once(chat.io.sockets.sockets.get(cathy.id!)!, 'disconnect')
      cathy.disconnect()
      await disconnected
      if (kind === 'event_cancelled') await eventApi(`/events/${eventId}`, 'DELETE')
      else await eventApi(`/events/${eventId}`, 'PATCH', { locationName: 'Changed while offline' })
      const saved = (await alerts()).find((row) => row.recipient_user_id === 'demo-cathy')
      assert.ok(saved)
      await connect('cathy')
      const recovered = await inbox()
      assert.equal(recovered.unreadCount, 1)
      assert.equal(recovered.items[0].id, String(saved.id))
      assert.equal(recovered.items[0].kind, kind)
      assert.equal(recovered.items[0].eventId, eventId)
    })
  }

  test('outbox recovery and unread/read state survive a chat service restart', async () => {
    await chat.close()
    await eventApi(`/events/${eventId}`, 'PATCH', { notes: 'Changed while the notification service was offline.' })
    const pending = await database.query('SELECT COUNT(*)::int AS count FROM notifications WHERE published_at IS NULL AND event_id IS NOT NULL')
    assert.equal(pending.rows[0].count, 3)
    await startChat()
    const saved = await inbox()
    const id = saved.items[0].id
    assert.equal(saved.unreadCount, 1)
    await inbox('mina', `/me/notifications/${id}/read`, 'PATCH', 404)
    const read = await inbox('cathy', `/me/notifications/${id}/read`, 'PATCH')
    assert.ok(read.readAt)
    await chat.close()
    await startChat()
    assert.equal((await inbox()).unreadCount, 0)
    assert.ok((await inbox()).items.find((item: { id: string }) => item.id === id).readAt)
  })

  test('the inbox paginates and marking all read affects only the current user', async () => {
    for (let index = 0; index < 55; index++) await eventApi(`/events/${eventId}`, 'PATCH', { title: `Update ${index}` })
    const first = await inbox()
    assert.equal(first.items.length, 50)
    assert.equal(first.unreadCount, 55)
    const second = await inbox('cathy', `/me/notifications?before=${first.nextCursor}`)
    assert.equal(second.items.length, 5)
    const ids = [...first.items, ...second.items].map((item: { id: string }) => item.id)
    assert.equal(new Set(ids).size, 55)
    await inbox('cathy', '/me/notifications?before=invalid', 'GET', 400)
    await inbox('cathy', '/me/notifications/read-all', 'PATCH', 204)
    assert.equal((await inbox()).unreadCount, 0)
    assert.equal((await inbox('alex')).unreadCount, 55)
  })

  test('public event aliases and attendee-facing fields survive server reads and edits', async () => {
    const event = await eventApi('/events/night-market')
    assert.equal(event.id, 'night-market')
    assert.equal(event.organizerUserId, 'demo-mina')
    assert.ok(event.notes)
    assert.equal(event.city, 'Toronto')
    await eventApi(`/events/${eventId}`, 'PATCH', { city: 'Markham', notes: 'Meet at the side door.' })
    const updated = await eventApi(`/events/${eventId}`)
    assert.equal(updated.city, 'Markham')
    assert.equal(updated.notes, 'Meet at the side door.')
  })

  test('rejects past event creation and changed past start times but permits an unchanged past start', async () => {
    const pastStart = new Date(Date.now() - 2 * 60 * 60_000).toISOString()
    const creation = await eventApi('/events', 'POST', {
      title: 'Past event',
      description: 'This event should fail lifecycle validation.',
      startsAt: pastStart,
      locationName: 'Old venue',
      categoryNames: [],
    }, 'mina', 400)
    assert.equal(creation.error, 'Validation failed')
    assert.deepEqual(creation.details.fieldErrors.startsAt, ['startsAt must be in the future'])

    const update = await eventApi(`/events/${eventId}`, 'PATCH', { startsAt: pastStart }, 'mina', 400)
    assert.equal(update.error, 'Validation failed')
    assert.deepEqual(update.details.fieldErrors.startsAt, ['startsAt must be in the future'])

    await database.query(
      'UPDATE events SET starts_at = $1, ends_at = $2 WHERE id = $3',
      [pastStart, new Date(Date.now() - 60 * 60_000).toISOString(), eventId],
    )
    const unchanged = await eventApi(
      `/events/${eventId}`,
      'PATCH',
      { title: 'Past event title corrected', startsAt: pastStart },
      'mina',
    )
    assert.equal(unchanged.title, 'Past event title corrected')
    assert.equal(unchanged.startsAt, pastStart)

    const differentPastStart = new Date(Date.now() - 3 * 60 * 60_000).toISOString()
    const changed = await eventApi(
      `/events/${eventId}`,
      'PATCH',
      { startsAt: differentPastStart },
      'mina',
      400,
    )
    assert.equal(changed.error, 'Validation failed')
    assert.deepEqual(changed.details.fieldErrors.startsAt, ['startsAt must be in the future'])
  })

  test('creates and edits event times by instant across UTC offsets', async () => {
    const day = new Date(Date.now() + 48 * 60 * 60_000).toISOString().slice(0, 10)
    const input = {
      title: 'Offset validation', description: 'An event with mixed time offsets.', locationName: 'Toronto',
      startsAt: day + 'T15:00:00Z',
    }
    const created = await eventApi('/events', 'POST', { ...input, endsAt: day + 'T11:00:00-05:00' }, 'mina', 201)
    assert.equal(created.endsAt, day + 'T16:00:00.000Z')
    const invalidCreate = await eventApi('/events', 'POST', {
      ...input, startsAt: day + 'T10:00:00-05:00', endsAt: day + 'T14:00:00Z',
    }, 'mina', 400)
    assert.deepEqual(invalidCreate.details.fieldErrors.endsAt, ['endsAt must be after startsAt'])

    const path = '/events/' + created.id
    const edited = await eventApi(path, 'PATCH', { endsAt: day + 'T12:00:00-05:00' })
    assert.equal(edited.endsAt, day + 'T17:00:00.000Z')
    const invalidEdit = await eventApi(path, 'PATCH', { endsAt: day + 'T18:00:00+03:00' }, 'mina', 400)
    assert.equal(invalidEdit.error, 'endsAt must be after startsAt')
    const editedBoth = await eventApi(path, 'PATCH', {
      startsAt: day + 'T17:00:00Z', endsAt: day + 'T13:00:00-05:00',
    })
    assert.equal(editedBoth.endsAt, day + 'T18:00:00.000Z')
    await eventApi(path, 'PATCH', {
      startsAt: day + 'T17:00:00.000001Z', endsAt: day + 'T12:00:00.000002-05:00',
    })
    await eventApi(path, 'PATCH', { endsAt: day + 'T12:00:00.000003-05:00' })
    await eventApi(path, 'PATCH', { endsAt: day + 'T12:00:00.000001-05:00' }, 'mina', 400)
    await database.query('DELETE FROM events WHERE id = $1', [created.id])
  })

  test('only one concurrent RSVP can take the last spot', async () => {
    // The fixture already has two people going.
    await database.query('UPDATE events SET capacity = 3 WHERE id = $1', [eventId])
    const path = '/events/' + eventId + '/participation'
    const gate = await database.connect()
    let requests: Promise<Response[]> | undefined
    try {
      await gate.query('BEGIN')
      await gate.query("SELECT pg_advisory_xact_lock(hashtextextended('event-membership:' || $1::text, 0))", [eventId])
      requests = Promise.all(['cathy', 'nadia'].map((user) => fetch(eventsOrigin + path, {
        method: 'PUT', body: JSON.stringify({ status: 'going' }),
        headers: { Authorization: 'Bearer dev:demo-' + user, 'Content-Type': 'application/json' },
      })))
      let waiting = 0
      const deadline = Date.now() + 3_000
      do {
        const result = await database.query<{ count: number }>(`SELECT COUNT(*)::int AS count
          FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'advisory'`)
        waiting = result.rows[0].count
        if (waiting < 2) await delay(10)
      } while (waiting < 2 && Date.now() < deadline)
      assert.equal(waiting, 2)
    } finally {
      await gate.query('ROLLBACK')
      gate.release()
      await requests
    }
    const responses = (await requests!).sort((a, b) => a.status - b.status)
    assert.deepEqual(responses.map(({ status }) => status), [200, 409])
    assert.equal((await responses[0].json()).viewerParticipation, 'going')
    assert.equal((await responses[1].json()).error, 'Event is at capacity')
    assert.equal((await database.query(
      "SELECT COUNT(*)::int AS count FROM event_participations WHERE event_id = $1 AND status = 'going'", [eventId],
    )).rows[0].count, 3)
  })

  test('uses endsAt or startsAt as the participation cutoff while still allowing withdrawal', async () => {
    await database.query(
      'UPDATE events SET starts_at = $1, ends_at = $2 WHERE id = $3',
      [
        new Date(Date.now() - 2 * 60 * 60_000),
        new Date(Date.now() - 60 * 60_000),
        eventId,
      ],
    )
    const ended = await eventApi(
      `/events/${eventId}/participation`,
      'PUT',
      { status: 'going' },
      'cathy',
      400,
    )
    assert.equal(ended.error, 'Cannot change participation on an ended event')

    await database.query(
      'UPDATE events SET ends_at = $1 WHERE id = $2',
      [new Date(Date.now() + 60 * 60_000), eventId],
    )
    const ongoing = await eventApi(
      `/events/${eventId}/participation`,
      'PUT',
      { status: 'going' },
      'cathy',
    )
    assert.equal(ongoing.viewerParticipation, 'going')

    await database.query(
      'UPDATE events SET starts_at = $1, ends_at = NULL WHERE id = $2',
      [new Date(Date.now() + 60 * 60_000), eventId],
    )
    await database.query(
      "DELETE FROM event_participations WHERE event_id = $1 AND user_id = 'demo-cathy'",
      [eventId],
    )
    const beforeStart = await eventApi(
      `/events/${eventId}/participation`,
      'PUT',
      { status: 'going' },
      'cathy',
    )
    assert.equal(beforeStart.viewerParticipation, 'going')

    await database.query(
      'UPDATE events SET starts_at = $1 WHERE id = $2',
      [new Date(Date.now() - 60 * 60_000), eventId],
    )
    await database.query(
      "DELETE FROM event_participations WHERE event_id = $1 AND user_id = 'demo-cathy'",
      [eventId],
    )
    const afterStart = await eventApi(
      `/events/${eventId}/participation`,
      'PUT',
      { status: 'going' },
      'cathy',
      400,
    )
    assert.equal(afterStart.error, 'Cannot change participation on an ended event')

    const withdrawal = await eventApi(
      `/events/${eventId}/participation`,
      'PUT',
      { status: 'withdrawn' },
      'alex',
    )
    assert.equal(withdrawal.viewerParticipation, 'withdrawn')
  })
})
