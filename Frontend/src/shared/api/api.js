let session = null
let refreshing = null
let logoutVersion = 0
const sessionChannel = new BroadcastChannel('foundry-session')

function clearSession() {
  logoutVersion++
  session = null
}

export function onRemoteLogout(listener) {
  function handleMessage(event) {
    if (event.data !== 'logout') return
    clearSession()
    listener()
  }
  sessionChannel.addEventListener('message', handleMessage)
  return () => sessionChannel.removeEventListener('message', handleMessage)
}

class ApiError extends Error {
  constructor(status, error) {
    super(error?.message ?? 'The campus service is unavailable. Try again.')
    this.status = status
    this.code = error?.code
  }
}

async function request(path, { method = 'GET', body, headers = {}, signal, format } = {}) {
  const multipart = body instanceof FormData
  const json = body !== undefined && !multipart
  const requestHeaders = new Headers(headers)
  if (multipart) requestHeaders.delete('Content-Type')
  if (json && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json')

  let response
  try {
    response = await fetch('/api/v1' + path, {
      method,
      credentials: 'same-origin',
      headers: requestHeaders,
      body: json ? JSON.stringify(body) : body,
      signal,
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new ApiError(0)
  }

  if (response.ok && format === 'blob') return response.blob()
  if (response.status === 204) return
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new ApiError(response.status, result?.error)
  return result
}

function csrfHeader() {
  const prefix = '__Host-clf_csrf='
  const cookie = document.cookie.split(';').map((value) => value.trim()).find((value) => value.startsWith(prefix))
  return cookie ? { 'X-CSRF-Token': decodeURIComponent(cookie.slice(prefix.length)) } : {}
}

// Cookie rotation also needs to be serialized between tabs on the same origin.
function withCookieLock(action) {
  return navigator.locks ? navigator.locks.request('foundry-session', action) : action()
}

export async function login(credentials) {
  return withCookieLock(async () => {
    const version = logoutVersion
    const { data } = await request('/auth/login', { method: 'POST', body: credentials })
    if (version !== logoutVersion) throw new ApiError(401, { message: 'Session changed. Sign in again.' })
    session = data
    return data.user
  })
}

export function submitAccountForm(path, body) {
  return request(`/auth/${path}`, { method: 'POST', body })
}

export async function logout() {
  await withCookieLock(async () => {
    await request('/auth/logout', { method: 'POST', headers: csrfHeader() })
    clearSession()
    sessionChannel.postMessage('logout')
  })
}

function refreshSession(humanActivity = false) {
  if (!refreshing) {
    const version = logoutVersion
    refreshing = withCookieLock(async () => {
      if (version !== logoutVersion) return null
      const headers = csrfHeader()
      if (!headers['X-CSRF-Token']) {
        session = null
        return null
      }
      try {
        const { data } = await request('/auth/refresh', {
          method: 'POST', headers: humanActivity ? { ...headers, 'X-Human-Activity': 'true' } : headers,
        })
        if (version !== logoutVersion) return null
        session = data
        return data
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          session = null
          return null
        }
        throw error
      }
    }).finally(() => { refreshing = null })
  }
  return refreshing
}

export async function restoreUser() {
  const restored = await refreshSession()
  if (!restored) return null
  if (restored.sessionLocked) return { ...restored.user, sessionLocked: true }
  const { data } = await authenticatedRequest('/me')
  return data
}

export async function recordActivity() {
  if (!session || session.sessionLocked) return session
  // An in-flight background refresh cannot record the current human action.
  if (refreshing) await refreshing
  return session ? refreshSession(true) : null
}

export async function unlockSession(password) {
  await authenticatedRequest('/auth/unlock', { method: 'POST', body: { password } })
  if (session) session.sessionLocked = false
}

export async function authenticatedRequest(path, options = {}) {
  const original = session
  const version = logoutVersion
  const send = (current) => request(path, {
    ...options,
    headers: { ...options.headers, Authorization: 'Bearer ' + current.accessToken },
  })
  if (!original) throw new ApiError(401, { message: 'Sign in to continue.' })

  try {
    return await send(original)
  } catch (error) {
    if (version !== logoutVersion) throw new DOMException('Session ended.', 'AbortError')
    if (error.status !== 401 || error.code !== 'INVALID_TOKEN') throw error
    const renewed = session !== original ? session : await refreshSession()
    if (version !== logoutVersion) throw new DOMException('Session ended.', 'AbortError')
    if (!renewed || renewed.user.id !== original.user.id) {
      session = null
      throw new ApiError(401, { message: 'Your session has changed. Sign in to continue.' })
    }
    return send(renewed)
  }
}
