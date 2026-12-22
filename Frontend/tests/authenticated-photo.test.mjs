import assert from 'node:assert/strict'
import { test } from 'node:test'
import { photoRequestPath, requestPhoto } from '../src/shared/photos/photoRequest.js'

const item = '10000000-0000-4000-8000-000000000001'
const photo = '10000000-0000-4000-8000-000000000002'
const path = '/items/' + item + '/photos/' + photo + '?size=thumb'

test('accepts catalogue thumbnails and owner photo routes without duplicating the API prefix', () => {
  assert.equal(photoRequestPath('/api/v1' + path), path)
  assert.equal(photoRequestPath('/api/v1/photos/' + photo + '?size=full'), '/photos/' + photo + '?size=full')
  for (const invalid of [
    undefined, 'https://example.test/api/v1' + path, '//example.test/api/v1' + path,
    '/api/v1/api/v1' + path, '/api/v1/auth/me', '/api/v1' + path + '&token=ignored',
    '/api/v1' + path + '#extra', '/api/v1/items/../photos/' + photo + '?size=thumb',
    '/api/v1/photos/' + photo + '?size=unrecognized',
  ]) assert.equal(photoRequestPath(invalid), null)
})

test('requests only authenticated blob bytes and handles non-photo responses', async () => {
  const signal = new AbortController().signal
  const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' })
  assert.equal(await requestPhoto(async (url, options) => {
    assert.equal(url, path)
    assert.deepEqual(options, { format: 'blob', signal })
    return jpeg
  }, path, signal), jpeg)
  await assert.rejects(requestPhoto(async () => new Blob(['html'], { type: 'text/html' }), path, signal), /Photo unavailable/)
})

test('ignores a stale photo response even if it resolves after cancellation', async () => {
  const controller = new AbortController()
  let finish
  const pending = requestPhoto(() => new Promise((resolve) => { finish = resolve }), path, controller.signal)
  controller.abort()
  finish(new Blob(['jpeg'], { type: 'image/jpeg' }))
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(
    requestPhoto(() => assert.fail('Canceled request should never start'), path, controller.signal),
    { name: 'AbortError' },
  )
})

test('preserves a single desk UUID only on private photo URLs', () => {
  const scope = '&deskId=10000000-0000-4000-8000-000000000003'
  for (const size of ['thumb', 'full']) {
    const route = '/photos/' + photo + '?size=' + size
    assert.equal(photoRequestPath('/api/v1' + route + scope), route + scope)
    for (const suffix of ['&deskId=', '&deskId=invalid', scope + scope, scope + '&token=x', scope + '#fragment']) {
      assert.equal(photoRequestPath('/api/v1' + route + suffix), null)
    }
  }
  assert.equal(photoRequestPath('/api/v1' + path + scope), null)
})
