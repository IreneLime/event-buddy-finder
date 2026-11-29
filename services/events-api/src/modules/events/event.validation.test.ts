import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createEventBodySchema, updateEventBodySchema } from './event.validation.js'

function eventBody(startsAt: string, endsAt?: string) {
  return {
    title: 'Future event',
    description: 'An event used to verify lifecycle validation.',
    startsAt,
    ...(endsAt ? { endsAt } : {}),
    locationName: 'Community centre',
    categoryNames: [],
  }
}

describe('event lifecycle validation', () => {
  it('rejects creation when startsAt is in the past', () => {
    const result = createEventBodySchema.safeParse(eventBody(
      new Date(Date.now() - 60_000).toISOString(),
    ))

    assert.equal(result.success, false)
    assert.ok(result.error.issues.some((issue) =>
      issue.path[0] === 'startsAt' && issue.message === 'startsAt must be in the future'))
  })

  it('accepts creation when startsAt is in the future', () => {
    const result = createEventBodySchema.safeParse(eventBody(
      new Date(Date.now() + 60_000).toISOString(),
    ))

    assert.equal(result.success, true)
  })

  it('rejects an update that explicitly moves startsAt into the past', () => {
    const result = updateEventBodySchema.safeParse({
      startsAt: new Date(Date.now() - 60_000).toISOString(),
    })

    assert.equal(result.success, false)
    assert.ok(result.error.issues.some((issue) =>
      issue.path[0] === 'startsAt' && issue.message === 'startsAt must be in the future'))
  })

  it('allows an update that does not change startsAt', () => {
    assert.equal(updateEventBodySchema.safeParse({ title: 'Updated title' }).success, true)
  })
})
