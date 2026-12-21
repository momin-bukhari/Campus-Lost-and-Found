import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claimFailure, claimInput, claimStatusLabel, claimUnavailable, createClaimSubmission } from '../src/features/claims/claimSubmission.js'

const reporter = { role: 'REPORTER', status: 'ACTIVE' }
const item = { id: 'item-id', status: 'HELD_AT_DESK', desk: { id: 'desk-id' } }

test('eligibility follows the reporter account, custody and its own active claim', () => {
  assert.equal(claimUnavailable(reporter, item), '')
  assert.match(claimUnavailable({ ...reporter, status: 'RESTRICTED' }, item), /read-only/)
  assert.match(claimUnavailable({ role: 'DESK_OPERATOR' }, item), /reporter accounts/)
  assert.match(claimUnavailable(reporter, { ...item, status: 'PENDING_DESK' }), /confirms custody/)
  assert.match(claimUnavailable(reporter, { ...item, status: 'IN_PLACE' }), /verified desk/)
  assert.match(claimUnavailable(reporter, { ...item, desk: null }), /verified desk/)
  assert.match(claimUnavailable(reporter, item, { status: 'ACTIVE' }), /already/)
  assert.equal(claimUnavailable(reporter, item, { status: 'WITHDRAWN' }), '')
  assert.equal(claimStatusLabel('ACTIVE'), 'Active')
  assert.equal(claimStatusLabel('FULFILLED'), 'Fulfilled')
})

test('only trimmed proof of 10–300 characters enters the claim payload', () => {
  assert.equal(claimInput(' '), null)
  assert.equal(claimInput(' 123456789 '), null)
  assert.deepEqual(claimInput(' 1234567890 '), { proof: '1234567890' })
  assert.equal(claimInput('x'.repeat(300)).proof.length, 300)
  assert.equal(claimInput('x'.repeat(301)), null)
})

test('prevents concurrent submits, replays a lost response, and changes the key only with the payload', async () => {
  const submission = createClaimSubmission(item.id)
  const calls = []
  let fail
  const api = (path, options) => {
    calls.push({ path, options })
    if (calls.length === 1) return new Promise((resolve, reject) => { fail = reject })
    return Promise.resolve({ data: { id: 'claim-id', status: 'ACTIVE', proof: 'private' } })
  }
  assert.equal(submission.submit(api, 'too short'), null)
  const pending = submission.submit(api, '  a private marking  ')
  assert.equal(submission.submit(api, 'a private marking'), null)
  assert.equal(calls.length, 1)
  fail(new Error('Response lost'))
  await assert.rejects(pending, /Response lost/)
  assert.deepEqual(await submission.submit(api, 'a private marking'), { id: 'claim-id', status: 'ACTIVE' })
  await submission.submit(api, 'another private marking')
  const [first, retry, changed] = calls
  assert.equal(first.path, '/items/item-id/claims')
  assert.equal(first.options.method, 'POST')
  assert.deepEqual(first.options.body, { proof: 'a private marking' })
  assert.equal(first.options.headers['Idempotency-Key'], retry.options.headers['Idempotency-Key'])
  assert.notEqual(retry.options.headers['Idempotency-Key'], changed.options.headers['Idempotency-Key'])
})

test('does not handle canceled or unconfirmed responses as successful claims', async () => {
  const submission = createClaimSubmission(item.id)
  let finish
  const pending = submission.submit(() => new Promise((resolve) => { finish = resolve }), 'a private marking')
  submission.cancel()
  finish({ data: { id: 'claim-id', status: 'ACTIVE' } })
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(submission.submit(async () => ({ data: {} }), 'a private marking'), /confirmation/)
})

test('presents actionable claim failures without treating them as creation', () => {
  assert.equal(claimFailure({ code: 'DUPLICATE_ACTIVE_CLAIM' }).blocked, true)
  assert.match(claimFailure({ code: 'ACTIVE_CLAIM_LIMIT', message: 'Configured quota reached' }).message, /Configured quota/)
  assert.equal(claimFailure({ status: 404 }).blocked, true)
  assert.equal(claimFailure({ status: 403 }).blocked, true)
  assert.equal(claimFailure({ status: 401 }).blocked, true)
  assert.match(claimFailure({ code: 'VALIDATION_ERROR' }).message, /10 and 300/)
  assert.match(claimFailure({ status: 0 }).message, /retry/)
})
