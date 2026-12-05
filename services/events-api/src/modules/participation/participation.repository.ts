import type { ParticipationStatus } from '@event-buddy/contracts'

import { pool } from '../../db/pool.js'
import { ApiError } from '../../utils/ApiError.js'
import { getEventOwnership, userExists } from '../events/event.repository.js'

export interface ParticipantRow {
  user_id: string
  display_name: string
  status: ParticipationStatus
  profile_image_key: string | null
}

export async function upsertParticipation(
  eventId: string,
  userId: string,
  status: ParticipationStatus,
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Match chat-api's lock order. The event row stays stable during the RSVP,
    // and the advisory lock serializes membership checks and writes.
    const event = await getEventOwnership(eventId, client)
    if (!event) throw new ApiError(404, 'Event not found')
    if (event.status === 'cancelled') throw new ApiError(400, 'Cannot change participation on a cancelled event')
    if (!await userExists(userId, client)) throw new ApiError(400, 'User profile does not exist')

    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('event-membership:' || $1::text, 0))", [event.id])

    const existing = await client.query<{ status: ParticipationStatus }>(
      'SELECT status FROM event_participations WHERE event_id = $1 AND user_id = $2',
      [event.id, userId],
    )
    const current = existing.rows[0]
    const participationCutoff = event.ends_at ?? event.starts_at
    if (participationCutoff.getTime() <= Date.now() && (status !== 'withdrawn' || !current)) {
      throw new ApiError(400, 'Cannot change participation on an ended event')
    }
    if (status === 'going' && event.capacity !== null && current?.status !== 'going') {
      const going = await client.query<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM event_participations WHERE event_id = $1 AND status = 'going'",
        [event.id],
      )
      if (going.rows[0]!.count >= event.capacity) throw new ApiError(409, 'Event is at capacity')
    }

    await client.query(
      `
        INSERT INTO event_participations (event_id, user_id, status)
        VALUES ($1, $2, $3)
        ON CONFLICT (event_id, user_id)
        DO UPDATE SET status = EXCLUDED.status, updated_at = NOW()
      `,
      [event.id, userId, status],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function listParticipants(
  eventId: string,
  options: {
    status?: ParticipationStatus
    page: number
    limit: number
  },
): Promise<{ rows: ParticipantRow[]; total: number }> {
  const values: unknown[] = [eventId]
  const filters = ['ep.event_id = $1']

  if (options.status) {
    values.push(options.status)
    filters.push(`ep.status = $${values.length}`)
  } else {
    filters.push(`ep.status IN ('interested', 'going')`)
  }

  const whereClause = `WHERE ${filters.join(' AND ')}`
  const offset = (options.page - 1) * options.limit
  values.push(options.limit)
  const limitParam = `$${values.length}`
  values.push(offset)
  const offsetParam = `$${values.length}`

  const listSql = `
    SELECT
      ep.user_id,
      u.display_name,
      ep.status,
      u.profile_image_key
    FROM event_participations ep
    JOIN app_users u ON u.firebase_uid = ep.user_id
    ${whereClause}
    ORDER BY
      CASE ep.status WHEN 'going' THEN 0 WHEN 'interested' THEN 1 ELSE 2 END,
      u.display_name ASC
    LIMIT ${limitParam} OFFSET ${offsetParam}
  `

  const countSql = `
    SELECT COUNT(*)::int AS total
    FROM event_participations ep
    ${whereClause}
  `
  const countValues = values.slice(0, values.length - 2)

  const [listResult, countResult] = await Promise.all([
    pool.query<ParticipantRow>(listSql, values),
    pool.query<{ total: number }>(countSql, countValues),
  ])

  return {
    rows: listResult.rows,
    total: countResult.rows[0]?.total ?? 0,
  }
}
