import { useCallback, useEffect, useState } from 'react'
import { authenticatedRequest, login, logout, onRemoteLogout, recordActivity, restoreUser, unlockSession } from '../api/api.js'
import { SessionContext } from './session.js'

export default function SessionProvider({ children }) {
  const [user, setUser] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [authError, setAuthError] = useState('')
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    let active = true
    const unsubscribe = onRemoteLogout(() => {
      // A late /me response must not restore the account after another tab signs out.
      active = false
      setUser(null)
      setAuthError('')
      setLocked(false)
      setRestoring(false)
    })

    restoreUser()
      .then((restored) => {
        if (!active) return
        setUser(restored)
        setLocked(Boolean(restored?.sessionLocked))
      })
      .catch((error) => { if (active) setAuthError(error.message) })
      .finally(() => { if (active) setRestoring(false) })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  async function signIn(credentials) {
    const account = await login(credentials)
    setUser(account)
    setLocked(false)
    setAuthError('')
    return account
  }

  async function signOut() {
    await logout()
    setUser(null)
    setLocked(false)
    setAuthError('')
  }

  const api = useCallback(async (path, options) => {
    try {
      return await authenticatedRequest(path, options)
    } catch (error) {
      if (error.status === 401 && !options?.signal?.aborted) {
        if (error.code === 'SESSION_LOCKED') setLocked(true)
        else {
          setUser(null)
          setLocked(false)
          setAuthError(error.message)
        }
      }
      throw error
    }
  }, [])

  useEffect(() => {
    if (!user || locked) return
    const controller = new AbortController()
    let lastRecorded = 0
    let pending = false

    function onActivity(event) {
      if (!event.isTrusted || document.visibilityState !== 'visible' || pending || Date.now() - lastRecorded < 60_000) return
      lastRecorded = Date.now()
      pending = true
      recordActivity()
        .then((current) => {
          if (controller.signal.aborted) return
          if (current?.sessionLocked) setLocked(true)
          else if (!current) {
            setUser(null)
            setAuthError('Your session has expired. Please sign in again.')
          }
        })
        .catch(() => { lastRecorded = 0 })
        .finally(() => { pending = false })
    }

    window.addEventListener('pointerdown', onActivity)
    window.addEventListener('keydown', onActivity)
    const timer = user.role !== 'REPORTER' ? window.setInterval(() => {
      if (document.visibilityState === 'visible') api('/me', { signal: controller.signal }).catch(() => {})
    }, 15_000) : null
    return () => {
      controller.abort()
      window.removeEventListener('pointerdown', onActivity)
      window.removeEventListener('keydown', onActivity)
      if (timer !== null) window.clearInterval(timer)
    }
  }, [api, locked, user])

  async function unlock(password) {
    try {
      await unlockSession(password)
      setLocked(false)
      setAuthError('')
    } catch (error) {
      if (error.status === 401 && error.code !== 'INVALID_CREDENTIALS') {
        setLocked(false)
        setUser(null)
        setAuthError(error.message)
      }
      throw error
    }
  }

  return (
    <SessionContext key={user?.id ?? 'guest'} value={{ user, restoring, authError, signIn, signOut, api, locked, unlock }}>
      {children}
    </SessionContext>
  )
}
