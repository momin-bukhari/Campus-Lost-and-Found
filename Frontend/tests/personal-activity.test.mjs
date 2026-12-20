import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activityFilters, activityHref, activityQuery, activitySignInReturn, ownerRecordRoute, recordHref, statusLabel } from '../src/features/activity/activityRoutes.js'

const id = '10000000-0000-4000-8000-000000000001'

test('legacy receipts land on lost reports and activity filters use the real API types and date bounds', () => {
  const filters = activityFilters('?tab=reports&status=OPEN&reference=lr-12&from=2026-12-01&to=2026-12-20&cursor=page_2')
  assert.deepEqual(Object.fromEntries(activityQuery(filters)), {
    status: 'OPEN', reference: 'LR-12', from: '2026-12-01T00:00:00.000+05:00',
    to: '2026-12-20T23:59:59.999+05:00', cursor: 'page_2', type: 'LOSS',
  })
  assert.equal(activityHref(filters), '/activity?tab=lost&status=OPEN&reference=LR-12&from=2026-12-01&to=2026-12-20')
  assert.match(activityHref(filters, 'next'), /cursor=next$/)
})

test('accepts only relevant filters and preserves server statuses without inventing approval', () => {
  assert.equal(activityFilters('?tab=claims&status=OPEN&from=2026-02-31&to=bad&proof=private').toString(), 'tab=claims')
  assert.equal(statusLabel('claims', 'FULFILLED'), 'Fulfilled')
  assert.equal(statusLabel('claims', 'APPROVED'), 'Status unavailable')
  assert.equal(statusLabel('found', 'PENDING_DESK'), 'Awaiting desk verification')
})

test('owner navigation maps record types to distinct private endpoints', () => {
  for (const [tab, endpoint] of [['lost', '/lost-requests/'], ['found', '/me/found-items/'], ['claims', '/claims/']]) {
    const path = '/activity/' + tab + '/' + id
    assert.deepEqual(ownerRecordRoute(path), { tab, id, endpoint: endpoint + id })
    assert.equal(recordHref(tab, id, '?tab=all&cursor=page_2&proof=secret'), path + '?cursor=page_2')
    assert.equal(activitySignInReturn(path + '?cursor=page_2'), path + '?cursor=page_2')
  }
  assert.equal(ownerRecordRoute('/activity/claims/invalid'), null)
  assert.equal(activitySignInReturn('https://example.test/activity/claims/' + id), null)
  assert.equal(activitySignInReturn('/activity/claims/invalid'), null)
})
