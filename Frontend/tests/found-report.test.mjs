import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foundItemInput, reportTitle, reportType, validFoundTime } from '../src/features/report/reportSubmission.js'

const draft = {
  foundLocationId: 'original-location',
  foundAt: '2026-12-19T11:30:00+05:00',
  description: ' Blue keys ',
  locationNote: ' On the table ',
  disposition: 'IN_PLACE',
  deskId: 'separate-custody-desk',
  handInMethod: 'HAND_TO_ADMIN',
}

test('in-place submission omits previously entered custody fields', () => {
  assert.deepEqual(foundItemInput(draft, ['found-photo']), {
    foundLocationId: 'original-location',
    foundAt: '2026-12-19T06:30:00.000Z',
    description: 'Blue keys',
    locationNote: 'On the table',
    disposition: 'IN_PLACE',
    photoHandles: ['found-photo'],
  })
})

test('drop-offs retain original location and serialize either supported hand-in method', () => {
  for (const handInMethod of ['HAND_TO_ADMIN', 'LEFT_UNATTENDED']) {
    const payload = foundItemInput({ ...draft, foundAt: '', disposition: 'DROP_OFF', handInMethod }, ['first', 'second'])
    assert.equal(payload.disposition, 'DROP_OFF')
    assert.equal(payload.foundLocationId, 'original-location')
    assert.equal(payload.deskId, 'separate-custody-desk')
    assert.equal(payload.handInMethod, handInMethod)
    assert.deepEqual(payload.photoHandles, ['first', 'second'])
    assert.equal(payload.foundAt, undefined)
  }
})

test('found timestamps allow a missing value and reject future or invalid values', () => {
  const now = Date.parse('2026-12-19T06:30:00.000Z')
  assert.equal(validFoundTime('', now), true)
  assert.equal(validFoundTime(draft.foundAt, now), true)
  assert.equal(validFoundTime('2026-12-19T06:31:00.000Z', now), false)
  assert.equal(validFoundTime('invalid time', now), false)
})

test('known report types choose the corresponding title and preserve the lost default', () => {
  assert.equal(reportTitle(reportType('?type=found')), 'Report a found item')
  assert.equal(reportTitle(reportType('?type=lost')), 'Report a lost item')
  assert.equal(reportType('?type=unknown'), 'lost')
})
