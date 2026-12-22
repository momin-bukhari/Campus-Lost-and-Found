import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionLabel, changeLabel } from '../src/features/staff/audit/audit-labels.js'

test('describes a pending report without changing the audit snapshot', () => {
  const details = Object.freeze({ status: 'PENDING_DESK', version: 1 })
  assert.equal(actionLabel('found_item.create'), 'Found item registered')
  assert.equal(changeLabel(details), 'Awaiting desk verification')
})

test('formats status transitions and tolerates events without a status', () => {
  assert.equal(actionLabel('HANDOVER_COMPLETED'), 'Handover completed')
  assert.equal(changeLabel({ from: 'PENDING_DESK', to: 'HELD_AT_DESK' }), 'Awaiting desk verification → Held at desk')
  assert.equal(changeLabel(null), null)
  assert.equal(changeLabel({ version: 2 }), null)
})
