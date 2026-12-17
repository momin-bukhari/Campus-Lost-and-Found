import { useState } from 'react'
import Logo from '../../shared/ui/Logo.jsx'
import { navigate } from '../../app/navigation.js'
import { useSession } from '../../shared/session/session.js'
import './SignIn.css'

export default function StaffUnlock() {
  const { user, unlock, signOut } = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (pending) return
    const input = event.currentTarget.elements.password
    setPending(true)
    setError('')
    try {
      await unlock(input.value)
    } catch (failure) {
      input.value = ''
      setError(failure.message)
    } finally {
      setPending(false)
    }
  }

  async function leave() {
    setPending(true)
    setError('')
    try {
      await signOut()
      navigate('/sign-in', { replace: true })
    } catch (failure) {
      setError(failure.message)
      setPending(false)
    }
  }

  return (
    <main className="auth-page" id="main" tabIndex={-1}>
      <div className="auth-card">
        <aside className="auth-panel" aria-label="Foundry"><Logo /><small>NUST Campus Lost &amp; Found</small></aside>
        <section className="auth-form" aria-labelledby="staff-unlock-title">
          <header>
            <h1 id="staff-unlock-title">Unlock staff session</h1>
            <p>Enter the password for {user.email} to continue.</p>
          </header>
          <form method="post" onSubmit={submit}>
            <div className="field">
              <label htmlFor="staff-password">Password</label>
              <input id="staff-password" name="password" type="password" autoComplete="current-password" maxLength={128} required />
            </div>
            <button type="submit" className="btn" disabled={pending}>Unlock</button>
            <button type="button" className="text-button" onClick={leave} disabled={pending}>Sign out</button>
            {error && <p role="alert" className="form-notice">{error}</p>}
          </form>
        </section>
      </div>
    </main>
  )
}
