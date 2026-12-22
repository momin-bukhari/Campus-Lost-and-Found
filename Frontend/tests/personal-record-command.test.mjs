import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRecordCommand, staleRecord } from '../src/features/activity/recordCommand.js'

test('serializes each write and reuses keys only for the same uncertain request', async () => {
  const requests = []
  let fail
  const api = (path, options) => {
    requests.push({ path, options })
    if (requests.length === 1) return new Promise((resolve, reject) => { fail = reject })
    return Promise.resolve({ data: { id: 'record' } })
  }
  const command = createRecordCommand()
  const original = command.send(api, '/claims/id/withdraw', 'POST', { expectedUpdatedAt: 'token' })
  assert.equal(command.send(api, '/claims/id/withdraw', 'POST', { expectedUpdatedAt: 'token' }), null)
  fail(new Error('Network failure'))
  await assert.rejects(original, /Network failure/)
  await command.send(api, '/claims/id/withdraw', 'POST', { expectedUpdatedAt: 'token' })
  assert.equal(requests[0].options.headers['Idempotency-Key'], requests[1].options.headers['Idempotency-Key'])
  await command.send(api, '/me/found-items/id', 'PATCH', { expectedVersion: 1, description: null })
  assert.notEqual(requests[1].options.headers['Idempotency-Key'], requests[2].options.headers['Idempotency-Key'])
  assert.deepEqual(requests[2].options.body, { expectedVersion: 1, description: null })
})

test('invalidates a pending result when the owner session closes and does not accept unconfirmed success', async () => {
  let finish
  const command = createRecordCommand()
  const pending = command.send(() => new Promise((resolve) => { finish = resolve }), '/claims/id/withdraw', 'POST', {})
  command.cancel()
  finish({ data: { id: 'record' } })
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(command.send(async () => ({ data: {} }), '/claims/id/withdraw', 'POST', {}), /could not be confirmed/)
  assert.equal(staleRecord({ code: 'STALE_REQUEST' }), true)
  assert.equal(staleRecord({ code: 'STALE_VERSION' }), true)
  assert.equal(staleRecord({ code: 'STALE_CLAIM' }), true)
  assert.equal(staleRecord({ code: 'OPEN_REQUEST_LIMIT' }), false)
})

test('returns staff batch outcomes and the primary record from a duplicate merge', async () => {
  const command = createRecordCommand()
  const batch = [{ itemId: 'first', result: 'VERIFIED' }, { itemId: 'second', result: 'STALE_VERSION' }]
  const merge = { primary: { id: 'first' }, duplicate: { id: 'second', mergedIntoId: 'first' } }
  assert.deepEqual(await command.send(async () => ({ data: batch }), '/desks/id/bulk-verify', 'POST', {}), batch)
  assert.deepEqual(await command.send(async () => ({ data: merge }), '/desks/id/items/first/merge', 'POST', {}), merge)
})
