import { useCallback, useEffect, useState } from 'react'
import { authenticatedRequest, login, logout, restoreUser } from './api.js'
import { SessionContext } from './session.js'

export default function SessionProvider({ children }) {
  const [user, setUser] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let active = true

    restoreUser()
      .then((restored) => { if (active) setUser(restored) })
      .catch((error) => { if (active) setAuthError(error.message) })
      .finally(() => { if (active) setRestoring(false) })

    return () => { active = false }
  }, [])

  async function signIn(credentials) {
    const account = await login(credentials)
    setUser(account)
    setAuthError('')
    return account
  }

  async function signOut() {
    await logout()
    setUser(null)
    setAuthError('')
  }

  const api = useCallback(async (path, options) => {
    try {
      return await authenticatedRequest(path, options)
    } catch (error) {
      if (error.status === 401 && !options?.signal?.aborted) {
        setUser(null)
        setAuthError(error.message)
      }
      throw error
    }
  }, [])

  return (
    <SessionContext value={{ user, restoring, authError, signIn, signOut, api }}>
      {children}
    </SessionContext>
  )
}
