import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lostActions, lostDraft, lostPatch, lostTransition } from '../src/features/personal-reports/lost-management.js'

const reporter = { role: 'REPORTER', status: 'ACTIVE' }
const record = {
  status: 'OPEN', updatedAt: '2026-12-10T09:00:00.000Z', expiresAt: '2026-12-21T10:00:00.000Z',
  approximateLoss: '2026-12-09T08:42:19.500Z', category: { id: 'existing-cat' }, description: 'Key ring',
  areas: [{ locationId: 'old-location', location: { name: 'Former building' }, note: 'Near the desk' }, { schoolId: 'school' }],
  photos: [{ id: 'first' }, { id: 'second' }],
}

test('unchanged, multi-area and historical references are omitted from a description-only edit', () => {
  const draft = lostDraft(record)
  assert.equal(lostPatch(record, draft, []), null)
  assert.deepEqual(lostPatch(record, { ...draft, description: ' Blue keys ' }, []), {
    description: 'Blue keys', expectedUpdatedAt: record.updatedAt,
  })
})

test('mixed retained/new photos and complete area replacement are serialized accurately', () => {
  const draft = lostDraft(record)
  assert.deepEqual(lostPatch(record, { ...draft, retained: [draft.retained[1]] }, [{ handle: 'new' }]), {
    photos: [{ id: 'second' }, { handle: 'new' }], expectedUpdatedAt: record.updatedAt,
  })
  assert.deepEqual(lostPatch(record, { ...draft, retained: [] }, []), {
    photos: [], expectedUpdatedAt: record.updatedAt,
  })
  assert.deepEqual(lostPatch(record, { ...draft, areas: [...draft.areas, { locationId: 'third', note: ' New ' }] }, []), {
    areas: [{ locationId: 'old-location', note: 'Near the desk' }, { schoolId: 'school' }, { locationId: 'third', note: 'New' }],
    expectedUpdatedAt: record.updatedAt,
  })
})

test('exposes only valid lifecycle actions and sends the original optimistic token', () => {
  assert.deepEqual(lostActions(reporter, record, Date.parse('2026-12-20')), ['edit', 'close', 'extend'])
  assert.deepEqual(lostActions(reporter, record, Date.parse('2026-12-22')), ['reopen'])
  for (const status of ['EXPIRED', 'CLOSED_NOT_NEEDED']) assert.deepEqual(lostActions(reporter, { ...record, status }), ['reopen'])
  for (const status of ['CLOSED_FOUND', 'CLOSED_COLLECTED']) assert.deepEqual(lostActions(reporter, { ...record, status }), [])
  assert.deepEqual(lostActions({ ...reporter, status: 'RESTRICTED' }, record), [])
  assert.deepEqual(lostTransition(record, 'close', 'FOUND'), { expectedUpdatedAt: record.updatedAt, reason: 'FOUND' })
  assert.deepEqual(lostTransition(record, 'close', 'NOT_NEEDED'), { expectedUpdatedAt: record.updatedAt, reason: 'NOT_NEEDED' })
  assert.deepEqual(lostTransition(record, 'extend'), { expectedUpdatedAt: record.updatedAt })
  assert.deepEqual(lostTransition(record, 'reopen'), { expectedUpdatedAt: record.updatedAt })
  assert.equal(lostTransition(record, 'close', 'DELETE'), null)
})
