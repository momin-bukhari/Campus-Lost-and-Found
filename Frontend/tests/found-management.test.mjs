import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foundActions, foundPatch, foundWithdrawal } from '../src/features/personal-reports/found-management.js'

const reporter = { role: 'REPORTER', status: 'ACTIVE' }
const record = { status: 'PENDING_DESK', verifiedAt: null, version: 4, description: 'Blue keys', allowedActions: ['EDIT', 'WITHDRAW'] }

test('found changes expose only description and require the version from the owner response', () => {
  assert.deepEqual(foundPatch(record, ' Key ring '), { description: 'Key ring', expectedVersion: 4 })
  assert.deepEqual(foundPatch(record, ''), { description: null, expectedVersion: 4 })
  assert.equal(foundPatch(record, 'Blue keys'), null)
  assert.deepEqual(foundWithdrawal(record), { expectedVersion: 4 })
})

test('found actions follow current eligibility and backend allowances', () => {
  for (const status of ['IN_PLACE', 'PENDING_DESK']) assert.deepEqual(foundActions(reporter, { ...record, status }), ['EDIT', 'WITHDRAW'])
  for (const status of ['HELD_AT_DESK', 'COLLECTED', 'WITHDRAWN']) assert.deepEqual(foundActions(reporter, { ...record, status }), [])
  assert.deepEqual(foundActions(reporter, { ...record, verifiedAt: 'verified' }), [])
  assert.deepEqual(foundActions(reporter, { ...record, allowedActions: [] }), [])
  assert.deepEqual(foundActions({ ...reporter, status: 'RESTRICTED' }, record), [])
})
