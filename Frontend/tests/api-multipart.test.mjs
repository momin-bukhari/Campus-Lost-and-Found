import assert from 'node:assert/strict'
import { test } from 'node:test'

// The API creates this channel at module load. Node's real channel would keep the test process open.
globalThis.BroadcastChannel = class {}
globalThis.document = { cookie: '__Host-clf_csrf=test-csrf' }
const { authenticatedRequest, login } = await import('../src/shared/api/api.js')

const account = { id: 'reporter' }
const session = (accessToken) => Response.json({ data: { user: account, accessToken } })

test('keeps JSON requests and replays FormData with a renewed bearer token', async (t) => {
  const signal = new AbortController().signal
  const form = new FormData()
  form.set('purpose', 'lost')
  form.set('file', new Blob(['photo'], { type: 'image/png' }), 'photo.png')

  const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
    const headers = new Headers(options.headers)
    if (path === '/api/v1/auth/login') {
      assert.equal(headers.get('Content-Type'), 'application/json')
      assert.deepEqual(JSON.parse(options.body), { email: 'reporter@example.test' })
      return session('original')
    }
    if (path === '/api/v1/auth/refresh') {
      assert.equal(headers.get('X-CSRF-Token'), 'test-csrf')
      assert.equal(options.keepalive, true)
      assert.equal(headers.has('X-Human-Activity'), false)
      return session('renewed')
    }
    assert.equal(path, '/api/v1/uploads')
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.method, 'POST')
    assert.equal(options.signal, signal)
    assert.equal(options.keepalive, false)
    assert.equal(options.body, form)
    assert.equal(options.body.get('file').name, 'photo.png')
    assert.equal(options.body.get('purpose'), 'lost')
    assert.equal(headers.has('Content-Type'), false)
    if (headers.get('Authorization') === 'Bearer original') {
      return Response.json({ error: { code: 'INVALID_TOKEN' } }, { status: 401 })
    }
    assert.equal(headers.get('Authorization'), 'Bearer renewed')
    return Response.json({ data: { handle: 'staged-photo' } }, { status: 201 })
  })

  await login({ email: 'reporter@example.test' })
  const result = await authenticatedRequest('/uploads', {
    method: 'POST', body: form, signal, headers: { 'content-type': 'multipart/form-data' },
  })
  assert.deepEqual(result, { data: { handle: 'staged-photo' } })
  assert.equal(fetch.mock.callCount(), 4)
})

test('passes upload cancellation and API errors to the caller', async (t) => {
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/auth/login') return session('original')
    if (options.signal) options.signal.throwIfAborted()
    return Response.json({ error: { code: 'INVALID_IMAGE', message: 'Invalid image' } }, { status: 422 })
  })

  await login({ email: 'reporter@example.test' })
  controller.abort()
  await assert.rejects(
    authenticatedRequest('/uploads', { method: 'POST', body: new FormData(), signal: controller.signal }),
    { name: 'AbortError' },
  )
  await assert.rejects(
    authenticatedRequest('/uploads', { method: 'POST', body: new FormData() }),
    { status: 422, code: 'INVALID_IMAGE', message: 'Invalid image' },
  )
})
