import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canWithdrawClaim, claimWithdrawal } from '../src/features/claims/claimManagement.js'

test('uses the immutable creation timestamp and permits withdrawal only for active owner claims', () => {
  const reporter = { role: 'REPORTER', status: 'ACTIVE' }
  const claim = { status: 'ACTIVE', createdAt: '2026-12-10T09:00:00.000Z', updatedAt: 'not the current contract' }
  assert.deepEqual(claimWithdrawal(claim), { expectedUpdatedAt: claim.createdAt })
  assert.equal(canWithdrawClaim(reporter, claim), true)
  for (const status of ['WITHDRAWN', 'FULFILLED', 'CLOSED']) assert.equal(canWithdrawClaim(reporter, { ...claim, status }), false)
  assert.equal(canWithdrawClaim({ ...reporter, status: 'RESTRICTED' }, claim), false)
})
